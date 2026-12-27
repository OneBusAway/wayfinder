<!--
	@component
	A route opened on its own: its stops in order along its line, one direction at a
	time, while the map shows where it goes.
-->
<script lang="ts">
	import { t } from 'svelte-i18n';
	import FavoriteToggle from '$components/favorites/FavoriteToggle.svelte';
	import BottomSheet from '$components/navigation/BottomSheet.svelte';
	import PanelHeader from '$components/navigation/PanelHeader.svelte';
	import RouteBadge from '$components/RouteBadge.svelte';
	import SegmentedControl from '$components/SegmentedControl.svelte';
	import StopItem from '$components/StopItem.svelte';
	import type { RouteColors } from '$lib/activeRoutes';
	import { type ListedRoute, routeHeading } from '$lib/routeHeading';
	import type { MapProvider, RouteDirection, Stop } from '$lib/types';

	interface Props {
		selectedRoute: ListedRoute | null;
		/** Every stop, for a route that isn't split into two directions. */
		stops: Stop[] | null;
		directions?: RouteDirection[];
		/** What the map draws the route in. */
		colors?: RouteColors | null;
		mapProvider: Pick<MapProvider, 'flyTo' | 'openStopMarker'>;
		closePane: () => void;
		onStopSelect: (stop: Stop) => void;
		snap?: 'peek' | 'half' | 'full';
	}

	let {
		selectedRoute,
		stops,
		directions = [],
		colors = null,
		mapProvider,
		closePane,
		onStopSelect,
		snap = $bindable('half')
	}: Props = $props();

	const DESKTOP_MIN_WIDTH_PX = 768;
	// Lifts the stop above the sheet, where its popup wouldn't fit.
	const PHONE_MAP_OFFSET_Y = 0.25;

	const heading = $derived(selectedRoute ? routeHeading(selectedRoute, $t) : null);
	const description = $derived(
		selectedRoute?.longName?.trim() ? selectedRoute.description?.trim() : null
	);
	const hasDirections = $derived(directions.length === 2);

	const routeId = $derived(selectedRoute?.id);
	// Both start again for another route.
	let directionIndex = $derived.by(() => {
		void routeId;
		return 0;
	});
	let selectedStopId = $derived.by<string | null>(() => {
		void routeId;
		return null;
	});
	const listed = $derived((hasDirections ? directions[directionIndex].stops : stops) ?? []);

	function showStop(stop: Stop) {
		selectedStopId = stop.id;
		// Without a zoom animation, so the route stays glued to the basemap instead of
		// flickering during the move (OSM/MapLibre GL).
		if (window.innerWidth < DESKTOP_MIN_WIDTH_PX) {
			mapProvider.flyTo(stop.lat, stop.lon, 18, { animate: false, offsetY: PHONE_MAP_OFFSET_Y });
			return;
		}
		mapProvider.flyTo(stop.lat, stop.lon, 18, { animate: false });
		mapProvider.openStopMarker(stop);
	}
</script>

{#snippet badge()}
	<RouteBadge
		shortName={heading?.shortName}
		color={colors?.badgeBg ?? selectedRoute?.color}
		textColor={colors?.badgeFg ?? selectedRoute?.textColor}
		routeType={selectedRoute?.type}
	/>
{/snippet}

<BottomSheet bind:snap>
	{#snippet header()}
		<PanelHeader
			title={heading?.title ?? ''}
			onBack={closePane}
			badge={selectedRoute ? badge : undefined}
		>
			{#snippet actions()}
				{#if selectedRoute}
					<FavoriteToggle
						type="route"
						id={selectedRoute.id}
						shortName={selectedRoute.shortName}
						longName={selectedRoute.longName}
						description={selectedRoute.description}
						routeType={selectedRoute.type}
						color={selectedRoute.color}
						textColor={selectedRoute.textColor}
					/>
				{/if}
			{/snippet}
		</PanelHeader>
		{#if hasDirections}
			<div class="px-(--panel-padding) pb-3.5">
				<SegmentedControl
					label={$t('route_view.direction')}
					options={directions.map(({ name }, index) => ({ value: String(index), label: name }))}
					value={String(directionIndex)}
					onChange={(value) => {
						directionIndex = Number(value);
						selectedStopId = null;
					}}
				/>
			</div>
		{/if}
	{/snippet}

	{#if selectedRoute && stops}
		<div class="-mx-(--panel-padding) border-t border-border">
			{#if description}
				<p
					class="border-b border-border px-(--panel-padding) py-3 text-sm text-pretty text-muted-foreground"
				>
					{description}
				</p>
			{/if}
			<ul class="py-1.5">
				{#each listed as stop, index (stop.id)}
					<StopItem
						{stop}
						color={colors?.line ?? (selectedRoute.color ? `#${selectedRoute.color}` : '#6b7280')}
						isFirst={index === 0}
						isLast={index === listed.length - 1}
						isSelected={stop.id === selectedStopId}
						onSelect={showStop}
						onSeeArrivals={onStopSelect}
					/>
				{/each}
			</ul>
		</div>
	{/if}
</BottomSheet>
