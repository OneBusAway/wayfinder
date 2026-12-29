<!-- eslint-disable svelte/block-lang -->
<!--
    @component
    Shows a stop's arrivals and departures in a draggable bottom sheet so the map
    stays visible behind it; on a wide screen, in the side panel. The header has the
    stop's name, number and direction, and when its arrivals were last updated.
-->

<script>
	// @ts-check
	import { onDestroy, untrack } from 'svelte';
	import BottomSheet from '$components/navigation/BottomSheet.svelte';
	import StopPane from '$components/stops/StopPane.svelte';
	import FavoriteToggle from '$components/favorites/FavoriteToggle.svelte';
	import { RefreshCw, X } from '@lucide/svelte';
	import { Button } from '$components/ui/button';
	import { keybinding } from '$lib/keybinding';
	import '$lib/i18n.js';
	import { t } from 'svelte-i18n';
	import { isolate } from '$lib/bidi';
	import { msToLocalArrivalDepartureTimeString } from '$lib/dateTimeFormat';
	import { useHydrated } from '$lib/hydrated.svelte';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import { stopSubtitle } from '$lib/utils';

	/**
	 * @typedef {import('onebusaway-sdk/resources/arrival-and-departure').ArrivalAndDepartureListResponse} ArrivalsResponse
	 * @typedef {import('$lib/activeRoutes').RouteColors} RouteColors
	 * @typedef {import('$lib/types').Stop} Stop
	 *
	 * @typedef {ArrivalsResponse['data']['entry']['arrivalsAndDepartures'][number]} Arrival
	 *
	 * @typedef {Object} Props
	 * @property {Stop} stop - Stop to display
	 * @property {() => void} closePane - Called by the Close button, or by Escape once nothing smaller is open
	 * @property {((event: { detail: Arrival | null }) => void) | null} [tripSelected] - Forwarded to StopPane; null detail clears the selection
	 * @property {((event: { detail: { show: boolean } }) => void) | null} [handleUpdateRouteMap] - Forwarded to StopPane to toggle the route map
	 * @property {'peek' | 'half' | 'full'} [snap] - Bindable current snap point; defaults to half
	 * @property {ArrivalsResponse | null} [arrivalsAndDeparturesResponse] - Bindable latest arrivals response, shared with the map
	 * @property {Map<string, RouteColors> | null} [routeColors] - Resolved route colors, forwarded to arrival badges
	 * @property {Set<string> | null} [drawnRouteIds] - Forwarded to StopPane; the routes on the map
	 * @property {{ shown: number, total: number } | null} [mapRouteCount] - Forwarded to StopPane; set when the map leaves routes out
	 * @property {string | null} [pointedVehicleKey] - Forwarded to StopPane
	 * @property {((vehicleKey: string | null) => void) | null} [onArrivalPoint] - Forwarded to StopPane
	 * @property {() => boolean} [onEscape] - Closes what is open on the map, and says whether anything was
	 * @property {HTMLElement | null} [element] - Bindable reference to the sheet, for measuring what it covers
	 * @property {((id: string) => void) | null} [onOnDemandServiceSelect] - Forwarded to StopPane; opens an on-demand service in place
	 */

	/** @type {Props} */
	let {
		stop,
		closePane,
		tripSelected,
		handleUpdateRouteMap,
		snap = $bindable('half'),
		// Bound up to MapExperience so the map layer can draw the routes behind
		// these arrivals without issuing a second fetch.
		arrivalsAndDeparturesResponse = $bindable(null),
		routeColors = null,
		drawnRouteIds = null,
		mapRouteCount = null,
		pointedVehicleKey = null,
		onArrivalPoint = null,
		onEscape = () => false,
		element = $bindable(null),
		onOnDemandServiceSelect = null
	} = $props();

	// Bound from StopPane so the toolbar refresh button can spin while any fetch
	// (initial, manual, or the 30s poll) is in flight, and trigger a manual one.
	/** @type {ReturnType<typeof StopPane> | null} */
	let stopPane = $state(null);
	let stopPaneLoading = $state(false);

	/** @type {number | null} */
	let lastUpdated = $state(null);

	// Told to a screen reader once per stop. The button says it too, but changes with
	// every refresh.
	let announcement = $state('');
	const stopId = $derived(stop.id);
	$effect(() => {
		void stopId;
		announcement = '';
	});
	$effect(() => {
		if (lastUpdated && !untrack(() => announcement)) announcement = untrack(() => updated);
	});

	const hydrated = useHydrated();
	const region = useCurrentRegion();
	const updated = $derived(
		lastUpdated
			? $t('arrivals.updated', {
					values: {
						time: isolate(msToLocalArrivalDepartureTimeString(lastUpdated, region.timezone))
					}
				})
			: $t('arrivals.updating')
	);

	/** @param {string} vehicleKey */
	export function openArrivalOf(vehicleKey) {
		stopPane?.openArrivalOf(vehicleKey);
	}

	export function collapseArrival() {
		stopPane?.collapseArrival();
	}

	// Not as soon as the stop closes: the panel still shows them while it leaves, and
	// needs them if it's reopened before it's gone.
	onDestroy(() => {
		arrivalsAndDeparturesResponse = null;
	});

	function handleEscape() {
		if (onEscape() || stopPane?.collapseArrival()) return;
		closePane();
	}
