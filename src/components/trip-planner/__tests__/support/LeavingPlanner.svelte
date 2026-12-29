<!-- The trip planner as MapExperience has it: closing it plays a transition first. -->
<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { fade } from 'svelte/transition';
	import TripPlanModal from '../../TripPlanModal.svelte';

	let { isOpen, ...props }: { isOpen: boolean } & ComponentProps<typeof TripPlanModal> = $props();
</script>

{#if isOpen}
	<div transition:fade>
		<TripPlanModal {...props} />
	</div>
{/if}
