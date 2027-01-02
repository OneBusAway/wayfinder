<!--
	@component
	A full-width row that opens something: an icon or badge, a name, and a line about
	it. A second control goes in `action`, beside the row's button and not inside it.
-->
<script lang="ts">
	import { LoaderCircle } from '@lucide/svelte';
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		subtitle?: string | null;
		onclick: () => void;
		/** What stands for the item, in a column as wide as a route's badge. */
		leading?: Snippet;
		/** Lets the leading column shrink to its icon, for lists without badges. */
		compact?: boolean;
		trailing?: Snippet;
		action?: Snippet;
		disabled?: boolean;
		/** What it opens is loading. */
		isLoading?: boolean;
		/** The panel it opens, for the focus to come back to it from there. */
		opens?: string;
		/** Called as the pointer or the focus comes to the row, and as it leaves. */
		onpoint?: (isPointed: boolean) => void;
	}

	let {
		title,
		subtitle,
		onclick,
		leading,
		compact = false,
		trailing,
		action,
		disabled = false,
		isLoading = false,
		opens,
		onpoint
	}: Props = $props();

	/**
	 * A tap would leave the row pointed at after the finger lifts, and coming back
	 * from what the row opened puts the focus on it again: neither is pointing.
	 */
	const pointing = $derived(
		onpoint && {
			onpointerenter: (event: PointerEvent) => event.pointerType !== 'touch' && onpoint(true),
			onpointerleave: () => onpoint(false),
			onfocus: (event: FocusEvent) =>
				(event.currentTarget as Element).matches(':focus-visible') && onpoint(true),
			onblur: () => onpoint(false)
		}
	);
</script>

<div class="flex items-center border-t border-border {action ? 'pe-1.5 md:pe-2.5' : ''}">
	<button
		type="button"
		{disabled}
		{onclick}
		{...pointing}
		aria-busy={isLoading || undefined}
		data-opens={opens}
		class="flex min-w-0 flex-1 items-center gap-3.5 px-(--panel-padding) py-2 text-start transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-50 aria-busy:bg-accent {compact
			? 'min-h-13'
			: 'min-h-14'}"
	>
		{#if leading}
			<span class="flex flex-none justify-center text-muted-foreground {compact ? '' : 'w-14'}">
				{@render leading()}
			</span>
		{/if}
		<span class="flex min-w-0 flex-1 flex-col gap-0.5">
			<!-- The space after it keeps the two apart in the button's name. -->
			<span class="text-base leading-snug font-medium text-foreground">{title}&#32;</span>
			{#if subtitle}
				<span class="line-clamp-2 text-sm text-muted-foreground">{subtitle}</span>
			{/if}
		</span>
		{@render trailing?.()}
		{#if isLoading}
			<LoaderCircle
				aria-hidden="true"
				class="size-5 flex-none animate-spin text-muted-foreground motion-reduce:animate-none"
			/>
		{/if}
	</button>
	{@render action?.()}
</div>
