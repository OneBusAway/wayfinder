<!--
	@component
	The rider's latest favorites, and a way to the rest of them.
-->
<script lang="ts">
	import { t } from 'svelte-i18n';
	import PanelHeading from '$components/PanelHeading.svelte';
	import RouteItem from '$components/RouteItem.svelte';
	import StopRow from '$components/stops/StopRow.svelte';
	import { Button } from '$components/ui/button';
	import { Skeleton } from '$components/ui/skeleton';
	import type { Favorite, RouteFavorite, StopFavorite } from '$lib/types';

	interface Props {
		items: Favorite[];
		/** Until they've been read, there's no telling whether there are any. */
		isLoading?: boolean;
		/** Set until the map has loaded, which comes first. */
		isWaiting: boolean;
		onStopClick: (favorite: StopFavorite) => void;
		onRouteClick: (favorite: RouteFavorite) => void;
		onSeeAll: () => void;
	}

	let {
		items,
		isLoading = false,
		isWaiting,
		onStopClick,
		onRouteClick,
		onSeeAll
	}: Props = $props();
</script>

<section>
	<PanelHeading text={$t('favorites.title')}>
		{#snippet action()}
			{#if items.length > 0 && !isLoading}
				<!-- The heading is out of sight of a screen reader's list of buttons. -->
				<Button
					aria-label={`${$t('favorites.see_all')} (${$t('favorites.title')})`}
					class="-me-3 px-3 font-semibold text-link"
					onclick={onSeeAll}
					size="lg"
					variant="ghost"
				>
					{$t('favorites.see_all')}
				</Button>
			{/if}
		{/snippet}
	</PanelHeading>
	{#if isLoading}
		<!-- As tall as the hint about there being none. -->
		<div class="flex h-14 flex-col justify-center gap-2 px-(--panel-padding) pb-4">
			<Skeleton class="h-3.5 w-7/8" />
			<Skeleton class="h-3 w-2/5" />
		</div>
	{:else}
		{#each items as item (`${item.type}:${item.id}`)}
			{#if item.type === 'stop'}
				<StopRow stop={item} {isWaiting} onclick={onStopClick} />
			{:else}
				<!-- A route is drawn as it opens, so without a map it would open with nothing on it. -->
				<RouteItem
					route={{ ...item, type: item.routeType ?? undefined }}
					disabled={isWaiting}
					onclick={() => onRouteClick(item)}
				/>
			{/if}
		{:else}
			<p class="px-(--panel-padding) pb-4 text-[15px] leading-snug text-muted-foreground">
				{$t('favorites.empty')}. {$t('favorites.empty_hint')}
			</p>
		{/each}
	{/if}
</section>
