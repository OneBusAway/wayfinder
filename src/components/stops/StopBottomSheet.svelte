<!-- eslint-disable svelte/block-lang -->
<!--
    @component
    Shows a stop's arrivals and departures in a draggable bottom sheet so the map
    stays visible behind it, at every viewport width. The tall hero card is
    replaced by a condensed header (stop name; stop number, direction and routes)
    with a Close button, plus a Refresh / Stop Info action row, inside the
    drag-handle row.
-->

<script>
	// @ts-check
	import BottomSheet from '$components/navigation/BottomSheet.svelte';
	import StopPane from '$components/stops/StopPane.svelte';
	import FavoriteToggle from '$components/favorites/FavoriteToggle.svelte';
	import { Info, RefreshCw, X } from '@lucide/svelte';
	import { keybinding } from '$lib/keybinding';
	import '$lib/i18n.js';
	import { isLoading, t } from 'svelte-i18n';
	import { stopNumber } from '$lib/stopNumber';
	import { directionLabel, routeShortNamesForStop } from '$lib/utils';

	/**
	 * @typedef {import('onebusaway-sdk/resources/arrival-and-departure').ArrivalAndDepartureListResponse} ArrivalsResponse
	 * @typedef {import('$lib/activeRoutes').RouteColors} RouteColors
	 * @typedef {import('$lib/types').Stop} Stop
	 *
	 * @typedef {ArrivalsResponse['data']['entry']['arrivalsAndDepartures'][number]} Arrival
	 *
	 * @typedef {Object} Props
	 * @property {Stop} stop - Stop to display
	 * @property {() => void} closePane - Called by the Close button or Escape key
	 * @property {((event: { detail: Arrival | null }) => void) | null} [tripSelected] - Forwarded to StopPane; null detail clears the selection
	 * @property {((event: { detail: { show: boolean } }) => void) | null} [handleUpdateRouteMap] - Forwarded to StopPane to toggle the route map
	 * @property {'peek' | 'half' | 'full'} [snap] - Bindable current snap point; defaults to half
	 * @property {ArrivalsResponse | null} [arrivalsAndDeparturesResponse] - Bindable latest arrivals response, shared with the map
	 * @property {Map<string, RouteColors> | null} [routeColors] - Resolved route colors, forwarded to arrival badges
	 * @property {{ shown: number, total: number } | null} [mapRouteCount] - Forwarded to StopPane; set when the map leaves routes out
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
		mapRouteCount = null,
		onOnDemandServiceSelect = null
	} = $props();

	// Bound from StopPane so the toolbar refresh button can spin while any fetch
	// (initial, manual, or the 30s poll) is in flight, and trigger a manual one.
	/** @type {ReturnType<typeof StopPane> | null} */
	let stopPane = $state(null);
	let stopPaneLoading = $state(false);

	let routeShortNames = $derived(routeShortNamesForStop(arrivalsAndDeparturesResponse, stop));
	// "Stop #20170 · Southwest bound · C, 21, 116, 125" — direction and routes are
	// both optional, so build the parts list and join only what's present.
	let subtitle = $derived(
		[
			stopNumber(stop) && `${$isLoading ? '' : $t('stop')} #${stopNumber(stop)}`,
			stop.direction && !$isLoading
				? $t('direction_bound', {
						values: { direction: directionLabel(stop.direction, $t) }
					})
				: null,
			routeShortNames?.length ? routeShortNames.join(', ') : null
		]
			.filter(Boolean)
			.join(' · ')
	);
</script>

<BottomSheet bind:snap>
	{#snippet header()}
		<!-- Bled out to the sheet's edges (-mx-3.5 undoes the drag row's padding) so
		     the rule under the header spans its full width, as in the design. -->
		<div class="-mx-3.5 border-b border-gray-200 px-3.5 pb-3 dark:border-gray-700">
			<div class="flex items-start gap-2.5">
				<div class="min-w-0 flex-1">
					<p class="truncate text-xl font-bold text-black dark:text-white">{stop.name}</p>
					<p class="truncate text-sm text-gray-600 dark:text-gray-400">{subtitle}</p>
				</div>
				<button
					type="button"
					onclick={closePane}
					use:keybinding={{ code: 'Escape' }}
					class="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-gray-200 text-sm text-black hover:bg-gray-300 dark:bg-gray-700 dark:text-white dark:hover:bg-gray-600"
				>
					<X class="h-4 w-4" />
					<span class="sr-only">{$isLoading ? '' : $t('sheet.close')}</span>
				</button>
			</div>

			<div class="mt-3 flex items-center gap-2">
				<button
					type="button"
					onclick={() => stopPane?.refresh()}
					disabled={stopPaneLoading}
					title={$isLoading ? '' : $t('refresh')}
					aria-label={$isLoading ? '' : $t('refresh')}
					aria-busy={stopPaneLoading}
					class="flex h-10 w-12 items-center justify-center rounded-xl border border-gray-300 text-black hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-600 dark:text-white dark:hover:bg-gray-700"
				>
					<span class="flex" class:animate-spin={stopPaneLoading}>
						<RefreshCw class="h-4 w-4" />
					</span>
				</button>
				<FavoriteToggle
					type="stop"
					id={stop.id}
					name={stop.name}
					code={stop.code}
					direction={stop.direction}
					lat={stop.lat}
					lon={stop.lon}
					routeIds={stop.routeIds}
				/>
				<!-- FIXME: navigation path not built with resolve() -->
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a
					href={`/stops/${stop.id}`}
					class="flex h-10 items-center gap-2 rounded-xl border border-gray-300 px-4 text-base font-semibold text-black hover:bg-gray-100 dark:border-gray-600 dark:text-white dark:hover:bg-gray-700"
				>
					<Info class="h-4 w-4" />
					{$isLoading ? '' : $t('stop_details.stop_info')}
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			</div>
		</div>
	{/snippet}

	<StopPane
		bind:this={stopPane}
		{tripSelected}
		{handleUpdateRouteMap}
		{stop}
		showHeroCard={false}
		bind:arrivalsAndDeparturesResponse
		bind:loading={stopPaneLoading}
		{routeColors}
		{mapRouteCount}
		{onOnDemandServiceSelect}
	/>
</BottomSheet>
