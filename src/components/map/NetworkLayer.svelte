<!--
    @component
    Renderless: draws every route of the region at once, and a dot for each of
    its vehicles, while `view` is set. What the rider searches for or points at
    in the list stands out, and a line that is tapped opens its route.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { loadNetwork, loadNetworkVehicles } from '$lib/network/networkData';
	import { networkDot, networkLineStyle } from '$lib/network/style';
	import type {
		NetworkLineStyle,
		NetworkVehicle,
		NetworkView,
		RegionNetwork
	} from '$lib/network/types';
	import type { MapProvider } from '$lib/types';
	import { VEHICLE_POLL_INTERVAL_MS } from '$lib/vehicleUtils';

	interface Props {
		mapProvider: MapProvider | null;
		regionId: string | null;
		/** Null while the routes aren't to be drawn. */
		view: NetworkView | null;
		/** Called as the routes are drawn, and as they are taken away. */
		onShown?: (isShown: boolean) => void;
	}

	let { mapProvider, regionId, view, onShown }: Props = $props();

	let network = $state.raw<RegionNetwork | null>(null);
	let vehicles = $state.raw<NetworkVehicle[] | null>(null);

	/** How each route is drawn now, so that only the ones that change are restyled. */
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	let drawnStyles = new Map<string, NetworkLineStyle>();
	let drawnFront: string | null = null;

	const isSameStyle = (a: NetworkLineStyle | undefined, b: NetworkLineStyle) =>
		a !== undefined && a.color === b.color && a.weight === b.weight && a.opacity === b.opacity;

	let isActive = $derived(view !== null);
	let isDark = $derived(view?.dark ?? false);
	let emphasis = $derived({ matched: view?.matched ?? null, pointed: view?.pointed ?? null });

	$effect(() => {
		const id = regionId;
		if (!isActive || !id) return;
		let isCurrent = true;
		loadNetwork(id).then(
			(loaded) => {
				if (isCurrent) network = loaded;
			},
			(error) => console.error('Error loading the routes to draw:', error)
		);
		return () => {
			isCurrent = false;
			network = null;
		};
	});

	$effect(() => {
		const provider = mapProvider;
		const drawn = network;
		if (!provider || !drawn) return;
		// What changes how the lines look only restyles them, below.
		untrack(() => {
			drawnStyles = new Map(
				drawn.routes.map((route) => [route.id, networkLineStyle(route, emphasis, isDark)])
			);
			drawnFront = null;
			provider.drawNetwork(
				drawn.routes.map((route) => ({
					id: route.id,
					lines: route.lines,
					...(drawnStyles.get(route.id) as NetworkLineStyle)
				})),
				{ onSelect: (routeId: string) => view?.onRouteSelect(routeId) }
			);
			onShown?.(true);
		});
		// Kept for when these routes go: the view may be gone before them.
		const reportCount = untrack(() => view?.onVehicleCount);
		return () => {
			provider.clearNetwork();
			untrack(() => {
				onShown?.(false);
				reportCount?.(null);
			});
		};
	});

	// Once a frame at most. The pointer leaves one row of the list and enters the next in
	// the same frame: between the two no route is pointed at, and every one would be
	// restyled twice over.
	$effect(() => {
		const provider = mapProvider;
		const drawn = network;
		const looking = emphasis;
		const dark = isDark;
		if (!provider || !drawn) return;
		const frame = requestAnimationFrame(() => {
			const changed = new Map(
				drawn.routes
					.map((route) => [route.id, networkLineStyle(route, looking, dark)] as const)
					.filter(([id, style]) => !isSameStyle(drawnStyles.get(id), style))
			);
			if (!changed.size && looking.pointed === drawnFront) return;
			for (const [id, style] of changed) drawnStyles.set(id, style);
			drawnFront = looking.pointed;
			provider.styleNetwork(changed, looking.pointed);
		});
		return () => cancelAnimationFrame(frame);
	});

	$effect(() => {
		const id = regionId;
		if (!network || !id) return;
		const requests = new AbortController();
		async function refresh() {
			try {
				const loaded = await loadNetworkVehicles(id as string, requests.signal);
				if (!requests.signal.aborted) vehicles = loaded;
			} catch (error) {
				// The dots stay where they were last known to be.
				if (!requests.signal.aborted) console.error('Error loading the vehicles to draw:', error);
			}
		}
		refresh();
		const interval = setInterval(refresh, VEHICLE_POLL_INTERVAL_MS);
		return () => {
			requests.abort();
			clearInterval(interval);
			vehicles = null;
		};
	});

	$effect(() => {
		const provider = mapProvider;
		const drawn = network;
		const placed = vehicles;
		if (!provider || !drawn) return;
		const routes = new Map(drawn.routes.map((route) => [route.id, route]));
		const dots = (placed ?? []).flatMap((vehicle) => {
			const route = routes.get(vehicle.routeId);
			return route ? [networkDot(vehicle, route, emphasis, isDark)] : [];
		});
		untrack(() => view?.onVehicleCount(placed ? dots.length : null));
		const frame = requestAnimationFrame(() => provider.drawNetworkVehicles(dots));
		return () => cancelAnimationFrame(frame);
	});
</script>
