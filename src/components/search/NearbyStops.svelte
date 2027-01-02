<!--
	@component
	The stops closest to the rider or, when it isn't known where they are, to the
	middle of the map, after the alerts of the agencies that serve the stops there.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { locale, t } from 'svelte-i18n';
	import MapCenterMark from '$components/map/MapCenterMark.svelte';
	import PanelHeading from '$components/PanelHeading.svelte';
	import NearbyAlerts from '$components/search/NearbyAlerts.svelte';
	import SkeletonRows from '$components/SkeletonRows.svelte';
	import StopRow from '$components/stops/StopRow.svelte';
	import { formatDistance } from '$lib/distanceUtils';
	import { calcDistanceBetweenTwoPoints } from '$lib/mathUtils';
	import type { Stop } from '$lib/types';
	import { useHomeMemory } from '$lib/homeMemory';
	import { fetchInTurn } from '$lib/requestQueue';
	import { attachRoutesToStops } from '$lib/utils';
	import { effectiveDistanceUnit } from '$stores/tripOptionsStore';
	import { userLocation } from '$src/stores/userLocationStore';

	interface Place {
		lat: number;
		lng: number;
	}

	interface Props {
		mapCenter: Place | null;
		/** Set until the map has settled somewhere, or turned out not to load. */
		isFindingPlace?: boolean;
		/** Stops listed elsewhere in the panel. */
		excludedIds: string[];
		onStopClick: (stop: Stop) => void;
		/** Called with whether the stops listed are those around the middle of the map. */
		onFromMapChange?: (isFromMap: boolean) => void;
	}

	let {
		mapCenter,
		isFindingPlace = false,
		excludedIds,
		onStopClick,
		onFromMapChange
	}: Props = $props();

	const MAX_STOPS = 3;
	/** The second is for when there are none within the first. */
	const RADII_METERS = [400, 1600];
	/** Moving less than this isn't worth asking again. */
	const MIN_MOVE_METERS = 100;
	const RETRY_MS = 5000;
	const MAX_RETRIES = 3;

	const memory = useHomeMemory();
	const last = memory?.nearby;
	let found = $state.raw<{ stops: Stop[]; origin: Place; isFromRider: boolean } | null>(
		last?.found ?? null
	);

	/** The first places asked about have been answered, or couldn't be. */
	let hasAnswer = $state(!!last);
	const isLoading = $derived(
		!hasAnswer && (isFindingPlace || mapCenter !== null || $userLocation.lat !== null)
	);

	const metersBetween = (a: Place, b: Place) =>
		(calcDistanceBetweenTwoPoints(a.lat, a.lng, b.lat, b.lng) ?? Infinity) * 1000;

	async function stopsAround({ lat, lng }: Place, signal: AbortSignal): Promise<Stop[]> {
		for (const radius of RADII_METERS) {
			const response = await fetchInTurn(
				`/api/oba/stops-for-location?lat=${lat}&lng=${lng}&radius=${radius}`,
				signal
			);
			if (!response.ok) throw new Error(`Status ${response.status}`);
			const { data } = await response.json();
			if (data?.list?.length) {
				return attachRoutesToStops(data.list, data.references?.routes) as Stop[];
			}
		}
		return [];
	}

	// Not reactive: only for telling whether the next place is worth asking about.
	let asked: { place: Place; isFromRider: boolean }[] = last?.asked ?? [];
	/** Where the rider was when there turned out to be no stops around them. */
	let emptyPlace: Place | null = last?.emptyPlace ?? null;

	$effect(() => {
		const { lat, lng } = $userLocation;
		const rider = lat !== null && lng !== null ? { lat, lng } : null;
		const places = [
			...(rider ? [{ place: rider, isFromRider: true }] : []),
			...(mapCenter ? [{ place: mapCenter, isFromRider: false }] : [])
		];
		// Zoomed out, there's no middle of the map for a list to be of, even while the
		// rider's own is still on its way.
		if (!mapCenter && found && !found.isFromRider) {
			found = null;
			// Nor should it come back with the panel, when the map may be anywhere.
			if (memory) memory.nearby = { found, asked: [], emptyPlace };
		}
		if (places.length === 0) {
			// An answer still on its way would bring the list back.
			abortController?.abort();
			clearTimeout(retryTimeout);
			asked = [];
			found = null;
			return;
		}
		// While there are stops around the rider, moving the map changes nothing.
		const isSame =
			asked.length > 0 &&
			asked[0].isFromRider === places[0].isFromRider &&
			metersBetween(asked[0].place, places[0].place) < MIN_MOVE_METERS &&
			((found?.isFromRider && found.stops.length > 0) ||
				(asked.length === places.length &&
					metersBetween(asked.at(-1)!.place, places.at(-1)!.place) < MIN_MOVE_METERS));
		if (isSame) return;
		asked = places;
		load(places);
	});

	let abortController: AbortController | null = null;
	let retryTimeout: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => {
		abortController?.abort();
		clearTimeout(retryTimeout);
	});

	async function load(places: typeof asked, retriesLeft = MAX_RETRIES) {
		abortController?.abort();
		clearTimeout(retryTimeout);
		const { signal } = (abortController = new AbortController());
		try {
			for (const { place, isFromRider } of places) {
				const isKnownEmpty =
					isFromRider && emptyPlace && metersBetween(emptyPlace, place) < MIN_MOVE_METERS;
				if (isKnownEmpty) continue;
				const stops = await stopsAround(place, signal);
				if (signal.aborted) return;
				if (isFromRider) {
					emptyPlace = stops.length === 0 ? place : null;
					// Stops around where they were before aren't near them. Without those, the
					// effect above also notices if the map has moved since.
					if (stops.length === 0 && found?.isFromRider) {
						found = null;
						// The panel can close before the map is answered for. The next one asks.
						if (memory) memory.nearby = { found, asked: [], emptyPlace };
					}
				}
				// They may be somewhere this server doesn't cover. A list of the map stays until
				// the next place is answered for, or it and its mark would go and come back.
				if (stops.length > 0) {
					found = { stops, origin: place, isFromRider };
					hasAnswer = true;
					if (memory) memory.nearby = { found, asked: places, emptyPlace };
					return;
				}
			}
			// Nor may stops from an earlier place stay when none of these have any.
			found = null;
			hasAnswer = true;
			if (memory) memory.nearby = { found, asked: places, emptyPlace };
		} catch (error) {
			if (signal.aborted) return;
			// The map loads the same stops, and reports it when it can't.
			console.warn('Could not load the stops nearby:', error);
			found = null;
			hasAnswer = true;
			if (retriesLeft > 0) {
				retryTimeout = setTimeout(() => load(places, retriesLeft - 1), RETRY_MS);
			} else {
				asked = [];
			}
		}
	}

	const nearest = $derived.by(() => {
		if (!found) return [];
		const { stops, isFromRider } = found;
		// The mark on the map moves with every pan, before or without another answer.
		const origin = (!isFromRider && mapCenter) || found.origin;
		return stops
			.filter(({ id }) => !excludedIds.includes(id))
			.map((stop) => ({ stop, meters: metersBetween(origin, { lat: stop.lat, lng: stop.lon }) }))
			.sort((a, b) => a.meters - b.meters)
			.slice(0, MAX_STOPS);
	});

	/** While loading, the place that is asked about first. */
	const isFromRider = $derived(found ? found.isFromRider : $userLocation.lat !== null);

	const isListFromMap = $derived(nearest.length > 0 && !isFromRider);
	$effect(() => {
		onFromMapChange?.(isListFromMap);
		return () => onFromMapChange?.(false);
	});

	let list = $state<HTMLElement | null>(null);
	// The row with the focus can be one that a new list doesn't have. Putting the list in
	// another order can take the focus away too, as rows leave the page to be moved.
	$effect.pre(() => {
		void nearest;
		const focused = document.activeElement;
		if (!(focused instanceof HTMLElement) || !untrack(() => list)?.contains(focused)) return;
		tick().then(() => {
			// Only if it was lost, and not when something else has taken it since.
			if (document.activeElement && document.activeElement !== document.body) return;
			const row = focused.isConnected ? focused : list?.querySelector('button');
			row?.focus({ preventScroll: true });
		});
	});
</script>

{#snippet heading()}
	<PanelHeading text={isFromRider ? $t('search.near_you') : $t('search.near_map_center')}>
		{#snippet icon()}
			{#if isFromRider}
				<!-- As the map draws it. -->
				<span
					class="mx-0.5 size-3 shrink-0 rounded-full border-2 border-rider-edge bg-rider shadow-sm"
				></span>
			{:else}
				<MapCenterMark class="size-4 shrink-0" />
			{/if}
		{/snippet}
	</PanelHeading>
{/snippet}

<NearbyAlerts stops={found?.stops ?? []} />
{#if isLoading}
	<section>
		{@render heading()}
		<SkeletonRows count={MAX_STOPS} />
	</section>
{:else if nearest.length > 0}
	<section bind:this={list}>
		{@render heading()}
		{#each nearest as { stop, meters } (stop.id)}
			<StopRow
				{stop}
				distance={found?.isFromRider
					? formatDistance(meters, $effectiveDistanceUnit, $t, $locale)
					: null}
				onclick={onStopClick}
			/>
		{/each}
	</section>
{/if}
