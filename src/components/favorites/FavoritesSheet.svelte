<!--
	@component
	The rider's saved stops and routes, newest first.
-->
<script lang="ts">
	import { Signpost, Star } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import ListRow from '$components/ListRow.svelte';
	import BottomSheet from '$components/navigation/BottomSheet.svelte';
	import PanelHeader from '$components/navigation/PanelHeader.svelte';
	import PanelNote from '$components/PanelNote.svelte';
	import RouteItem from '$components/RouteItem.svelte';
	import { Button } from '$components/ui/button';
	import { notifyFavoriteRemoved } from '$lib/favoriteNotifications';
	import { routeHeading } from '$lib/routeHeading';
	import type { Favorite, RouteFavorite, StopFavorite } from '$lib/types';
	import { stopSubtitle } from '$lib/utils';
	import { favorites } from '$stores/favoritesStore';

	interface Props {
		closePane: () => void;
		onStopClick: (favorite: StopFavorite) => void;
		onRouteClick: (favorite: RouteFavorite) => void;
		/** A route picked here that hasn't opened yet. */
		loadingRouteId?: string | null;
		snap?: 'peek' | 'half' | 'full';
	}

	let {
		closePane,
		onStopClick,
		onRouteClick,
		loadingRouteId = null,
		snap = $bindable('full')
	}: Props = $props();

	const items = $derived($favorites as Favorite[]);
	const nameOf = (item: Favorite) => {
		if (item.type === 'stop') return item.name;
		return item.shortName
			? $t('route_modal_title', { values: { name: item.shortName } })
			: routeHeading({ ...item, type: undefined }, $t).title;
	};

	function remove(item: Favorite) {
		favorites.remove(item.type, item.id);
		notifyFavoriteRemoved();
	}
</script>

<BottomSheet bind:snap>
	{#snippet header()}
		<PanelHeader title={$t('favorites.title')} onBack={closePane} />
	{/snippet}

	<div class="-mx-(--panel-padding) {items.length ? 'border-b border-border' : ''}">
		{#each items as item (`${item.type}:${item.id}`)}
			{@const name = nameOf(item)}
			{#snippet action()}
				<Button
					aria-label={$t('favorites.remove_item', { values: { name } })}
					class="text-link"
					onclick={() => remove(item)}
					size="icon-lg"
					variant="ghost"
				>
					<Star class="size-5" fill="currentColor" />
				</Button>
			{/snippet}
			{#if item.type === 'stop'}
				<ListRow
					title={name}
					subtitle={stopSubtitle(item, $t)}
					{action}
					opens={`stop:${item.id}`}
					onclick={() => onStopClick(item)}
				>
					{#snippet leading()}
						<Signpost class="size-5" />
					{/snippet}
				</ListRow>
			{:else}
				<RouteItem
					route={{ ...item, type: item.routeType ?? undefined }}
					{action}
					isLoading={item.id === loadingRouteId}
					onclick={() => onRouteClick(item)}
				/>
			{/if}
		{:else}
			<PanelNote title={$t('favorites.empty')} hint={$t('favorites.empty_hint')} />
		{/each}
	</div>
</BottomSheet>
