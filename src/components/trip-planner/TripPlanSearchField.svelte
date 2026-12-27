<!--
	@component
	One end of a trip: its label, what the rider types, and the places that match. The
	matches hang under the nearest positioned ancestor, which is the box that holds
	both ends.
-->
<script lang="ts">
	import { X } from '@lucide/svelte';
	import type { FormEventHandler } from 'svelte/elements';
	import { t } from 'svelte-i18n';
	import { Button } from '$components/ui/button';
	import { Input } from '$components/ui/input';
	import type { PlaceSuggestion } from '$lib/types';

	interface Props {
		label: string;
		inputId?: string;
		/** Which end of the trip it is, which decides its dot. */
		isDestination?: boolean;
		isLoading?: boolean;
		/** The matches are still those of what was typed before. */
		isPending?: boolean;
		results?: PlaceSuggestion[] | null;
		value?: string;
		onFocus?: () => void;
		onInput: (value: string) => void;
		onClear: () => void;
		onSelect: (suggestion: PlaceSuggestion) => void;
		onDismiss?: () => void;
	}

	let {
		label,
		inputId = 'location-input',
		isDestination = false,
		isLoading = false,
		isPending = false,
		results = [],
		value = $bindable(''),
		onFocus,
		onInput,
		onClear,
		onSelect,
		onDismiss
	}: Props = $props();

	let inputRef = $state<HTMLInputElement | null>(null);
	let activeIndex = $state(-1);
	const listboxId = $derived(`${inputId}-listbox`);
	const resultKey = (result: PlaceSuggestion) =>
		result.placeId ?? `${result.name}:${result.displayText}`;
	const uniqueResults = $derived([
		...new Map((results ?? []).map((result) => [resultKey(result), result])).values()
	]);
	const hasResults = $derived(!isLoading && uniqueResults.length > 0);
	const optionId = (index: number) => `${listboxId}-option-${index}`;

	/** "Capitol Hill, Seattle, WA" as its name and the rest. */
	function linesOf({ name, displayText }: PlaceSuggestion): string[] {
		return (displayText ?? name).split(/, (.*)/, 2);
	}

	const handleInput: FormEventHandler<HTMLInputElement> = (event) => {
		activeIndex = -1;
		onInput(event.currentTarget.value);
	};

	function handleClear() {
		onClear();
		// The clear button goes away, and focus would go with it.
		inputRef?.focus();
	}

	function handleSelect(result: PlaceSuggestion) {
		activeIndex = -1;
		onSelect(result);
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			// Nothing shows yet while a lookup is pending, but it is still what Escape ends.
			if (!hasResults && !isLoading && !isPending) return;

			event.preventDefault();
			activeIndex = -1;
			onDismiss?.();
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
				event.preventDefault();
				if (activeIndex >= 0) {
					handleSelect(uniqueResults[activeIndex]);
				} else if (!isPending) {
					handleSelect(uniqueResults[0]);
				}
				break;
		}
	}
</script>

<div
	class="col-span-full grid grid-cols-subgrid items-center rounded-xl ps-3.5 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring has-[input:focus-visible]:ring-inset"
>
	<label for={inputId} class="flex items-center gap-3 text-sm text-muted-foreground">
		<span
			class="size-2.5 flex-none rounded-full {isDestination
				? 'bg-link'
				: 'border-2 border-muted-foreground'}"
		></span>
		{label}
	</label>
	<Input
		aria-autocomplete="list"
		aria-expanded={hasResults}
		aria-haspopup="listbox"
		aria-controls={hasResults ? listboxId : undefined}
		aria-activedescendant={hasResults && activeIndex >= 0 ? optionId(activeIndex) : undefined}
		autocomplete="off"
		bind:ref={inputRef}
		bind:value
		class="h-12 rounded-none border-0 px-0 text-ellipsis focus-visible:ring-0 md:text-base dark:bg-transparent"
		id={inputId}
		onfocus={onFocus}
		oninput={handleInput}
		onkeydown={handleKeydown}
		placeholder={$t('trip-planner.search_for_a_place')}
		role="combobox"
	/>
	<!-- Keeps its place when there's nothing to clear, so the text doesn't shift. -->
	<div class="size-11">
		{#if value}
			<Button
				aria-label={$t('search.clear')}
				class="text-muted-foreground"
				onclick={handleClear}
				size="icon-lg"
				variant="ghost"
			>
				<X class="size-4" />
			</Button>
		{/if}
	</div>
</div>

{#if isLoading || uniqueResults.length > 0}
	<div class="absolute -inset-x-(--panel-padding) top-full z-10 mt-4 border-t border-border">
		{#if isLoading}
			<p role="status" class="px-(--panel-padding) py-4 text-sm text-muted-foreground">
				{$t('trip-planner.loading')}...
			</p>
		{:else}
			<ul id={listboxId} role="listbox" aria-label={label}>
				{#each uniqueResults as result, index (resultKey(result))}
					{@const [name, details] = linesOf(result)}
					<li role="presentation" class="border-b border-border">
						<button
							id={optionId(index)}
							type="button"
							role="option"
							tabindex="-1"
							aria-selected={activeIndex === index}
							aria-posinset={index + 1}
							aria-setsize={uniqueResults.length}
							class="flex min-h-13 w-full flex-col justify-center gap-0.5 px-(--panel-padding) py-2 text-start hover:bg-accent aria-selected:bg-accent"
							onclick={() => handleSelect(result)}
						>
							<span class="text-base leading-snug font-medium">{name}&#32;</span>
							{#if details}
								<span class="text-sm text-muted-foreground">{details}</span>
							{/if}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
{/if}
