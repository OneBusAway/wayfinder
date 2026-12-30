<!--
    @component
    The current region's name as a button, and the dialog it opens to jump to
    another region. Only shown where Wayfinder covers more than one. Short of room,
    its name gives way before the rest of the navigation bar does.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { navigating } from '$app/stores';
	import { Button } from '$components/ui/button';
	import * as Dialog from '$components/ui/dialog';
	import * as InputGroup from '$components/ui/input-group';
	import LoadingSpinner from '$components/LoadingSpinner.svelte';
	import { switchToRegion, useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import { loadRegions } from '$lib/pocket/regionList';
	import type { PocketRegionSummary } from '$lib/pocket/types';
	import { ChevronDown, MapPinned, Search } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import RegionList from './RegionList.svelte';

	interface Props {
		/** Show the region's name on the button, rather than only an icon. */
		showName?: boolean;
	}

	let { showName = true }: Props = $props();

	const region = useCurrentRegion();

	let open = $state(false);
	let query = $state('');
	let regions = $state.raw<PocketRegionSummary[] | null>(null);
	let listFailed = $state(false);
	// The row of the region being switched to, and of the one that couldn't be.
	let choosingRow = $state<string | null>(null);
	let failedRow = $state<string | null>(null);
	let list = $state<ReturnType<typeof RegionList> | null>(null);
	let searchInput = $state<HTMLInputElement | null>(null);

	async function loadList() {
		listFailed = false;
		try {
			regions = await loadRegions();
		} catch (error) {
			console.error('Error loading regions:', error);
			listFailed = true;
		}
	}

	function handleOpenChange(isOpen: boolean) {
		if (!isOpen) return;
		query = '';
		failedRow = null;
		if (!regions) loadList();
	}

	async function chooseRegion(id: string, row: string) {
		if (choosingRow) return;
		choosingRow = row;
		failedRow = null;
		try {
			const chosen = await switchToRegion(id);
			// Null when something newer moved the rider elsewhere.
			if (!chosen) return;
			open = false;
			// The map takes the event when it's on screen; any other page goes to it.
			// So does a map the rider was leaving, or the page on its way (a stop's)
			// would still open and take them back to its region.
			const isUnclaimed = window.dispatchEvent(
				new CustomEvent('regionChosen', { cancelable: true, detail: { region: chosen } })
			);
			if (isUnclaimed || $navigating) {
				// eslint-disable-next-line svelte/no-navigation-without-resolve
				await goto('/');
			}
		} catch (error) {
			console.error('Error choosing a region:', error);
			failedRow = row;
		} finally {
			choosingRow = null;
		}
	}

	// Escape clears a search before it closes the dialog.
	function handleEscape(event: KeyboardEvent) {
		if (!query) return;
		event.preventDefault();
		query = '';
		searchInput?.focus();
	}
</script>

<Dialog.Root bind:open onOpenChange={handleOpenChange}>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="nav"
				size="nav"
				title={$t('regions.choose')}
				class="-me-2 min-w-0 shrink-999 max-md:font-semibold md:-me-3"
			>
				{#if showName}
					<span class="truncate" dir="auto">{region.name}</span>
					<ChevronDown aria-hidden="true" class="size-3.5 max-[374px]:hidden" />
				{:else}
					<MapPinned aria-hidden="true" />
					<span class="sr-only">{region.name}</span>
				{/if}
				<span class="sr-only">{$t('regions.choose')}</span>
			</Button>
		{/snippet}
	</Dialog.Trigger>

	<Dialog.Content
		class="flex h-[min(36rem,calc(100dvh_-_10rem))] flex-col sm:max-w-md"
		onkeydown={(event) => list?.moveFocus(event)}
		onEscapeKeydown={handleEscape}
	>
		<Dialog.Header>
			<Dialog.Title>{$t('regions.choose')}</Dialog.Title>
		</Dialog.Header>

		<label for="region-query" class="sr-only">{$t('regions.search')}</label>
		<InputGroup.Root class="shrink-0">
			<InputGroup.Input
				id="region-query"
				autocomplete="off"
				placeholder={$t('regions.search_hint')}
				bind:ref={searchInput}
				bind:value={query}
			/>
			<InputGroup.Addon>
				<Search />
			</InputGroup.Addon>
		</InputGroup.Root>

		{#if listFailed}
			<div role="alert" class="flex flex-col items-center gap-3 p-6 text-center">
				<p>{$t('regions.load_failed')}</p>
				<Button variant="outline" onclick={loadList}>{$t('search.retry')}</Button>
			</div>
		{:else if !regions}
			<LoadingSpinner />
		{:else}
			<RegionList
				bind:this={list}
				{regions}
				{query}
				currentId={region.id}
				{choosingRow}
				{failedRow}
				onchoose={chooseRegion}
				onleave={() => searchInput?.focus()}
			/>
		{/if}
	</Dialog.Content>
</Dialog.Root>
