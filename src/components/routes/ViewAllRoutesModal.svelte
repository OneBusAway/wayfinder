<!--
    @component
    Lists every route in the region, with a field to search it and choices of
    agency and kind of service to narrow it down. Where the map draws them all
    behind it, it is told which the rider is looking for.
-->
<script lang="ts">
	import { Button } from '$components/ui/button';
	import BottomSheet from '$components/navigation/BottomSheet.svelte';
	import PanelHeader from '$components/navigation/PanelHeader.svelte';
	import PanelNote from '$components/PanelNote.svelte';
	import RouteItem from '$components/RouteItem.svelte';
	import { Skeleton } from '$components/ui/skeleton';
	import * as InputGroup from '$components/ui/input-group';
	import { NativeSelect, NativeSelectOption } from '$components/ui/native-select';
	import { Search, X } from '@lucide/svelte';
	import { onDestroy, tick, untrack } from 'svelte';
	import { t } from 'svelte-i18n';
	import {
		applyRouteFilter,
		routeAgencies,
		routeModes,
		type RouteFilter,
		type RouteMode
	} from '$lib/routeFilter';
	import { filterAndSortRoutes } from '$lib/routeUtils';
	import { useCurrentRegion, withRegion } from '$lib/pocket/currentRegion.svelte';
	import type { FormEventHandler } from 'svelte/elements';
	import { type AgencyRoute as Route, RoutesList } from '$lib/routesList.svelte';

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
		/** The list as it was left, to come back to. */
		list?: RoutesList;
		/** A route picked here that hasn't opened yet. */
		loadingRouteId?: string | null;
		// Bindable current snap point of the sheet
		snap?: 'peek' | 'half' | 'full';
		/** Called with the routes a search leaves in the list, or null when there is none. */
		onMatch?: (routeIds: Set<string> | null) => void;
		/** Called with the route the pointer or the focus is on, or null. */
		onRoutePoint?: (routeId: string | null) => void;
		/** How many vehicles the map shows, where it shows them all. */
		vehicleCount?: number | null;
		// Bindable: the sheet's own element, to measure
		element?: HTMLElement | null;
	}

	let {
		handleModalRouteClick,
		closePane,
		list = new RoutesList(),
		loadingRouteId = null,
		snap = $bindable('half'),
		onMatch,
		onRoutePoint,
		vehicleCount = null,
		element = $bindable(null)
	}: Props = $props();

	let sheet = $state<ReturnType<typeof BottomSheet> | null>(null);
	let loading = $state(false);
	let loadError = $state(false);
	let queryInput = $state<HTMLInputElement | null>(null);
	let retryButton = $state<HTMLButtonElement | null>(null);
	let emptyStateEl = $state<HTMLDivElement | null>(null);

	const agencies = $derived(routeAgencies(list.routes));
	const modes = $derived(routeModes(list.routes, list.filter.agencyId));
	const filteredRoutes = $derived<Route[]>(
		filterAndSortRoutes(applyRouteFilter(list.routes, list.filter), list.query) as Route[]
	);

	const MODE_LABELS: Record<RouteMode, string> = {
		light_rail: 'search.light_rail',
		subway: 'search.subway',
		train: 'vehicle.train',
		ferry: 'vehicle.ferry',
		bus: 'vehicle.bus',
		other: 'search.other_services'
	};

	function pick(picked: Partial<RouteFilter>) {
		list.filterBy({ ...list.filter, ...picked });
		sheet?.scrollToTop();
	}

	// The button goes away with the empty list it is in.
	function clearFilter() {
		list.clearFilter();
		queryInput?.focus();
	}

	$effect(() => {
		// Until the region's own routes are here, a search says nothing about them.
		const isSearching = !loading && !loadError && list.query.trim() !== '';
		const matched = isSearching ? new Set(filteredRoutes.map((route) => route.id)) : null;
		untrack(() => onMatch?.(matched));
	});

	let pointedRouteId: string | null = null;

	function pointRoute(routeId: string, isPointed: boolean) {
		// Leaving one row comes after entering the next, when the focus moves.
		if (!isPointed && pointedRouteId !== routeId) return;
		pointedRouteId = isPointed ? routeId : null;
		onRoutePoint?.(pointedRouteId);
	}

	// A row that leaves the list from under the pointer never says that it was left.
	$effect(() => {
		// Another region's routes take the place of them all while they load.
		const listed = loading ? [] : filteredRoutes;
		const pointed = pointedRouteId;
		if (pointed === null || listed.some((route) => route.id === pointed)) return;
		untrack(() => pointRoute(pointed, false));
	});

	onDestroy(() => {
		onMatch?.(null);
		onRoutePoint?.(null);
	});

	const region = useCurrentRegion();

	// Loads the list when the sheet opens, and again whenever the region changes.
	$effect(() => {
		const regionId = region.id;
		const isKept = list.loadedFor !== null && list.loadedFor.regionId === regionId;
		if (!isKept) untrack(fetchRoutes);
		return () => routesRequest?.abort();
	});

	let routesRequest: AbortController | null = null;

	async function fetchRoutes() {
		routesRequest?.abort();
		const request = new AbortController();
		const regionId = region.id;
		list.loadedFor = null;
		// Another region has agencies of its own.
		list.clearFilter();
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
				list.routes = [];
				return;
			}

			const data: RoutesResponse = await response.json();
			if (request.signal.aborted) return;
			if (!Array.isArray(data?.routes)) {
				throw new TypeError('Invalid routes payload');
			}
			list.routes = data.routes;
			list.loadedFor = { regionId };
		} catch (error) {
			if (request.signal.aborted) return;
			console.error('Error fetching routes:', error);
			loadError = true;
			list.routes = [];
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
		} else if (list.routes.length > 0) {
			queryInput?.focus();
		} else {
			emptyStateEl?.focus();
		}
	}

	const handleSearch: FormEventHandler<HTMLInputElement> = function handleSearch(event) {
		list.query = event.currentTarget.value;
	};

	// Clearing removes the clear button, so move focus back to the field rather
	// than letting it fall to the document.
	function clearSearch() {
		list.query = '';
		queryInput?.focus();
	}

	// Escape clears a typed query first; only an empty field lets it close the
	// sheet. The sheet's keybinding skips events this has already handled.
	function handleSearchKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || list.query === '') return;
		event.preventDefault();
		clearSearch();
	}
