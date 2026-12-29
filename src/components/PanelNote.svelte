<!--
	@component
	Says why a panel has nothing to list, and what to do about it.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		title: string;
		hint?: string;
		children?: Snippet;
	}

	let { title, hint, children }: Props = $props();
</script>

<div class="flex flex-col items-start gap-1 px-(--panel-padding) pt-3.5 pb-4">
	<p class="text-base leading-snug font-semibold text-foreground">{title}</p>
	{#if hint}
		<p class="text-sm text-muted-foreground">{hint}</p>
	{/if}
	{#if children}
		<div class="mt-2">{@render children()}</div>
	{/if}
</div>
