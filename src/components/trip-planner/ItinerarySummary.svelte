<!--
	@component
	One way to make the trip, at a glance: when it runs, what it takes, how much of it
	is on foot, and how long it is. A time on another day than the one searched for says
	which day.
-->
<script lang="ts">
	import { Footprints } from '@lucide/svelte';
	import { locale, t } from 'svelte-i18n';
	import { isolate } from '$lib/bidi';
	import { msToPlainDateTime, msToTimeString } from '$lib/dateTimeFormat';
	import { formatTravelDate } from '$lib/onDemand/copy';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import type { Itinerary } from '$lib/types';
	import LegBadge from './LegBadge.svelte';

	interface Props {
		itinerary: Itinerary;
		/** The day the rider searched for, as YYYY-MM-DD. */
		searchDate?: string;
		isDark?: boolean;
	}

	let { itinerary, searchDate, isDark = false }: Props = $props();

	const region = useCurrentRegion();
	const dayOf = (ms: number) =>
		Number.isFinite(ms) ? msToPlainDateTime(ms, region.timezone).toPlainDate() : null;

	/** The time, after its day unless that's one of the days the rider already knows. */
	function time(ms: number, ...knownDays: (string | undefined)[]) {
		const text = isolate(msToTimeString(ms, region.timezone));
		const day = dayOf(ms);
		if (!day || knownDays.includes(day.toString())) return text;
		return `${isolate(formatTravelDate(day, $locale ?? 'en'))}, ${text}`;
	}

	const start = $derived(time(itinerary.startTime, searchDate));
	const end = $derived(time(itinerary.endTime, searchDate, dayOf(itinerary.startTime)?.toString()));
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
			{$t('trip-planner.time_range', { values: { start, end } })}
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
