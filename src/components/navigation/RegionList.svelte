<!--
    @component
    Regions by state, with the way out to a country's states and to every country above
    them. A search finds them all from wherever the rider is in the list.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import * as Breadcrumb from '$components/ui/breadcrumb';
	import { Button } from '$components/ui/button';
	import { listLevel } from '$lib/panelTransition';
	import {
		groupRegions,
		homeGroupKey,
		nameInGroup,
		searchRegions,
		type FoundGroup,
		type RegionCountry,
		type RegionGroup
	} from '$lib/pocket/regionList';
	import type { PocketRegionSummary } from '$lib/pocket/types';
	import { Check, ChevronRight, LoaderCircle } from '@lucide/svelte';
	import { locale, t } from 'svelte-i18n';

	type Level = 'regions' | 'states' | 'countries';

	interface Props {
		regions: PocketRegionSummary[];
		query: string;
		/** The region the rider is in. */
		currentId: string | null;
		/** The rows being opened, and that couldn't be. A region can have several. */
		choosingRow: string | null;
		failedRow: string | null;
		onchoose: (id: string, row: string) => void;
		/** Asked to go up from the top of the list. */
		onleave: () => void;
	}

	let { regions, query, currentId, choosingRow, failedRow, onchoose, onleave }: Props = $props();

	const countries = $derived(
		groupRegions(regions, { locale: $locale, elsewhere: $t('regions.elsewhere') })
	);
	const current = $derived(regions.find(({ id }) => id === currentId));

	// Where in the list the rider is: at first, their own state.
	let level = $state<Level>('regions');
	let countryCode = $state(untrackedCurrent()?.place?.country ?? '');
	let groupKey = $state(currentGroupKey());
	let direction = $state<'in' | 'out' | null>(null);

	let listEl = $state<HTMLElement | null>(null);
	let listHeight = $state(0);

	const country = $derived(countries.find(({ code }) => code === countryCode) ?? countries[0]);
	const hasStates = $derived((country?.groups.length ?? 0) > 1 || !!country?.groups[0]?.name);
	const group = $derived(country?.groups.find(({ key }) => key === groupKey) ?? country?.groups[0]);

	const isSearching = $derived(query.trim() !== '');
	const found = $derived(isSearching ? searchRegions(countries, query) : []);
	const foundCount = $derived(new Set(found.flatMap((f) => f.regions.map(({ id }) => id))).size);
	const sections = $derived<FoundGroup[]>(
		isSearching
			? found
			: (country?.groups ?? []).map((group) => ({ country, group, regions: group.regions }))
	);
	// Nothing above a list that doesn't say where its regions are.
	const hasPath = $derived(countries.length > 1 || hasStates);

	// Back from a search, or at first, the list is where the rider was in it.
	$effect(() => {
		if (!listEl) return;
		if (query.trim()) listEl.scrollTop = 0;
		else tick().then(() => scrollToPlace());
	});

	function untrackedCurrent() {
		return regions.find(({ id }) => id === currentId);
	}

	function currentGroupKey() {
		const region = untrackedCurrent();
		return region ? homeGroupKey(region) : '';
	}

	/** The element for where the rider is: a state's section, or a place's row. */
	function placeElement(): HTMLElement | undefined {
		const key = level === 'countries' ? countryCode : groupKey;
		return [...(listEl?.querySelectorAll<HTMLElement>('[data-place]') ?? [])].find(
			(el) => el.dataset.place === key
		);
	}

	function scrollToPlace() {
		if (!listEl) return;
		const place = placeElement();
		// A row is shown with some of what comes before it, a state from its heading.
		const above = level === 'regions' ? 0 : 88;
		listEl.scrollTop = place ? place.offsetTop - above : 0;
	}

	/** Shows another level, with the focus where the rider came from or is headed. */
	async function show(next: Level, towards: 'in' | 'out') {
		level = next;
		direction = towards;
		await tick();
		scrollToPlace();
		const place = placeElement();
		const target = place?.matches('button') ? place : (place ?? listEl)?.querySelector('button');
		target?.focus({ preventScroll: true });
	}

	function openCountry(next: RegionCountry) {
		countryCode = next.code;
		const isHere = (current?.place?.country ?? '') === next.code;
		groupKey = isHere ? currentGroupKey() : (next.groups[0]?.key ?? '');
		show(next.groups.length > 1 || next.groups[0]?.name ? 'states' : 'regions', 'in');
	}

	function openState(next: RegionGroup) {
		groupKey = next.key;
		show('regions', 'in');
	}

	/** The path names the state at the top of the list. */
	function followScroll() {
		if (!listEl || level !== 'regions' || isSearching) return;
		let key: string | undefined;
		for (const el of listEl.querySelectorAll<HTMLElement>('section[data-place]')) {
			if (key !== undefined && el.offsetTop > listEl.scrollTop + 8) break;
			key = el.dataset.place;
		}
		if (key !== undefined) groupKey = key;
	}

	/** Arrow keys move through the list, and up from its top back to the search. */
	export function moveFocus(event: KeyboardEvent) {
		if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
		const buttons = [...(listEl?.querySelectorAll('button') ?? [])];
		const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
		if (at === -1 && event.key === 'ArrowUp') return;
		event.preventDefault();
		if (at === -1) {
			// Into the list where it is, which can be far from its top.
			const place = isSearching ? undefined : placeElement();
			const first = place?.matches('button') ? place : place?.querySelector('button');
			(first ?? buttons[0])?.focus();
		} else if (at === 0 && event.key === 'ArrowUp') onleave();
		else buttons[event.key === 'ArrowDown' ? at + 1 : at - 1]?.focus();
	}
