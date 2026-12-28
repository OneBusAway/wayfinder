<script lang="ts">
	import BottomSheet from '$components/navigation/BottomSheet.svelte';
	import ItineraryDetails from './ItineraryDetails.svelte';
	import ItinerarySummary from './ItinerarySummary.svelte';
	import { legColors } from './legColors';
	import TripPlan from './TripPlan.svelte';
	import PanelHeader from '$components/navigation/PanelHeader.svelte';
	import PanelNote from '$components/PanelNote.svelte';
	import * as Accordion from '$components/ui/accordion';
	import { onDestroy, untrack } from 'svelte';
	import { t } from 'svelte-i18n';
	import { notifyPartialRouteShape } from '$lib/routeNotifications';
	import { notifications } from '$stores/notificationStore';
	import { isMapLoaded } from '$stores/mapStore';
	import { sheetFitPadding } from '$lib/mapFitPadding.js';
	import { calculateMidpoint } from '$lib/mathUtils.js';
	import type {
		Itinerary,
		ItineraryLeg,
		MapProvider,
		TripPlanError,
		TripPlanResponse
	} from '$lib/types';

	// Opaque provider handle, only ever passed back to `removePolyline`.
	type Polyline = NonNullable<Awaited<ReturnType<MapProvider['createPolyline']>>>;

	interface Props {
		clearTripItineraries: () => void;
		closePane: () => void;
		error?: TripPlanError | null;
		handleTripPlan: (tripPlanData: { data: TripPlanResponse }) => void;
		itineraries?: Itinerary[];
		mapProvider: MapProvider;
		isDark?: boolean;
		snap?: 'peek' | 'half' | 'full';
		// True after the rider submits a plan (even if zero results)
		tripPlanAttempted?: boolean;
	}

	let {
		clearTripItineraries,
		closePane,
		error = null,
		handleTripPlan,
		itineraries = [],
		mapProvider,
		isDark = false,
		snap = $bindable('half'),
		tripPlanAttempted = false
	}: Props = $props();

	let expandedSteps: Record<number, boolean> = $state({});
	let activeIndex = $state(0);
	/** The open row, or '' when the rider has closed them all. The map keeps the last one. */
	let openItinerary = $state('0');
	let isShowingOptions = $state(false);
	let prevItinerariesRef: Itinerary[] | null = $state(null);
	// Id of the toast this modal raised, so closing it clears only its own.
	let notificationId: number | null = null;
	let sheetElement: HTMLElement | null = $state(null);

	function toggleSteps(index: number) {
		expandedSteps[index] = !expandedSteps[index];
		expandedSteps = { ...expandedSteps };
	}

	function handleOpenChange(value: string) {
		openItinerary = value;
		if (value === '' || Number(value) === activeIndex) return;
		expandedSteps = {};
		activeIndex = Number(value);
		drawRoute();
	}

	let currPolylines: Polyline[] = [];
	let drawToken = 0;

	// Build per-leg polyline style based on mode and route color
	function getLegPolylineStyle(leg: ItineraryLeg) {
		if (leg.mode === 'WALK') {
			return {
				color: '#888888',
				weight: 4,
				opacity: 1,
				dashArray: '8, 12',
				withArrow: false
			};
		}
		return {
			color: legColors(leg, isDark).line,
			weight: 6,
			opacity: 1,
			withArrow: false
		};
	}

	// Draws the itinerary that's open, or was last.
	async function drawRoute({ fits = true } = {}) {
		const token = ++drawToken;

		if (currPolylines.length > 0) {
			currPolylines.forEach((polyline) => {
				mapProvider.removePolyline(polyline);
			});
			currPolylines = [];
		}

		if (!itineraries?.length || !itineraries[activeIndex]?.legs) {
			return;
		}

		let drawnCount = 0;
		let legCount = 0;
		const drawn: Polyline[] = [];

		for (const leg of itineraries[activeIndex].legs) {
			// Counted before the geometry check: a leg with no geometry at all is
			// just as invisible on the map as one that fails to decode, so it has
			// to stay in the denominator or the gap goes unreported.
			legCount++;
			const shape = leg.legGeometry?.points;
			if (!shape) continue;
			const style = getLegPolylineStyle(leg);
			// Await: the Google provider's createPolyline is async and returns
			// null on decode failure — skip nulls instead of tracking a Promise.
			// A provider that throws instead of returning null must not reject
			// this fire-and-forget draw: that would skip the fit *and* the
			// midpoint fallback, stranding the camera with no route and no toast.
			let polyline = null;
			try {
				polyline = await mapProvider.createPolyline(shape, style);
			} catch (error) {
				console.error('Error creating itinerary leg polyline:', error);
			}
			// A newer draw (tab switch / new results) took over while we were
			// awaiting — remove the orphan so it can't strand on the map, then bail.
			if (token !== drawToken) {
				if (polyline) mapProvider.removePolyline(polyline);
				for (const prior of drawn) mapProvider.removePolyline(prior);
				return;
			}
			if (polyline) {
				drawn.push(polyline);
				drawnCount++;
			}
		}
		currPolylines = drawn;

		if (legCount > 0 && drawnCount < legCount) {
			notificationId = notifyPartialRouteShape();
		}

		if (!fits) return;

		const padding = sheetFitPadding(sheetElement);

		let fitted = false;
		try {
			fitted = await mapProvider.fitToPolylines?.({ padding });
		} catch (error) {
			console.error('Error fitting trip itinerary to view:', error);
		}
		if (token !== drawToken) return;

		if (!fitted) {
			// No drawable geometry (e.g. a leg missing legGeometry) — frame the
			// itinerary endpoints instead of leaving the camera where it was.
			// Endpoints are filtered rather than trusted: an empty legs array or a
			// leg missing from/to coordinates would otherwise throw here, or hand
			// calculateMidpoint a NaN it happily averages into a NaN flyTo.
			const legs = itineraries[activeIndex].legs;
			const endpoints = [legs[0]?.from, legs.at(-1)?.to].filter(
				(point): point is { lat: number; lon: number } =>
					Number.isFinite(point?.lat) && Number.isFinite(point?.lon)
			);
			const midpoint = calculateMidpoint(endpoints);
			if (midpoint) {
				mapProvider.flyTo(midpoint.lat, midpoint.lon, 13);
			}
		}
	}

	/**
	 * Stop a route draw that has not finished and remove the lines it already added.
	 * The sheet stays mounted when results are dismissed, so destroy-time
	 * cleanup alone cannot stop this draw.
	 */
	function cancelRouteDraw() {
		drawToken++;
		// Only the ArcGIS provider keeps view padding that needs resetting.
		mapProvider.resetPadding?.();
		// Partial-shape warnings auto-dismiss, but clear ours immediately on close
		// so it doesn't linger over the next view.
		notifications.dismiss(notificationId);
		notificationId = null;
		// currPolylines only ever holds polylines already awaited in drawRoute.
		currPolylines.forEach((polyline) => mapProvider.removePolyline(polyline));
		currPolylines = [];
	}

	$effect(() => {
		if (itineraries === prevItinerariesRef) return;
		expandedSteps = {};

		if (itineraries?.length > 0) {
			prevItinerariesRef = itineraries;
			activeIndex = 0;
			openItinerary = '0';
			drawRoute();
			return;
		}

		// Results were cleared while this sheet stayed open.
		if (prevItinerariesRef?.length) {
			prevItinerariesRef = itineraries;
			cancelRouteDraw();
			return;
		}

		prevItinerariesRef = itineraries;
	});

	// The lines follow the theme, like the badges beside them.
	let drawnDark = untrack(() => isDark);
	$effect(() => {
		if (isDark === drawnDark) return;
		drawnDark = isDark;
		untrack(() => drawRoute({ fits: false }));
	});

	// A map that failed is started over with a new provider, which has none of the lines.
	// Not yet drawn on a map that's still loading, as when this opens during a retry.
	let drawnOn = untrack(() => ($isMapLoaded ? mapProvider : null));
	$effect(() => {
		if (mapProvider === drawnOn || !$isMapLoaded) return;
		drawnOn = mapProvider;
		untrack(() => {
			// The old map's went with it. Any drawn while the new one loaded are replaced.
			currPolylines = currPolylines.filter((polyline) => mapProvider.hasPolyline(polyline));
			drawRoute();
		});
	});

	onDestroy(cancelRouteDraw);

	const hasResults = $derived(itineraries.length > 0);
