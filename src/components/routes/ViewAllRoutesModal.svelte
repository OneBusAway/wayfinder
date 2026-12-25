<!--
    @component
    Lists every route in the region inside a draggable bottom sheet so the map
    stays visible behind it, at every viewport width. The condensed header (title
    + close action) lives in the drag-handle row; the search field and route list
    scroll in the sheet body.
-->
<script lang="ts">
	import { Button } from '$components/ui/button';
	import BottomSheet from '$components/navigation/BottomSheet.svelte';
	import LoadingSpinner from '$components/LoadingSpinner.svelte';
	import RouteItem from '$components/RouteItem.svelte';
	import * as InputGroup from '$components/ui/input-group';
	import { Search, X } from '@lucide/svelte';
	import { keybinding } from '$lib/keybinding';
	import { tick, untrack } from 'svelte';
	import { t } from 'svelte-i18n';
	import { filterAndSortRoutes } from '$lib/routeUtils';
	import { useCurrentRegion, withRegion } from '$lib/pocket/currentRegion.svelte';
	import type { FormEventHandler } from 'svelte/elements';
	import type { RoutesForAgencyListResponse } from 'onebusaway-sdk/resources/routes-for-agency';
	import type { References } from 'onebusaway-sdk/resources/shared';

	// The server cache attaches each route's agency from the response references.
	type Route = RoutesForAgencyListResponse.Data.List & { agencyInfo?: References.Agency };

	// `/api/oba/routes` answers with `routes` on success and `error` otherwise.
	interface RoutesResponse {
		error?: string;
		routes?: Route[];
	}

	interface Props {
		// Called when the close button is tapped (or Escape is pressed)
		closePane: () => void;
		// Called when a route row is tapped
		handleModalRouteClick: (route: Route) => void;
		// Bindable current snap point of the sheet
		snap?: 'peek' | 'half' | 'full';
	}

	let { handleModalRouteClick, closePane, snap = $bindable('half') }: Props = $props();

	let routes = $state<Route[]>([]);
	let query = $state('');
	let loading = $state(false);
	let loadError = $state(false);
	let queryInput = $state<HTMLInputElement | null>(null);
	let retryButton = $state<HTMLButtonElement | null>(null);
	let emptyStateEl = $state<HTMLDivElement | null>(null);

	const filteredRoutes = $derived<Route[]>(filterAndSortRoutes(routes, query) as Route[]);

	const region = useCurrentRegion();

	// Loads the list when the sheet opens, and again whenever the region changes.
	$effect(() => {
		void region.id;
		untrack(fetchRoutes);
		return () => routesRequest?.abort();
	});

	let routesRequest: AbortController | null = null;

	async function fetchRoutes() {
		routesRequest?.abort();
		const request = new AbortController();
		routesRequest = request;
		try {
			loading = true;
			loadError = false;
			const response = await fetch(withRegion('/api/oba/routes'), { signal: request.signal });

			if (!response.ok) {
				const data: RoutesResponse = await response.json().catch(() => ({}));
				if (request.signal.aborted) return;
				console.error('Failed to fetch routes:', data?.error ?? response.statusText);
				loadError = true;
				routes = [];
				return;
			}

			const data: RoutesResponse = await response.json();
			if (request.signal.aborted) return;
			if (!Array.isArray(data?.routes)) {
				throw new TypeError('Invalid routes payload');
			}
			routes = data.routes;
		} catch (error) {
			if (request.signal.aborted) return;
			console.error('Error fetching routes:', error);
			loadError = true;
			routes = [];
		} finally {
			if (routesRequest === request) loading = false;
		}
	}

	// Retrying unmounts the retry button while loading, so restore focus once
	// the resulting state renders rather than dropping it to the document body.
	async function handleRetry() {
		await fetchRoutes();
		await tick();
		if (loadError) {
			retryButton?.focus();
		} else if (routes.length > 0) {
			queryInput?.focus();
		} else {
			emptyStateEl?.focus();
		}
	}

	const handleSearch: FormEventHandler<HTMLInputElement> = function handleSearch(event) {
		query = event.currentTarget.value;
	};

	// Clearing removes the clear button, so move focus back to the field rather
	// than letting it fall to the document.
	function clearSearch() {
		query = '';
		queryInput?.focus();
	}

	// Escape clears a typed query first; only an empty field lets it close the
	// sheet. The sheet's keybinding skips events this has already handled.
	function handleSearchKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || query === '') return;
		event.preventDefault();
		clearSearch();
	}
</script>

<BottomSheet bind:snap>
	{#snippet header()}
		<div class="flex items-center gap-2.5" use:keybinding={{ code: 'Escape', callback: closePane }}>
			<p class="min-w-0 flex-1 truncate text-base font-semibold text-black dark:text-white">
				{$t('search.all_routes')}
			</p>
			<Button aria-label={$t('sheet.close')} onclick={closePane} size="icon-sm" variant="secondary">
				<X class="h-4 w-4" />
			</Button>
		</div>
	{/snippet}

	{#if loading}
		<LoadingSpinner />
	{:else if loadError}
		<div
			role="alert"
			class="flex flex-col items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-6 text-center dark:border-red-900/50 dark:bg-red-950/30"
		>
			<p class="text-sm font-medium text-red-800 dark:text-red-200">
				{$t('search.routes_load_failed')}
			</p>
			<Button type="button" variant="outline" bind:ref={retryButton} onclick={handleRetry}>
				{$t('search.retry')}
			</Button>
		</div>
	{:else if routes.length > 0}
		<div>
			<div class="sticky top-0 z-10 bg-surface py-2 dark:bg-surface-dark">
				<label for="route-query" class="sr-only">{$t('search.search_for_routes')}</label>
				<InputGroup.Root class="bg-background">
					<InputGroup.Input
						id="route-query"
						bind:ref={queryInput}
						placeholder={$t('search.search_for_routes')}
						bind:value={query}
						oninput={handleSearch}
						onkeydown={handleSearchKeydown}
					/>
					<InputGroup.Addon>
						<Search />
					</InputGroup.Addon>
					{#if query}
						<InputGroup.Addon align="inline-end">
							<InputGroup.Button
								aria-label={$t('search.clear')}
								onclick={clearSearch}
								size="icon-sm"
							>
								<X />
							</InputGroup.Button>
						</InputGroup.Addon>
					{/if}
				</InputGroup.Root>
			</div>

			<div>
				{#if filteredRoutes.length > 0}
					{#each filteredRoutes as route (route.id)}
						<RouteItem {route} {handleModalRouteClick} />
					{/each}
				{:else}
					<div class="flex h-full items-center justify-center text-gray-400 dark:text-gray-500">
						{$t('search.no_routes_found')}
					</div>
				{/if}
			</div>
		</div>
	{:else}
		<div
			bind:this={emptyStateEl}
			tabindex="-1"
			class="flex items-center justify-center p-6 text-center text-sm text-gray-500 outline-none dark:text-gray-400"
		>
			{$t('search.no_routes_found')}
		</div>
	{/if}
</BottomSheet>
