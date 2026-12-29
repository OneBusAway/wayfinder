<!--
    @component
    Lists every route in the region, with a field to narrow it down.
-->
<script lang="ts">
	import { Button } from '$components/ui/button';
	import BottomSheet from '$components/navigation/BottomSheet.svelte';
	import PanelHeader from '$components/navigation/PanelHeader.svelte';
	import PanelNote from '$components/PanelNote.svelte';
	import RouteItem from '$components/RouteItem.svelte';
	import { Skeleton } from '$components/ui/skeleton';
	import * as InputGroup from '$components/ui/input-group';
	import { Search, X } from '@lucide/svelte';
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
		// Called when the rider goes back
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
		<PanelHeader title={$t('search.all_routes')} onBack={closePane} />
		{#if routes.length > 0 && !loading}
			<div class="px-(--panel-padding) pb-3.5">
				<label for="route-query" class="sr-only">{$t('search.search_for_routes')}</label>
				<InputGroup.Root class="h-11 border-transparent bg-muted dark:bg-muted">
					<InputGroup.Input
						id="route-query"
						bind:ref={queryInput}
						class="text-base"
						placeholder={$t('search.search_for_routes')}
						bind:value={query}
						oninput={handleSearch}
						onkeydown={handleSearchKeydown}
					/>
					<InputGroup.Addon class="ps-3.5">
						<Search class="size-4.5" />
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
		{/if}
	{/snippet}

	<div class="-mx-(--panel-padding)">
		{#if loading}
			<div role="status">
				<span class="sr-only">{$t('loading')}</span>
				{#each Array(8), index (index)}
					<div
						class="flex min-h-14 items-center gap-3.5 border-t border-border px-(--panel-padding)"
						aria-hidden="true"
					>
						<Skeleton class="h-8 w-14" />
						<Skeleton class="h-4 w-1/2" />
					</div>
				{/each}
			</div>
		{:else if loadError}
			<div role="alert" class="border-t border-border">
				<PanelNote title={$t('search.routes_load_failed')}>
					<Button bind:ref={retryButton} onclick={handleRetry} size="lg" variant="outline">
						{$t('search.retry')}
					</Button>
				</PanelNote>
			</div>
		{:else}
			{#each filteredRoutes as route (route.id)}
				<RouteItem {route} onclick={handleModalRouteClick} />
			{:else}
				<div
					bind:this={emptyStateEl}
					tabindex="-1"
					role="status"
					class="border-t border-border outline-none"
				>
					<PanelNote
						title={$t('search.no_routes_found')}
						hint={query ? $t('search.no_routes_hint') : undefined}
					/>
				</div>
			{/each}
		{/if}
	</div>
</BottomSheet>
