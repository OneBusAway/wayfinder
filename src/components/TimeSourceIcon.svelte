<!--
	@component
	Whether a time comes from the vehicle itself or only from the schedule.
-->
<script lang="ts">
	import { Clock, Rss } from '@lucide/svelte';
	import { t } from 'svelte-i18n';

	let { isLive }: { isLive: boolean } = $props();

	const Icon = $derived(isLive ? Rss : Clock);
	const label = $derived($t(isLive ? 'trip_details.live' : 'vehicle.scheduled'));
</script>

<Icon aria-label={label} class="size-3 flex-none" role="img" strokeWidth={2.6} />
