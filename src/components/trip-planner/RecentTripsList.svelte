<!--
	@component
	The rider's pinned trips and latest searches, each a tap away from running again.
-->
<script lang="ts">
	import { Pin, X } from '@lucide/svelte';
	import { tick } from 'svelte';
	import { t } from 'svelte-i18n';
	import ListRow from '$components/ListRow.svelte';
	import { Button } from '$components/ui/button';
	import type { SavedTrip } from '$lib/types';
	import { isMatch, pinnedTrips } from '$stores/pinnedTripsStore';
	import { recentTrips } from '$stores/recentTripsStore';

	interface Props {
		onSelect: (trip: SavedTrip) => void;
	}

	let { onSelect }: Props = $props();

	const id = $props.id();
	let isPinLimitReached = $state(false);
	let isConfirmingClear = $state(false);
	let list = $state<HTMLElement>();
	let clearAllButton = $state<HTMLElement | null>(null);
	let cancelButton = $state<HTMLElement | null>(null);

	const pinned = $derived($pinnedTrips as SavedTrip[]);
	const recent = $derived(
		($recentTrips as SavedTrip[]).filter((trip) => !pinned.some((other) => isMatch(other, trip)))
	);
	const placesOf = (trip: SavedTrip) => ({ from: trip.fromPlace, to: trip.toPlace });

	async function togglePin(trip: SavedTrip) {
		isPinLimitReached = pinnedTrips.togglePin(trip) === 'limit';
		// The trip moves to the other list, and focus goes with it.
		await tick();
		list?.querySelector<HTMLElement>(`[data-pin="${CSS.escape(trip.id)}"]`)?.focus();
	}

	async function removeRecent(trip: SavedTrip) {
		recentTrips.removeTrip(trip.id);
		await tick();
		list?.querySelector('button')?.focus();
	}

	async function askToClear() {
		isConfirmingClear = true;
		await tick();
		cancelButton?.focus();
	}

	async function cancelClear() {
		isConfirmingClear = false;
		await tick();
		clearAllButton?.focus();
	}

	function clearAll() {
		isConfirmingClear = false;
		recentTrips.clearAll();
	}

	function handleConfirmKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		// Not for the panel, which Escape would close.
		event.preventDefault();
		cancelClear();
	}
</script>

{#snippet row(trip: SavedTrip, isPinned: boolean)}
	{#snippet action()}
		<Button
			aria-label={$t('trip-planner.pin_trip', { values: placesOf(trip) })}
			aria-pressed={isPinned}
			class={isPinned ? 'text-link' : 'text-muted-foreground'}
			data-pin={trip.id}
			onclick={() => togglePin(trip)}
			size="icon-lg"
			variant="ghost"
		>
			<Pin class="size-4.5" fill={isPinned ? 'currentColor' : 'none'} />
		</Button>
		{#if !isPinned}
			<Button
				aria-label={$t('trip-planner.remove_recent_trip', { values: placesOf(trip) })}
				class="text-muted-foreground"
				onclick={() => removeRecent(trip)}
				size="icon-lg"
				variant="ghost"
			>
				<X class="size-4.5" />
			</Button>
		{/if}
	{/snippet}
	<ListRow
		title={trip.toPlace}
		subtitle={$t('trip-planner.from_place', { values: { place: trip.fromPlace } })}
		{action}
		onclick={() => onSelect(trip)}
	/>
{/snippet}

<div bind:this={list} class="-mx-(--panel-padding)">
	{#if isPinLimitReached}
		<p role="alert" class="px-(--panel-padding) pt-3 text-sm text-destructive">
			{$t('trip-planner.pin_limit_reached')}
		</p>
	{/if}

	{#if pinned.length > 0}
		<h3 class="px-(--panel-padding) pt-5 pb-2 text-sm font-semibold text-muted-foreground">
			{$t('trip-planner.pinned_trips')}
		</h3>
		{#each pinned as trip (trip.id)}
			{@render row(trip, true)}
		{/each}
	{/if}

	{#if recent.length > 0}
		<div class="flex items-end justify-between gap-3 ps-(--panel-padding) pe-1.5 pt-1.5 md:pe-2.5">
			<h3 class="pt-3.5 pb-2 text-sm font-semibold text-muted-foreground">
				{$t('trip-planner.recent_searches')}
			</h3>
			{#if !isConfirmingClear}
				<Button
					bind:ref={clearAllButton}
					class="h-11 px-2.5 font-semibold text-link"
					onclick={askToClear}
					variant="ghost"
				>
					{$t('trip-planner.clear_all')}
				</Button>
			{/if}
		</div>
		{#if isConfirmingClear}
			<!-- Listens for Escape from the buttons inside it. -->
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<div
				role="group"
				aria-labelledby="{id}-clear"
				class="border-t border-border bg-muted px-(--panel-padding) py-3.5"
				onkeydown={handleConfirmKeydown}
			>
				<p id="{id}-clear" class="text-base">
					{$t('trip-planner.clear_recent_searches_confirmation')}
				</p>
				<div class="mt-3 flex gap-2">
					<Button class="h-11 px-4" onclick={clearAll} variant="destructive">
						{$t('search.clear')}
					</Button>
					<Button bind:ref={cancelButton} class="h-11 px-4" onclick={cancelClear} variant="outline">
						{$t('trip-planner.cancel')}
					</Button>
				</div>
			</div>
		{/if}
		{#each recent as trip (trip.id)}
			{@render row(trip, false)}
		{/each}
	{/if}
</div>
