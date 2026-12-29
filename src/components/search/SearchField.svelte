<script lang="ts">
	import * as InputGroup from '$components/ui/input-group';
	import { LoaderCircle, Search, X } from '@lucide/svelte';
	import type { FormEventHandler } from 'svelte/elements';
	import type { SearchResults } from '$lib/types';
	import analytics from '$lib/Insights';
	import { t } from 'svelte-i18n';
	import { onDestroy, untrack } from 'svelte';
	import { notifications } from '$stores/notificationStore';
	import { useCurrentRegion, withRegion } from '$lib/pocket/currentRegion.svelte';

	interface Props {
		handleSearchResults: (results: SearchResults) => void;
		value?: string | null;
		onfocus?: () => void;
		/** The rider emptied the field. */
		onClear?: () => void;
	}

	let { handleSearchResults, value = $bindable(''), onfocus, onClear }: Props = $props();

	// Id of the toast this field raised, so it only ever clears its own.
	let notificationId: number | null = null;
	let inputRef = $state<HTMLInputElement | null>(null);
	// The search in flight, so clearing, a newer search or unmounting can cancel
	// it instead of leaving /api/oba/search to finish a request nobody will read.
	let searchController: AbortController | null = null;
	// The query of the search in flight, or null when none is running.
	let searchingFor = $state<string | null>(null);
	let isSearching = $derived(searchingFor !== null);
	// Submitting the query that is already in flight is ignored; an edited query
	// replaces the search instead, so old results never sit under new text.
	let isRepeatSubmit = $derived(isSearching && (value || '').trim() === searchingFor);

	async function handleSearch(query: string) {
		notifications.dismiss(notificationId);
		notificationId = null;

		searchController?.abort();
		const controller = new AbortController();
		searchController = controller;
		searchingFor = query;
		try {
			const response = await fetch(
				withRegion(`/api/oba/search?query=${encodeURIComponent(query)}`),
				{ signal: controller.signal }
			);
			// A failed search answers with an error body, not results.
			if (!response.ok) {
				throw new Error(`Search request failed with status ${response.status}`);
			}
			const results = await response.json();
			// The body can finish arriving just as the search is cancelled.
			if (controller.signal.aborted) return;

			handleSearchResults(results);
			analytics.reportSearchQuery(query);
		} catch (error) {
			// A cancelled search is not a failed one, so it raises no toast.
			if (controller.signal.aborted) return;
			console.error('Error fetching search results:', error);
			notificationId = notifications.show({
				message: $t('notifications.search_failed'),
				variant: 'error',
				// Retry the query that failed, even if the field has been edited since.
				onRetry: () => handleSearch(query)
			});
		} finally {
			if (searchController === controller) {
				searchController = null;
				searchingFor = null;
			}
		}
	}

	function cancelSearch() {
		searchController?.abort();
		searchController = null;
		searchingFor = null;
	}

	// A search under way when the region changes is for the old one: ask again.
	const region = useCurrentRegion();
	let searchedRegionId = region.id;
	$effect(() => {
		if (region.id === searchedRegionId) return;
		searchedRegionId = region.id;
		untrack(() => {
			if (searchingFor !== null) handleSearch(searchingFor);
		});
	});

	onDestroy(() => {
		searchController?.abort();
		notifications.dismiss(notificationId);
	});

	function onHandleSearch(event: SubmitEvent) {
		event.preventDefault();
		const query = (value || '').trim();
		if (!query || isRepeatSubmit) return;
		handleSearch(query);
	}

	export function focus() {
		inputRef?.focus();
	}

	/** Empties the field, and drops a search under way for what was in it. */
	export function reset() {
		// A search in flight is for the text being cleared, so cancel it.
		cancelSearch();
		notifications.dismiss(notificationId);
		notificationId = null;
		value = '';
	}

	function handleClear() {
		reset();
		onClear?.();
		// Clearing removes the clear button, so move focus back to the field rather
		// than letting it fall to the document.
		inputRef?.focus();
	}

	// Erasing every character is the same as the clear button.
	const handleInput: FormEventHandler<HTMLInputElement> = function handleInput(event) {
		if (event.currentTarget.value === '') {
			handleClear();
		}
	};
</script>

<form class="min-w-0 flex-1" onsubmit={onHandleSearch}>
	<label for="query" class="sr-only">{$t('search.search')}</label>
	<InputGroup.Root
		class="h-11 border-transparent bg-muted has-disabled:bg-muted has-disabled:opacity-100 dark:bg-muted dark:has-disabled:bg-muted"
	>
		<InputGroup.Input
			id="query"
			name="query"
			autocomplete="off"
			class="text-base"
			enterkeyhint="search"
			placeholder={$t('search.placeholder')}
			bind:ref={inputRef}
			bind:value
			{onfocus}
			oninput={handleInput}
		/>
		<InputGroup.Addon class="ps-2.5">
			<!-- While the unchanged query is in flight the button is aria-disabled rather
			     than disabled: a disabled button drops keyboard focus to the document, and
			     onHandleSearch already ignores that repeat submit. -->
			<InputGroup.Button
				aria-busy={isSearching}
				aria-disabled={isRepeatSubmit}
				class="disabled:opacity-100 aria-disabled:cursor-not-allowed"
				disabled={!(value || '').trim()}
				size="icon-sm"
				type="submit"
			>
				{#if isSearching}
					<LoaderCircle class="size-4.5 motion-safe:animate-spin" />
					<span class="sr-only">{$t('loading')}</span>
				{:else}
					<Search class="size-4.5" />
					<span class="sr-only">{$t('search.search')}</span>
				{/if}
			</InputGroup.Button>
		</InputGroup.Addon>
		{#if value}
			<InputGroup.Addon align="inline-end">
				<InputGroup.Button aria-label={$t('search.clear')} onclick={handleClear} size="icon-sm">
					<X />
				</InputGroup.Button>
			</InputGroup.Addon>
		{/if}
	</InputGroup.Root>
</form>
