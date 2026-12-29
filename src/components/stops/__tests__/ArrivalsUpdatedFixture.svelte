<script lang="ts">
	import ArrivalsUpdated from '../ArrivalsUpdated.svelte';

	let { stop, lastUpdated }: { stop: { id: string }; lastUpdated: number } = $props();
</script>

<ArrivalsUpdated stopId={stop.id} {lastUpdated} loading={false} onRefresh={() => {}} />