</script>

<BottomSheet bind:snap bind:element>
	{#snippet header()}
		<div
			class="px-(--panel-padding) pb-1 md:pt-1.5"
			use:keybinding={{ code: 'Escape', callback: handleEscape }}
		>
			<div class="flex items-start gap-1">
				<div class="flex min-w-0 flex-1 flex-col gap-1">
					<h2 class="text-xl leading-6.5 font-bold text-balance">{stop.name}</h2>
					<p class="text-sm text-muted-foreground">{stopSubtitle(stop, $t)}</p>
				</div>
				<div class="-me-2.5 -mt-2 flex">
					<FavoriteToggle
						type="stop"
						disabled={!hydrated.current}
						id={stop.id}
						name={stop.name}
						code={stop.code}
						direction={stop.direction}
						lat={stop.lat}
						lon={stop.lon}
						routeIds={stop.routeIds}
					/>
					<Button
						aria-label={$t('sheet.close')}
						class="text-muted-foreground"
						href={hydrated.current ? undefined : '/'}
						onclick={closePane}
						size="icon-lg"
						variant="ghost"
					>
						<X class="size-5" />
					</Button>
				</div>
			</div>

			<div class="flex items-center justify-between gap-3">
				<Button
					aria-busy={stopPaneLoading}
					class="-ms-3 px-3 font-normal text-muted-foreground"
					onclick={() => stopPane?.refresh()}
					size="lg"
					title={$t('refresh')}
					variant="ghost"
				>
					<RefreshCw class={stopPaneLoading ? 'motion-safe:animate-spin' : ''} />
					{updated}
				</Button>
				<Button
					class="-me-3 px-3 font-semibold text-link"
					href={`/stops/${stop.id}`}
					size="lg"
					variant="ghost"
				>
					{$t('stop_details.stop_info')}
				</Button>
			</div>
		</div>
	{/snippet}

	<p class="sr-only" role="status">{announcement}</p>
	<StopPane
		bind:this={stopPane}
		{tripSelected}
		{handleUpdateRouteMap}
		{stop}
		showHeroCard={false}
		bind:arrivalsAndDeparturesResponse
		bind:loading={stopPaneLoading}
		bind:lastUpdated
		{pointedVehicleKey}
		{onArrivalPoint}
		{routeColors}
		{drawnRouteIds}
		{mapRouteCount}
		{onOnDemandServiceSelect}
	/>
</BottomSheet>
