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
		onClear?: () => void;
	}

	let { handleSearchResults, value = $bindable(''), onClear = () => {} }: Props = $props();

	// Id of the toast this field raised, so it only ever clears its own.
	let notificationId: number | null = null;
	let isSearching = $state(false);
	let inputRef = $state<HTMLInputElement | null>(null);
	// Bumped by each search, by clearing and by unmounting, so a response for a
	// search the rider has abandoned is dropped instead of refilling the results.
	let searchRequestId = 0;

	async function handleSearch() {
		const trimmedValue = (value || '').trim();
		notifications.dismiss(notificationId);
		notificationId = null;

		const requestId = ++searchRequestId;
		isSearching = true;
		try {
			const response = await fetch(`/api/oba/search?query=${encodeURIComponent(trimmedValue)}`);
			if (requestId !== searchRequestId) return;
			// A failed search answers with an error body, not results.
			if (!response.ok) {
				throw new Error(`Search request failed with status ${response.status}`);
			}
			const results = await response.json();
			if (requestId !== searchRequestId) return;

			handleSearchResults(results);
			analytics.reportSearchQuery(trimmedValue);
		} catch (error) {
			if (requestId !== searchRequestId) return;
			console.error('Error fetching search results:', error);
			notificationId = notifications.show({
				message: $t('notifications.search_failed'),
				variant: 'error',
				onRetry: handleSearch
			});
		} finally {
			if (requestId === searchRequestId) {
				isSearching = false;
			}
		}
	}

	onDestroy(() => {
		searchRequestId++;
		notifications.dismiss(notificationId);
	});

	function onHandleSearch(event: SubmitEvent) {
		event.preventDefault();
		const trimmedValue = (value || '').trim();
		if (!trimmedValue || isSearching) return;
		handleSearch();
	}

	function handleClear() {
		// A search in flight is for the text being cleared, so drop its result.
		searchRequestId++;
		isSearching = false;
		notifications.dismiss(notificationId);
		notificationId = null;
		value = '';
		onClear();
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
		<Button disabled={!(value || '').trim() || isSearching} type="submit" variant="outline">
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
