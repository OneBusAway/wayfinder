<!--
	@component
	Says when a stop's arrivals were last updated, and updates them when pressed.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { t } from 'svelte-i18n';
	import { RefreshCw } from '@lucide/svelte';
	import { Button } from '$components/ui/button';
	import { isolate } from '$lib/bidi';
	import { msToLocalArrivalDepartureTimeString } from '$lib/dateTimeFormat';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import { cn } from '$lib/utils/shadcn.js';

	interface Props {
		stopId: string;
		/** In ms, or null while there's nothing yet. */
		lastUpdated: number | null;
		loading: boolean;
		onRefresh: () => void;
		class?: string;
	}

	let { stopId, lastUpdated, loading, onRefresh, class: className }: Props = $props();

	const region = useCurrentRegion();
	const updated = $derived(
		lastUpdated
			? $t('arrivals.updated', {
					values: {
						time: isolate(msToLocalArrivalDepartureTimeString(lastUpdated, region.timezone))
					}
				})
			: $t('arrivals.updating')
	);

	// Told to a screen reader once per stop. The button says it too, but changes with
	// every refresh.
	let announcement = $state('');
	// Derived so that the same stop coming back as a new object isn't told again.
	const currentStopId = $derived(stopId);
	$effect(() => {
		void currentStopId;
		announcement = '';
	});
	$effect(() => {
		if (lastUpdated && !untrack(() => announcement)) announcement = untrack(() => updated);
	});
</script>

<Button
	aria-busy={loading}
	class={cn('px-3 font-normal text-muted-foreground', className)}
	onclick={onRefresh}
	size="lg"
	title={$t('refresh')}
	variant="ghost"
>
	<RefreshCw class={loading ? 'motion-safe:animate-spin' : ''} />
	{updated}
</Button>
<p class="sr-only" role="status">{announcement}</p>
