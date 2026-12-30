<!--
	@component
	Whose data a panel shows, for the agencies whose terms ask to be credited where it
	is shown. The words are theirs, so they aren't translated. Nothing with one
	OneBusAway server, or in a region with nobody to credit.
-->
<script lang="ts">
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import { cn } from '$lib/utils/shadcn.js';

	interface Props {
		/** Also credits the streets that walks are planned on. */
		streets?: boolean;
		class?: string;
	}

	let { streets = false, class: className }: Props = $props();

	const region = useCurrentRegion();
	const credits = $derived(region.credits.filter((credit) => streets || !credit.streets));
</script>

{#if credits.length > 0}
	<ul
		class={cn('px-(--panel-padding) py-3 text-xs text-muted-foreground', className)}
		data-testid="data-credits"
	>
		{#each credits as { id, text, url } (id)}
			<li dir="auto">
				{#if url}
					<a class="underline underline-offset-2" href={url} target="_blank" rel="external noopener"
						>{text}</a
					>
				{:else}
					{text}
				{/if}
			</li>
		{/each}
	</ul>
{/if}
