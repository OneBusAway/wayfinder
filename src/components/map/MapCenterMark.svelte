<!--
	@component
	The mark for the point on the map that the stops nearby are measured from. The same
	one goes on the map and over the list, so that each explains the other.
-->
<script lang="ts">
	import { cn } from '$lib/utils/shadcn';

	interface Props {
		class?: string;
		/** Outlines it, to stand out from whatever streets it's over. */
		isOnMap?: boolean;
	}

	let { class: className, isOnMap = false }: Props = $props();

	const TICKS = 'M12 2v6M12 16v6M2 12h6M16 12h6';
</script>

<svg
	aria-hidden="true"
	class={cn('fill-none stroke-foreground', className)}
	stroke-linecap="round"
	viewBox="0 0 24 24"
>
	{#if isOnMap}
		<path class="stroke-background" d={TICKS} stroke-width="4.5" />
		<circle class="fill-background stroke-none" cx="12" cy="12" r="2.75" />
	{/if}
	<path d={TICKS} stroke-width="2" />
	<circle class="fill-foreground stroke-none" cx="12" cy="12" r="1.5" />
</svg>
