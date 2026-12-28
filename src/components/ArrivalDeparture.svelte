<!--
	@component
	One row of a stop's arrivals: the route, where it's going, when it comes and
	how that compares to the schedule.
-->
<script lang="ts">
	import { t } from 'svelte-i18n';
	import type { ArrivalAndDepartureListResponse } from 'onebusaway-sdk/resources/arrival-and-departure';
	import RouteBadge from '$components/RouteBadge.svelte';
	import TimeSourceIcon from '$components/TimeSourceIcon.svelte';
	import { delayTextClass, getArrivalTimes, minutesUntil } from '$lib/arrivalTimes';
	import { isolate } from '$lib/bidi';
	import { msToLocalArrivalDepartureTimeString } from '$lib/dateTimeFormat';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import { endsAtStop } from '$lib/arrivalFiltering';
	import { isLongRouteName } from '$lib/routeUtils';

	type ArrivalData = ArrivalAndDepartureListResponse['data'];

	interface Props {
		arrivalDeparture: ArrivalData['entry']['arrivalsAndDepartures'][number];
		route?: Partial<ArrivalData['references']['routes'][number]> | null;
		/** What the map draws this route in, if it's on the map. */
		lineColor?: string | null;
		/** The last refresh failed, so these times may be out of date. */
		stale?: boolean;
	}

	let { arrivalDeparture, route = null, lineColor = null, stale = false }: Props = $props();

	const CLOCK_TICK_MS = 30_000;

	const region = useCurrentRegion();
	const time = (ms: number) => msToLocalArrivalDepartureTimeString(ms, region.timezone);

	let now = $state(Date.now());
	$effect(() => {
		const interval = setInterval(() => (now = Date.now()), CLOCK_TICK_MS);
		return () => clearInterval(interval);
	});

	const times = $derived(getArrivalTimes(arrivalDeparture, now));
	const isCanceled = $derived(arrivalDeparture.tripStatus?.status === 'CANCELED');
	const isLive = $derived(times.isPredicted && !stale);
	/** Whole minutes from now; negative once it has gone. */
	const minutes = $derived(minutesUntil(times.displayTime, now));
	const isPast = $derived(minutes < 0);
	const statusColor = $derived.by(() => {
		if (!isLive) return 'text-muted-foreground';
		// A trip that runs every so often can't be early or late.
		return arrivalDeparture.frequency ? 'text-foreground' : delayTextClass(times.delay);
	});

	const status = $derived.by(() => {
		if (isCanceled) return $t('status.canceled');
		const { frequency } = arrivalDeparture;
		if (frequency) return headwayText(frequency as unknown as ArrivalFrequency);
		if (times.isPredicted) return punctualityText(times.delay);
		if (isPast && times.scheduled) {
			return $t(times.isArrival ? 'status.arrived_at_time' : 'status.departed_at_time', {
				values: { time: isolate(time(times.scheduled)) }
			});
		}
		return $t(
			!times.scheduled
				? 'status.scheduled'
				: times.isArrival
					? 'status.scheduled_arrival'
					: 'status.scheduled_departure'
		);
	});

	/** Trips that run every so often rather than to a timetable. */
	function headwayText({ headway, startTime, endTime }: ArrivalFrequency) {
		const hasStarted = now >= startTime;
		return $t(hasStarted ? 'status.frequency_until' : 'status.frequency_from', {
			values: {
				headway: Math.floor(headway / 60),
				time: isolate(time(hasStarted ? endTime : startTime))
			}
		});
	}
	/** The SDK says it's a string, which it isn't. */
	interface ArrivalFrequency {
		headway: number;
		startTime: number;
		endTime: number;
	}

	function punctualityText(delay: number) {
		const keys = !isPast
			? ['on_time', 'late_without_arrive_depart', 'early_without_arrive_depart']
			: times.isArrival
				? ['arrived_ontime', 'arrived_delayed', 'arrived_early']
				: ['departed_ontime', 'depart_delayed', 'depart_early'];
		const key = keys[delay === 0 ? 0 : delay > 0 ? 1 : 2];
		return $t(`status.${key}`, { values: { delay: Math.abs(delay) } });
	}

	// A departed scheduled trip has its time in its status.
	const showsTime = $derived(
		times.displayTime > 0 &&
			(isCanceled || times.isPredicted || !isPast || arrivalDeparture.frequency)
	);
</script>

<div class="flex w-full min-w-0 items-center gap-3.5">
	<RouteBadge
		shortName={arrivalDeparture.routeShortName}
		color={route?.color}
		textColor={route?.textColor}
		routeType={route?.type}
		{lineColor}
	/>

	<div class="flex min-w-0 flex-1 flex-col gap-0.5">
		<p class="line-clamp-2 text-base leading-snug font-semibold text-balance text-foreground">
			{arrivalDeparture.tripHeadsign}
		</p>
		{#if isLongRouteName(arrivalDeparture.routeShortName)}
			<p class="truncate text-sm font-normal text-muted-foreground">
				{arrivalDeparture.routeShortName}
			</p>
		{/if}
		<!-- Wraps, because translated statuses can be long. Each part is isolated so
		     right-to-left languages don't mix the time into the status. -->
		<p class="flex flex-wrap gap-x-2 text-sm font-normal text-muted-foreground">
			{#if showsTime}
				{#if isCanceled}
					<s><bdi>{time(times.displayTime)}</bdi></s>
				{:else}
					<bdi class="whitespace-nowrap">{time(times.displayTime)}</bdi>
				{/if}
			{/if}
			{#if !isCanceled}
				<bdi class="inline-block first-letter:uppercase {statusColor}">{status}</bdi>
				{#if endsAtStop(arrivalDeparture)}
					<bdi class="font-semibold text-foreground">{$t('arrivals.ends_here')}</bdi>
				{/if}
			{/if}
		</p>
	</div>

	{#if isCanceled}
		<!-- Takes the countdown's place, so nobody waits for a trip that isn't coming. -->
		<span class="shrink-0 text-sm font-bold text-destructive">{status}</span>
	{:else if !isPast && times.displayTime > 0}
		<span data-testid="countdown" class="flex shrink-0 items-baseline gap-1 {statusColor}">
			{#if minutes === 0}
				<span class="inline-block text-xl leading-8 font-semibold first-letter:uppercase"
					>{$t('time.now')}</span
				>
			{:else}
				<span class="text-[28px] leading-8 font-semibold tracking-tight tabular-nums"
					>{minutes}</span
				>
				<span class="text-sm font-normal text-muted-foreground">{$t('time.min')}</span>
			{/if}
			<!-- A prediction that couldn't be refreshed is neither. -->
			{#if isLive || !times.isPredicted}
				<span class="-ms-0.5 self-start pt-1"><TimeSourceIcon {isLive} /></span>
			{/if}
		</span>
	{/if}
</div>
