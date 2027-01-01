<!--
	@component
	The alerts about a whole agency, when it is one that serves the stops around the
	rider. Only in Pocket mode, whose regions have many agencies: most of a region's
	alerts are about somewhere its riders never go. Shows nothing without any.
-->
<script lang="ts">
	import ServiceAlerts from '$components/service-alerts/ServiceAlerts.svelte';
	import { filterActiveAlerts } from '$components/service-alerts/serviceAlertsHelper';
	import { useHomeMemory } from '$lib/homeMemory';
	import { useCurrentRegion, withRegion } from '$lib/pocket/currentRegion.svelte';
	import type { ServiceAlert, Stop } from '$lib/types';

	let { stops }: { stops: Stop[] } = $props();

	const FRESH_MS = 2 * 60_000;

	const region = useCurrentRegion();
	const memory = useHomeMemory();

	let answer = $state.raw<{ regionId: string; alerts: ServiceAlert[] } | null>(null);
	const regionAlerts = $derived.by(() => {
		if (!region.id) return [];
		if (answer?.regionId === region.id) return answer.alerts;
		return memory?.alerts.get(region.id)?.alerts ?? [];
	});
	const agencyIds = $derived(
		new Set(stops.flatMap(({ routes }) => (routes ?? []).map(({ agencyId }) => agencyId)))
	);
	const alerts = $derived(
		filterActiveAlerts(regionAlerts).filter(({ allAffects }) =>
			allAffects?.some(({ agencyId }) => agencyId && agencyIds.has(agencyId))
		)
	);

	async function load(regionId: string, signal: AbortSignal) {
		try {
			const response = await fetch(withRegion('/api/pocket/alerts'), { signal });
			if (!response.ok) throw new Error(`Status ${response.status}`);
			const { alerts } = await response.json();
			if (signal.aborted) return;
			answer = { regionId, alerts };
			memory?.alerts.set(regionId, { alerts, loadedAt: Date.now() });
		} catch (error) {
			// The stops say what affects them, too.
			if (!signal.aborted) console.warn('Could not load the alerts nearby:', error);
		}
	}

	$effect(() => {
		const regionId = region.pocketMode ? region.id : null;
		if (!regionId) return;
		const loadedAt = memory?.alerts.get(regionId)?.loadedAt ?? 0;
		if (Date.now() - loadedAt < FRESH_MS) return;
		const controller = new AbortController();
		load(regionId, controller.signal);
		return () => controller.abort();
	});
</script>

<!-- Always mounted, so that an alert being read stays open as the map moves. -->
<ServiceAlerts serviceAlerts={alerts} />