</script>

{#snippet results(destination: string)}
	{#if hasResults}
		<Accordion.Root
			type="single"
			class="-mx-(--panel-padding) w-auto border-y border-border"
			bind:value={() => openItinerary, handleOpenChange}
		>
			{#each itineraries as itinerary, index (index)}
				<Accordion.Item value={String(index)} class="data-[state=open]:bg-muted/60">
					<Accordion.Trigger variant="row">
						<ItinerarySummary {itinerary} {isDark} />
					</Accordion.Trigger>
					<Accordion.Content class="px-(--panel-padding) pt-1 pb-4.5">
						{#if index === activeIndex}
							<ItineraryDetails {itinerary} {destination} {expandedSteps} {toggleSteps} {isDark} />
						{/if}
					</Accordion.Content>
				</Accordion.Item>
			{/each}
		</Accordion.Root>
	{:else if error}
		<div role="alert" class="-mx-(--panel-padding) border-t border-border">
			<PanelNote title={error.msg} hint="{$t('trip-planner.error_code')}: {error.id}" />
		</div>
	{:else if tripPlanAttempted}
		<!-- Stays while the rider edits the form, and goes when the trip is cleared. -->
		<div role="status" class="-mx-(--panel-padding) border-t border-border">
			<PanelNote title={$t('trip-planner.no_itineraries_found')} />
		</div>
	{/if}
{/snippet}

<BottomSheet bind:snap bind:element={sheetElement}>
	{#snippet header()}
		{#if isShowingOptions}
			<PanelHeader
				title={$t('trip-planner.trip_options')}
				onBack={() => (isShowingOptions = false)}
			/>
		{:else}
			<PanelHeader title={$t('tabs.plan_trip')} onBack={closePane} />
		{/if}
	{/snippet}

	<TripPlan
		{mapProvider}
		{handleTripPlan}
		{tripPlanAttempted}
		{clearTripItineraries}
		{results}
		bind:isShowingOptions
	/>
</BottomSheet>
