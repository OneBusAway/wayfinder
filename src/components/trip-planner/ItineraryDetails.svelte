<!--
	@component
	The legs of a trip, in order.
-->
<script lang="ts">
	import { getRouteName, isStaySeatedTransition } from '$lib/tripPlanUtils';
	import type { Itinerary } from '$lib/types';
	import LegDetails from './LegDetails.svelte';

	interface Props {
		itinerary: Itinerary;
		expandedSteps: Record<number, boolean>;
		toggleSteps: (index: number) => void;
		/** What the rider calls the place they're going to. */
		destination?: string;
		isDark?: boolean;
	}

	let { itinerary, expandedSteps, toggleSteps, destination, isDark = false }: Props = $props();
</script>

<ol class="flex flex-col gap-3.5">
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
</ol>
