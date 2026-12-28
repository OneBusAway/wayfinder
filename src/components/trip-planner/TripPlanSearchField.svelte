<script lang="ts">
	import * as InputGroup from '$components/ui/input-group';
	import * as Popover from '$components/ui/popover';
	import { MapPin, X } from '@lucide/svelte';
	import type { FormEventHandler } from 'svelte/elements';
	import type { PlaceSuggestion } from '$lib/types';
	import { t } from 'svelte-i18n';

	interface Props {
		inputId?: string;
		isLoading?: boolean;
		results?: PlaceSuggestion[];
		value?: string;
		onInput: (value: string) => void;
		onClear: () => void;
		onSelect: (suggestion: PlaceSuggestion) => void;
		onDismiss?: () => void;
	}

	let {
		inputId = 'location-input',
		isLoading = false,
		results = [],
		value = $bindable(''),
		onInput,
		onClear,
		onSelect,
		onDismiss = () => {}
	}: Props = $props();

	let activeIndex = $state(-1);
	let inputGroup: HTMLElement | null = $state(null);
	let listboxId = $derived(`${inputId}-listbox`);
	function resultKey(result: PlaceSuggestion) {
		return result.placeId ?? `${result.name}:${result.displayText}`;
	}
	let uniqueResults = $derived(
		Array.isArray(results)
			? [...new Map(results.map((result) => [resultKey(result), result])).values()]
			: []
	);
	let hasResults = $derived(!isLoading && uniqueResults.length > 0);

	const handleInput: FormEventHandler<HTMLInputElement> = function handleInput(event) {
		activeIndex = -1;
		onInput(event.currentTarget.value);
	};

	function handleClear() {
		onClear();
	}

	function handleSelect(result: PlaceSuggestion) {
		activeIndex = -1;
		onSelect(result);
	}

	function optionId(index: number) {
		return `${listboxId}-option-${index}`;
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			if (!hasResults && !isLoading) return;

			event.preventDefault();
			activeIndex = -1;
			onDismiss();
			return;
		}

		if (!hasResults) return;

		switch (event.key) {
			case 'ArrowDown':
				event.preventDefault();
				activeIndex = activeIndex < uniqueResults.length - 1 ? activeIndex + 1 : 0;
				break;
			case 'ArrowUp':
				event.preventDefault();
				activeIndex = activeIndex > 0 ? activeIndex - 1 : uniqueResults.length - 1;
				break;
			case 'Enter':
				if (activeIndex < 0) return;
				event.preventDefault();
				handleSelect(uniqueResults[activeIndex]);
				break;
		}
	}
</script>

<div>
	<InputGroup.Root bind:ref={inputGroup} class="bg-background">
		<InputGroup.Input
			aria-autocomplete="list"
			aria-expanded={hasResults}
			aria-haspopup="listbox"
			aria-controls={hasResults ? listboxId : undefined}
			aria-activedescendant={hasResults && activeIndex >= 0 ? optionId(activeIndex) : undefined}
			autocomplete="off"
			id={inputId}
			bind:value
			oninput={handleInput}
			onkeydown={handleKeydown}
			role="combobox"
			placeholder="{$t('trip-planner.search_for_a_place')}..."
		/>
		{#if value}
			<InputGroup.Addon align="inline-end">
				<InputGroup.Button aria-label={$t('search.clear')} onclick={handleClear} size="icon-sm">
					<X />
				</InputGroup.Button>
			</InputGroup.Addon>
		{/if}
	</InputGroup.Root>
	<!-- Rendered in a popover so the scrolling pane can't clip it. Focus stays in the
	     input, which also handles the keyboard. -->
	<Popover.Root open={isLoading || hasResults}>
		<Popover.Content
			customAnchor={inputGroup}
			align="start"
			role="presentation"
			tabindex={undefined}
			interactOutsideBehavior="ignore"
			escapeKeydownBehavior="ignore"
			onOpenAutoFocus={(event) => event.preventDefault()}
			onCloseAutoFocus={(event) => event.preventDefault()}
			class="w-(--bits-popover-anchor-width) animate-none! gap-0 overflow-hidden p-0"
		>
			{#if isLoading}
				<p role="status" class="px-4 py-2 text-base text-muted-foreground">
					{$t('trip-planner.loading')}...
				</p>
			{:else if uniqueResults.length > 0}
				<ul
					id={listboxId}
					role="listbox"
					class="max-h-[min(15rem,var(--bits-popover-content-available-height))] overflow-auto text-base"
				>
					{#each uniqueResults as result, index (resultKey(result))}
						<li role="presentation">
							<button
								id={optionId(index)}
								type="button"
								role="option"
								tabindex="-1"
								aria-selected={activeIndex === index}
								aria-posinset={index + 1}
								aria-setsize={uniqueResults.length}
								class="flex w-full cursor-pointer items-center px-4 py-2 text-start hover:bg-accent hover:text-accent-foreground {activeIndex ===
								index
									? 'bg-accent text-accent-foreground'
									: ''}"
								onclick={() => handleSelect(result)}
							>
								<MapPin class="me-2 size-4 shrink-0 text-muted-foreground" />
								{result.displayText}
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</Popover.Content>
	</Popover.Root>
</div>
