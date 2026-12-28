<!--
	@component
	The sign a stop has on the map, for lists.
-->
<script lang="ts">
	import StopSign from '$components/icons/StopSign.svelte';
	import { stopIcon } from '$lib/MapHelpers/stopSign';

	interface Props {
		stop: { direction?: string | null; routes?: { type?: number }[] | null };
	}

	let { stop }: Props = $props();
</script>

<svg aria-hidden="true" class="size-9 flex-none" viewBox="-19 -19 38 38">
	<StopSign icon={stopIcon(stop)} direction={stop.direction} />
</svg>
