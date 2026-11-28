<script lang="ts">
	import { Button } from '$components/ui/button';
	import * as ButtonGroup from '$components/ui/button-group';
	import * as InputGroup from '$components/ui/input-group';
	import { ArrowRight, Loader2, Search, X } from '@lucide/svelte';
	import type { SearchResults } from '$lib/types';
	import analytics from '$lib/Insights';
	import { t } from 'svelte-i18n';
	import { onDestroy } from 'svelte';
	import { notifications } from '$stores/notificationStore';

	interface Props {
		handleSearchResults: (results: SearchResults) => void;
		// Lets the parent drop results that are already on screen when the user
		// clears the field. The parent only passes `value` down one-way, so it
		// never sees what is being typed.
		onClear?: (() => void) | null;
		value?: string | null;
	}

	let { handleSearchResults, onClear = null, value = $bindable('') }: Props = $props();

	// Id of the toast this field raised, so it only ever clears its own.
	let notificationId: number | null = null;

	// True while a search request is in flight.
	let isSearching = $state(false);
	// Bumped on every search start and on clear, so a response that arrives after
	// the user cleared the field (or started another search) is ignored.
	let searchToken = 0;
	let abortController: AbortController | null = null;

	let hasText = $derived(!!(value || '').trim());

	async function handleSearch() {
		const trimmedValue = (value || '').trim();
		if (!trimmedValue || isSearching) return;

		notifications.dismiss(notificationId);
		notificationId = null;

		const token = ++searchToken;
		abortController = new AbortController();
		isSearching = true;

		try {
			const response = await fetch(`/api/oba/search?query=${encodeURIComponent(trimmedValue)}`, {
				signal: abortController.signal
			});
			// A failed search answers with an error body, not results.
			if (!response.ok) {
				throw new Error(`Search request failed with status ${response.status}`);
			}
			const results = await response.json();
			// The field was cleared while we were waiting; don't resurrect results.
			if (token !== searchToken) return;

			handleSearchResults(results);
			analytics.reportSearchQuery(trimmedValue);
		} catch (error) {
			// Cancelled by clear: not a failure, so no toast.
			if (token !== searchToken) return;
			console.error('Error fetching search results:', error);
			notificationId = notifications.show({
				message: $t('notifications.search_failed'),
				variant: 'error',
				onRetry: handleSearch
			});
		} finally {
			if (token === searchToken) {
				isSearching = false;
				abortController = null;
			}
		}
	}

	function handleClear() {
		// Invalidate and cancel any in-flight search.
		searchToken++;
		abortController?.abort();
		abortController = null;
		isSearching = false;

		notifications.dismiss(notificationId);
		notificationId = null;

		value = '';
		onClear?.();
		document.getElementById('query')?.focus();
	}

	onDestroy(() => {
		// Invalidate first so the aborted fetch's catch doesn't raise a failure
		// toast after teardown.
		searchToken++;
		abortController?.abort();
		notifications.dismiss(notificationId);
	});

	function onHandleSearch(event: SubmitEvent) {
		event.preventDefault();
		handleSearch();
	}
</script>

<form class="pt-1" onsubmit={onHandleSearch}>
	<label for="query" class="sr-only">{$t('search.search')}</label>
	<ButtonGroup.Root class="w-full">
		<InputGroup.Root class="bg-background">
			<InputGroup.Input id="query" name="query" placeholder={$t('search.placeholder')} bind:value />
			<InputGroup.Addon>
				<Search />
			</InputGroup.Addon>
			{#if (value || '').length > 0}
				<InputGroup.Addon align="inline-end">
					<InputGroup.Button
						aria-label={$t('search.clear')}
						onclick={handleClear}
						size="icon-sm"
						type="button"
					>
						<X />
					</InputGroup.Button>
				</InputGroup.Addon>
			{/if}
		</InputGroup.Root>
		<Button
			aria-busy={isSearching}
			disabled={!hasText || isSearching}
			type="submit"
			variant="outline"
		>
			{#if isSearching}
				<Loader2 class="animate-spin" />
			{:else}
				<ArrowRight class="rotate-rtl" />
			{/if}
			<span class="sr-only">{$t('search.search')}</span>
		</Button>
	</ButtonGroup.Root>
</form>
