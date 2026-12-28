<!--
	@component
	One way to make the trip, at a glance: when it runs, what it takes, how much of it
	is on foot, and how long it is.
-->
<script lang="ts">
	import { Footprints } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import { isolate } from '$lib/bidi';
	import { msToTimeString } from '$lib/dateTimeFormat';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import type { Itinerary } from '$lib/types';
	import LegBadge from './LegBadge.svelte';

	interface Props {
		itinerary: Itinerary;
		isDark?: boolean;
	}

	let { itinerary, isDark = false }: Props = $props();

	const region = useCurrentRegion();
	const time = (ms: number) => isolate(msToTimeString(ms, region.timezone));
	const rides = $derived(itinerary.legs.filter((leg) => leg.mode !== 'WALK'));
	const walkMinutes = $derived(
		Math.round(
			itinerary.legs
				.filter((leg) => leg.mode === 'WALK')
				.reduce((seconds, leg) => seconds + leg.duration, 0) / 60
		)
	);
</script>

<div class="flex w-full min-w-0 items-center gap-3.5">
	<div class="flex min-w-0 flex-1 flex-col gap-1.5">
		<p class="text-base leading-snug font-semibold text-foreground">
			{$t('trip-planner.time_range', {
				values: { start: time(itinerary.startTime), end: time(itinerary.endTime) }
			})}
		</p>
		<div class="flex flex-wrap items-center gap-x-2 gap-y-1.5">
			<!-- The same route can come twice. -->
			{#each rides as leg, index (index)}
				<LegBadge {leg} {isDark} />
			{/each}
			{#if walkMinutes > 0}
				<span class="flex items-center gap-1 text-sm font-normal text-muted-foreground">
					<Footprints aria-hidden="true" class="size-4" />
					{$t('trip-planner.walk_minutes', { values: { n: walkMinutes } })}
				</span>
			{/if}
		</div>
	</div>
	<span class="flex shrink-0 items-baseline gap-1">
		<span class="text-[28px] leading-8 font-semibold tracking-tight tabular-nums">
			{Math.round(itinerary.duration / 60)}
		</span>
		<span class="text-sm font-normal text-muted-foreground">{$t('time.min')}</span>
	</span>
</div>
