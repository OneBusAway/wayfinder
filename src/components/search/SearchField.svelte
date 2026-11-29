<script lang="ts">
	import { Button } from '$components/ui/button';
	import * as ButtonGroup from '$components/ui/button-group';
	import * as InputGroup from '$components/ui/input-group';
	import { ArrowRight, LoaderCircle, Search, X } from '@lucide/svelte';
	import type { FormEventHandler } from 'svelte/elements';
	import type { SearchResults } from '$lib/types';
	import analytics from '$lib/Insights';
	import { t } from 'svelte-i18n';
	import { onDestroy } from 'svelte';
	import { notifications } from '$stores/notificationStore';

	interface Props {
		handleSearchResults: (results: SearchResults) => void;
		value?: string | null;
	}

	let { handleSearchResults, value = $bindable('') }: Props = $props();

	// Id of the toast this field raised, so it only ever clears its own.
	let notificationId: number | null = null;
	let isSearching = $state(false);
	let inputRef = $state<HTMLInputElement | null>(null);
	// The search in flight, so clearing, a newer search or unmounting can cancel
	// it instead of leaving /api/oba/search to finish a request nobody will read.
	let searchController: AbortController | null = null;

	async function handleSearch() {
		const trimmedValue = (value || '').trim();
		notifications.dismiss(notificationId);
		notificationId = null;

		searchController?.abort();
		const controller = new AbortController();
		searchController = controller;
		isSearching = true;
		try {
			const response = await fetch(`/api/oba/search?query=${encodeURIComponent(trimmedValue)}`, {
				signal: controller.signal
			});
			// A failed search answers with an error body, not results.
			if (!response.ok) {
				throw new Error(`Search request failed with status ${response.status}`);
			}
			const results = await response.json();
			// The body can finish arriving just as the search is cancelled.
			if (controller.signal.aborted) return;

			handleSearchResults(results);
			analytics.reportSearchQuery(trimmedValue);
		} catch (error) {
			// A cancelled search is not a failed one, so it raises no toast.
			if (controller.signal.aborted) return;
			console.error('Error fetching search results:', error);
			notificationId = notifications.show({
				message: $t('notifications.search_failed'),
				variant: 'error',
				onRetry: handleSearch
			});
		} finally {
			if (searchController === controller) {
				searchController = null;
				isSearching = false;
			}
		}
	}

	function cancelSearch() {
		searchController?.abort();
		searchController = null;
		isSearching = false;
	}

	onDestroy(() => {
		searchController?.abort();
		notifications.dismiss(notificationId);
	});

	function onHandleSearch(event: SubmitEvent) {
		event.preventDefault();
		const trimmedValue = (value || '').trim();
		if (!trimmedValue || isSearching) return;
		handleSearch();
	}

	// Clearing only empties the field: results already on screen stay until the
	// rider uses "Clear results", as on most search pages.
	function handleClear() {
		// A search in flight is for the text being cleared, so cancel it.
		cancelSearch();
		notifications.dismiss(notificationId);
		notificationId = null;
		value = '';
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

<form class="pt-1" onsubmit={onHandleSearch}>
	<label for="query" class="sr-only">{$t('search.search')}</label>
	<ButtonGroup.Root class="w-full">
		<InputGroup.Root class="bg-background">
			<InputGroup.Input
				id="query"
				name="query"
				placeholder={$t('search.placeholder')}
				bind:ref={inputRef}
				bind:value
				oninput={handleInput}
			/>
			<InputGroup.Addon>
				<Search />
			</InputGroup.Addon>
			{#if value}
				<InputGroup.Addon align="inline-end">
					<InputGroup.Button aria-label={$t('search.clear')} onclick={handleClear} size="icon-sm">
						<X />
					</InputGroup.Button>
				</InputGroup.Addon>
			{/if}
		</InputGroup.Root>
		<!-- While searching the button is aria-disabled rather than disabled: a disabled
		     button drops keyboard focus to the document, and onHandleSearch already
		     ignores submits until the search ends. -->
		<Button
			aria-busy={isSearching}
			aria-disabled={isSearching}
			class="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
			disabled={!(value || '').trim()}
			type="submit"
			variant="outline"
		>
			{#if isSearching}
				<LoaderCircle class="size-4 animate-spin" />
				<span class="sr-only">{$t('loading')}</span>
			{:else}
				<ArrowRight class="rotate-rtl" />
				<span class="sr-only">{$t('search.search')}</span>
			{/if}
		</Button>
	</ButtonGroup.Root>
</form>