</script>

{#snippet filterSelect(
	label: string,
	allLabel: string,
	value: string | null,
	options: { value: string; label: string }[],
	onPick: (value: string | null) => void
)}
	<!-- A select's value is text: empty stands for no choice. -->
	<NativeSelect
		class="min-w-0 flex-1 [&_select]:h-11 [&_select]:text-base [&_select]:text-ellipsis"
		aria-label={label}
		bind:value={() => value ?? '', (picked) => onPick(picked || null)}
	>
		<NativeSelectOption value="">{allLabel}</NativeSelectOption>
		{#each options as option (option.value)}
			<NativeSelectOption value={option.value}>{option.label}</NativeSelectOption>
		{/each}
	</NativeSelect>
{/snippet}

{#snippet clearFilterButton()}
	<Button onclick={clearFilter} size="lg" variant="outline">{$t('search.clear_filters')}</Button>
{/snippet}

<BottomSheet bind:this={sheet} bind:snap bind:element bind:scrollTop={list.scrollTop}>
	{#snippet header()}
		<PanelHeader title={$t('search.all_routes')} onBack={closePane} />
		{#if list.routes.length > 0 && !loading}
			<div class="px-(--panel-padding) pb-3.5">
				<label for="route-query" class="sr-only">{$t('search.search_for_routes')}</label>
				<InputGroup.Root class="h-11 border-transparent bg-muted dark:bg-muted">
					<InputGroup.Input
						id="route-query"
						bind:ref={queryInput}
						class="text-base"
						placeholder={$t('search.search_for_routes')}
						bind:value={list.query}
						oninput={handleSearch}
						onkeydown={handleSearchKeydown}
					/>
					<InputGroup.Addon class="ps-3.5">
						<Search class="size-4.5" />
					</InputGroup.Addon>
					{#if list.query}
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
				{#if agencies.length > 1 || modes.length > 1}
					<div class="mt-2.5 flex gap-2">
						{#if agencies.length > 1}
							{@render filterSelect(
								$t('search.agency'),
								$t('search.all_agencies'),
								list.filter.agencyId,
								agencies.map(({ id, name }) => ({ value: id, label: name })),
								(agencyId) => pick({ agencyId })
							)}
						{/if}
						{#if modes.length > 1}
							{@render filterSelect(
								$t('search.service_type'),
								$t('search.all_service_types'),
								list.filter.mode,
								modes.map((mode) => ({ value: mode, label: $t(MODE_LABELS[mode]) })),
								(mode) => pick({ mode: mode as RouteMode | null })
							)}
						{/if}
					</div>
				{/if}
				{#if vehicleCount}
					<p class="mt-2.5 flex items-center gap-2 text-sm text-muted-foreground">
						<span aria-hidden="true" class="size-2 flex-none rounded-full bg-on-time"></span>
						{$t('search.vehicles_on_map', { values: { count: vehicleCount } })}
					</p>
				{/if}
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
				<RouteItem
					{route}
					isLoading={route.id === loadingRouteId}
					onclick={handleModalRouteClick}
					onpoint={onRoutePoint && ((isPointed) => pointRoute(route.id, isPointed))}
				/>
			{:else}
				<div
					bind:this={emptyStateEl}
					tabindex="-1"
					role="status"
					class="border-t border-border outline-none"
				>
					<PanelNote
						title={$t('search.no_routes_found')}
						hint={list.query ? $t('search.no_routes_hint') : undefined}
						children={list.filteredIds ? clearFilterButton : undefined}
					/>
				</div>
			{/each}
		{/if}
	</div>
</BottomSheet>
