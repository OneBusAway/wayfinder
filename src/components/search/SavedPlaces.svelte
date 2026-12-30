<!--
	@component
	The rider's latest favorites, and a way to the rest of them. Nothing at all without any.
-->
<script lang="ts">
	import { t } from 'svelte-i18n';
	import PanelHeading from '$components/PanelHeading.svelte';
	import RouteItem from '$components/RouteItem.svelte';
	import StopRow from '$components/stops/StopRow.svelte';
	import { Button } from '$components/ui/button';
	import type { Favorite, RouteFavorite, StopFavorite } from '$lib/types';

	interface Props {
		items: Favorite[];
		/** Set until the map has loaded, which comes first. */
		isWaiting: boolean;
		onStopClick: (favorite: StopFavorite) => void;
		onRouteClick: (favorite: RouteFavorite) => void;
		onSeeAll: () => void;
		loadingRouteId?: string | null;
	}

	let {
		items,
		isWaiting,
		onStopClick,
		onRouteClick,
		onSeeAll,
		loadingRouteId = null
	}: Props = $props();
</script>

{#if items.length > 0}
	<section>
		<PanelHeading text={$t('favorites.title')}>
			{#snippet action()}
				<!-- The heading is out of sight of a screen reader's list of buttons. -->
				<Button
					aria-label={`${$t('favorites.see_all')} (${$t('favorites.title')})`}
					class="-me-3 px-3 font-semibold text-link"
					data-opens="favorites"
					onclick={onSeeAll}
					size="lg"
					variant="ghost"
				>
					{$t('favorites.see_all')}
				</Button>
			{/snippet}
		</PanelHeading>
		{#each items as item (`${item.type}:${item.id}`)}
			{#if item.type === 'stop'}
				<StopRow stop={item} {isWaiting} onclick={onStopClick} />
			{:else}
				<!-- A route is drawn as it opens, so without a map it would open with nothing on it. -->
				<RouteItem
					route={{ ...item, type: item.routeType ?? undefined }}
					disabled={isWaiting}
					isLoading={item.id === loadingRouteId}
					onclick={() => onRouteClick(item)}
				/>
			{/if}
		{/each}
	</section>
{/if}
