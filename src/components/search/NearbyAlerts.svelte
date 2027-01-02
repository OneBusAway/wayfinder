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

	const TICK_MS = 30_000;
	const REFRESH_MS = 2 * 60_000;

	const region = useCurrentRegion();
	const memory = useHomeMemory();

	let now = $state(Date.now());
	let answer = $state.raw<{ regionId: string; alerts: ServiceAlert[] } | null>(null);
	const regionAlerts = $derived.by(() => {
		if (!region.id) return [];
		if (answer?.regionId === region.id) return answer.alerts;
		return memory?.alerts.get(region.id)?.alerts ?? [];
	});
	const agencyIds = $derived(
		new Set(stops.flatMap(({ routes }) => (routes ?? []).map(({ agencyId }) => agencyId)))
	);
	const alerts = $derived.by(() => {
		// Some end, and others begin, while the panel is open.
		void now;
		return filterActiveAlerts(regionAlerts).filter(({ allAffects }) =>
			allAffects?.some(({ agencyId }) => agencyId && agencyIds.has(agencyId))
		);
	});

	$effect(() => {
		const regionId = region.pocketMode ? region.id : null;
		if (!regionId) return;
		const controller = new AbortController();
		let loadedAt = memory?.alerts.get(regionId)?.loadedAt ?? 0;
		let isLoading = false;

		async function load(regionId: string) {
			isLoading = true;
			try {
				const response = await fetch(withRegion('/api/pocket/alerts'), {
					signal: controller.signal
				});
				if (!response.ok) throw new Error(`Status ${response.status}`);
				const { alerts } = await response.json();
				if (controller.signal.aborted) return;
				answer = { regionId, alerts };
				loadedAt = Date.now();
				memory?.alerts.set(regionId, { alerts, loadedAt });
			} catch (error) {
				// The stops say what affects them, too.
				if (!controller.signal.aborted) {
					console.warn('Could not load the alerts nearby:', error);
				}
			} finally {
				isLoading = false;
			}
		}

		const refresh = () => {
			// Reading `now` here would run the effect again at every tick.
			const time = Date.now();
			now = time;
			if (!document.hidden && !isLoading && time - loadedAt >= REFRESH_MS) load(regionId);
		};
		refresh();
		const interval = setInterval(refresh, TICK_MS);
		// Nothing is loaded while hidden, so what's shown is old when the rider comes back.
		document.addEventListener('visibilitychange', refresh);
		return () => {
			clearInterval(interval);
			document.removeEventListener('visibilitychange', refresh);
			controller.abort();
		};
	});
</script>

<!-- Always mounted, so that an alert being read stays open as the map moves. -->
<ServiceAlerts serviceAlerts={alerts} />
