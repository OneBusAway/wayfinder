<!--
    @component
    The current region's name as a button, and the dialog it opens to jump to
    another region. Only shown where Wayfinder covers more than one.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { navigating } from '$app/stores';
	import { Button } from '$components/ui/button';
	import * as Dialog from '$components/ui/dialog';
	import * as InputGroup from '$components/ui/input-group';
	import LoadingSpinner from '$components/LoadingSpinner.svelte';
	import { switchToRegion, useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import { filterRegions, loadRegions } from '$lib/pocket/regionList';
	import type { PocketRegionSummary } from '$lib/pocket/types';
	import { Check, ChevronDown, LoaderCircle, MapPinned, Search } from '@lucide/svelte';
	import { t } from 'svelte-i18n';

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
	// The region being switched to, and the one that couldn't be.
	let choosingId = $state<string | null>(null);
	let failedId = $state<string | null>(null);
	let listEl = $state<HTMLUListElement | null>(null);
	let searchInput = $state<HTMLInputElement | null>(null);

	const matches = $derived(filterRegions(regions ?? [], query));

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
		failedId = null;
		if (!regions) loadList();
	}

	async function chooseRegion(id: string) {
		if (choosingId) return;
		choosingId = id;
		failedId = null;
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
			failedId = id;
		} finally {
			choosingId = null;
		}
	}

	// Arrow keys move through the list, and up from its top back to the search.
	function handleArrowKeys(event: KeyboardEvent) {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		const buttons = [...(listEl?.querySelectorAll('button') ?? [])];
		const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
		const next = event.key === 'ArrowDown' ? at + 1 : at - 1;
		if (at === -1 && event.key === 'ArrowUp') return;
		event.preventDefault();
		if (next < 0) searchInput?.focus();
		else buttons[next]?.focus();
	}
</script>

<Dialog.Root bind:open onOpenChange={handleOpenChange}>
	<Dialog.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="ghost"
				size={showName ? 'sm' : 'icon-sm'}
				title={$t('regions.choose')}
				class="region-name min-w-0 shrink text-brand-foreground hover:bg-black/10 hover:text-brand-foreground aria-expanded:bg-black/10 aria-expanded:text-brand-foreground dark:hover:bg-white/10 dark:aria-expanded:bg-white/10 {showName
					? 'px-2 text-lg font-extrabold md:text-xl'
					: ''}"
			>
				{#if showName}
					<span class="truncate">{region.name}</span>
					<ChevronDown aria-hidden="true" />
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
		onkeydown={handleArrowKeys}
	>
		<Dialog.Header>
			<Dialog.Title>{$t('regions.choose')}</Dialog.Title>
		</Dialog.Header>

		<label for="region-query" class="sr-only">{$t('regions.search')}</label>
		<InputGroup.Root class="shrink-0">
			<InputGroup.Input
				id="region-query"
				autocomplete="off"
				placeholder={$t('regions.search')}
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
		{:else if matches.length === 0}
			<p role="status" class="p-6 text-center text-muted-foreground">{$t('regions.no_matches')}</p>
		{:else}
			<ul bind:this={listEl} class="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 py-1">
				{#each matches as { id, name, agencies } (id)}
					<li>
						<Button
							variant="ghost"
							class="h-auto w-full justify-start gap-3 px-3 py-2 text-start whitespace-normal"
							aria-busy={choosingId === id}
							aria-current={region.id === id ? 'true' : undefined}
							onclick={() => chooseRegion(id)}
						>
							<span class="min-w-0 flex-1">
								<span class="block text-base">{name}</span>
								<span class="line-clamp-2 text-xs font-normal text-muted-foreground">
									{agencies.join(', ')}
								</span>
								{#if failedId === id}
									<span role="alert" class="block text-xs text-destructive">
										{$t('regions.choose_failed')}
									</span>
								{/if}
							</span>
							{#if choosingId === id}
								<LoaderCircle class="animate-spin" />
							{:else if region.id === id}
								<Check aria-hidden="true" />
							{/if}
						</Button>
					</li>
				{/each}
			</ul>
		{/if}
	</Dialog.Content>
</Dialog.Root>