</script>

{#snippet step(name: string, onclick: () => void)}
	<Breadcrumb.Item class="shrink-0">
		<Button variant="ghost" class="h-11 px-1.5 text-link" {onclick}>{name}</Button>
	</Breadcrumb.Item>
	<Breadcrumb.Separator />
{/snippet}

{#snippet here(name: string)}
	<Breadcrumb.Item class="min-w-0">
		<Breadcrumb.Page
			role={undefined}
			aria-disabled={undefined}
			aria-current="location"
			class="truncate px-1.5 font-semibold"
		>
			{name}
		</Breadcrumb.Page>
	</Breadcrumb.Item>
{/snippet}

{#snippet placeRow(
	key: string,
	name: string,
	count: number,
	isCurrent: boolean,
	onclick: () => void
)}
	<li>
		<Button
			variant="ghost"
			class="h-auto min-h-11 w-full justify-start gap-3 px-3 py-2 text-start whitespace-normal"
			data-place={key}
			aria-current={isCurrent ? 'true' : undefined}
			{onclick}
		>
			<span class="min-w-0 flex-1 text-base">{name}</span>
			{#if isCurrent}
				<Check aria-hidden="true" />
			{/if}
			<span class="font-normal text-muted-foreground tabular-nums">
				{$t('regions.count', { values: { count } })}
			</span>
			<ChevronRight aria-hidden="true" class="text-muted-foreground rtl:rotate-180" />
		</Button>
	</li>
{/snippet}

{#if isSearching || hasPath}
	<div class="-mt-3 -mb-4 flex h-11 shrink-0 items-center border-b px-1.5">
		<p role="status" class={['px-1.5 text-muted-foreground', !isSearching && 'sr-only']}>
			{#if isSearching}
				{foundCount > 0
					? $t('regions.found', { values: { count: foundCount } })
					: $t('regions.no_matches')}
			{/if}
		</p>
		{#if !isSearching}
			<Breadcrumb.Root aria-label={$t('regions.path')} class="min-w-0">
				<Breadcrumb.List class="flex-nowrap gap-0">
					{#if level === 'countries'}
						{@render here($t('regions.countries'))}
					{:else}
						{#if countries.length > 1}
							{@render step($t('regions.countries'), () => show('countries', 'out'))}
						{/if}
						{#if level === 'regions' && hasStates}
							{@render step(country.name, () => show('states', 'out'))}
							{@render here(group.name)}
						{:else}
							{@render here(country.name)}
						{/if}
					{/if}
				</Breadcrumb.List>
			</Breadcrumb.Root>
		{/if}
	</div>
{/if}

<div
	bind:this={listEl}
	bind:clientHeight={listHeight}
	onscroll={followScroll}
	class="relative -mx-2 min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 py-1"
>
	{#if isSearching && foundCount === 0}
		<p class="p-6 text-center text-muted-foreground">{$t('regions.no_matches_hint')}</p>
	{:else}
		{#key isSearching ? 'search' : `${level} ${countryCode}`}
			<div in:listLevel={{ direction: isSearching ? null : direction }}>
				{#if isSearching || level === 'regions'}
					{#each sections as { country, group, regions }, i (group.key)}
						{@const heading = [group.name, isSearching && countries.length > 1 && country.name]
							.filter(Boolean)
							.join(', ')}
						<!-- The last state has room under it to come to the top like any other. -->
						<section
							data-place={group.key}
							aria-label={heading || undefined}
							style:min-height={!isSearching && i > 0 && i === sections.length - 1
								? `${listHeight}px`
								: undefined}
						>
							{#if heading}
								<h3 class="px-3 pt-4 pb-1 text-sm font-bold text-link">{heading}</h3>
							{/if}
							<ul>
								{#each regions as region (region.id)}
									{@const row = `${group.key}/${region.id}`}
									<li>
										<Button
											variant="ghost"
											class="h-auto min-h-11 w-full justify-start gap-3 px-3 py-2 text-start whitespace-normal"
											aria-busy={choosingRow === row}
											aria-current={region.id === currentId ? 'true' : undefined}
											onclick={() => onchoose(region.id, row)}
										>
											<span class="min-w-0 flex-1">
												<span class="block text-base">{nameInGroup(region, group)}</span>
												<span class="line-clamp-2 text-xs font-normal text-muted-foreground">
													{region.agencies.join(', ')}
												</span>
												{#if failedRow === row}
													<span role="alert" class="block text-xs text-destructive">
														{$t('regions.choose_failed')}
													</span>
												{/if}
											</span>
											{#if choosingRow === row}
												<LoaderCircle class="animate-spin" />
											{:else if region.id === currentId}
												<Check aria-hidden="true" />
											{/if}
										</Button>
									</li>
								{/each}
							</ul>
						</section>
					{/each}
				{:else if level === 'states'}
					<ul>
						{#each country.groups as group (group.key)}
							{@render placeRow(
								group.key,
								group.name,
								group.regions.length,
								group.regions.some(({ id }) => id === currentId),
								() => openState(group)
							)}
						{/each}
					</ul>
				{:else}
					<ul>
						{#each countries as country (country.code)}
							{@render placeRow(
								country.code,
								country.name,
								country.count,
								(current?.place?.country ?? '') === country.code,
								() => openCountry(country)
							)}
						{/each}
					</ul>
				{/if}
			</div>
		{/key}
	{/if}
</div>
