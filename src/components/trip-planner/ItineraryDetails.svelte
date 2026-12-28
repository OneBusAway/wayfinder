<!--
	@component
	The legs of a trip, in order, and where they end.
-->
<script lang="ts">
	import { getRouteName, isStaySeatedTransition } from '$lib/tripPlanUtils';
	import { msToTimeString } from '$lib/dateTimeFormat';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import type { Itinerary } from '$lib/types';
	import LegDetails from './LegDetails.svelte';
	import TripEndDot from './TripEndDot.svelte';

	interface Props {
		itinerary: Itinerary;
		expandedSteps: Record<number, boolean>;
		toggleSteps: (index: number) => void;
		/** What the rider calls the place they're going to. */
		destination?: string;
		isDark?: boolean;
	}

	let { itinerary, expandedSteps, toggleSteps, destination, isDark = false }: Props = $props();

	const region = useCurrentRegion();
	const end = $derived(destination || itinerary.legs.at(-1)?.to?.name);
</script>

<ol class="flex flex-col">
	{#each itinerary.legs as leg, index (index)}
		<li>
			<LegDetails
				{leg}
				{index}
				{expandedSteps}
				{toggleSteps}
				{isDark}
				destination={index === itinerary.legs.length - 1 ? destination : undefined}
				isInterline={isStaySeatedTransition(itinerary.legs, index)}
				nextLegRouteName={getRouteName(itinerary.legs[index + 1])}
			/>
		</li>
	{/each}
	{#if end}
		<li class="flex items-center gap-3 text-[15px] leading-snug">
			<span class="w-17 flex-none text-sm text-muted-foreground tabular-nums">
				{msToTimeString(itinerary.endTime, region.timezone)}
			</span>
			<span aria-hidden="true" class="flex w-8 flex-none justify-center">
				<TripEndDot />
			</span>
			<span class="min-w-0 flex-1 font-medium">{end}</span>
		</li>
	{/if}
</ol>
