<!--
	@component
	What a rider sees after picking a vehicle on the map: its route, where it's
	going, how far off it is and how fresh its position is. With a stop open it
	counts down to that stop; otherwise it gives the vehicle's next one.
-->
<script lang="ts">
	import { Rss, X } from '@lucide/svelte';
	import RouteBadge from '$components/RouteBadge.svelte';
	import { Button } from '$components/ui/button';
	import { formatLastUpdated } from '$lib/dateTimeFormat';
	import { isStaleVehicle } from '$lib/vehicleFreshness';
	import { delayInMinutes, delayTextClass } from '$lib/arrivalTimes';
	import '$lib/i18n';
	import { t } from 'svelte-i18n';

	interface Props {
		nextDestination?: string;
		lastUpdateTime?: number;
		predicted?: boolean;
		routeShortName?: string;
		/** The color of the route's line on the map. */
		color?: string | null;
		routeType?: number;
		/** Seconds behind schedule. */
		scheduleDeviation?: number;
		nextStopName?: string;
		nextStopTimeOffset?: number;
		/** When it reaches the open stop, in ms, if one is open. */
		arrivalTime?: number;
		scheduledArrivalTime?: number;
		onClose?: () => void;
	}

	let {
		nextDestination,
		lastUpdateTime,
		predicted,
		routeShortName,
		color,
		routeType,
		scheduleDeviation,
		nextStopName,
		nextStopTimeOffset,
		arrivalTime,
		scheduledArrivalTime,
		onClose
	}: Props = $props();

	const CLOCK_TICK_MS = 1000;
	const MS_IN_MINUTE = 60_000;

	let now = $state(Date.now());

	$effect(() => {
		const interval = setInterval(() => (now = Date.now()), CLOCK_TICK_MS);
		return () => clearInterval(interval);
	});

	const isStale = $derived(isStaleVehicle({ predicted, lastUpdateTime }, now));
	const isLive = $derived(Boolean(predicted) && !isStale);

	const age = $derived.by(() => {
		void now;
		return formatLastUpdated(lastUpdateTime, {
			min: $t('time.min'),
			mins: $t('time.mins'),
			sec: $t('time.sec'),
			secs: $t('time.secs'),
			ago: $t('time.ago')
		});
	});

	const minutesAway = $derived.by(() => {
		if (arrivalTime) return Math.floor(arrivalTime / MS_IN_MINUTE) - Math.floor(now / MS_IN_MINUTE);
		return nextStopTimeOffset != null && Number.isFinite(nextStopTimeOffset)
			? Math.round(nextStopTimeOffset / 60)
			: null;
	});
	const eta = $derived.by(() => {
		if (minutesAway === null || (!arrivalTime && !isLive)) return null;
		return minutesAway > 0
			? $t('vehicle.minutes_away', { values: { n: minutesAway } })
			: $t('vehicle.arriving_now');
	});

	const status = $derived.by(() => {
		if (!isLive) return null;
		const lateMs =
			arrivalTime && scheduledArrivalTime
				? arrivalTime - scheduledArrivalTime
				: Number.isFinite(scheduleDeviation)
					? scheduleDeviation! * 1000
					: null;
		if (lateMs === null) return null;
		const minutes = delayInMinutes(lateMs);
		const text =
			minutes === 0
				? $t('vehicle.on_time')
				: minutes > 0
					? $t('vehicle.min_late', { values: { n: minutes } })
					: $t('vehicle.min_early', { values: { n: -minutes } });
		return { text, color: delayTextClass(minutes) };
	});
</script>

<section
	class="map-popup-card flex w-76 max-w-full flex-col gap-2 rounded-xl bg-popover ps-4 pe-1.5 pt-3.5 pb-3.5 text-start text-sm text-popover-foreground"
>
	<div class="flex items-start gap-3">
		<RouteBadge shortName={routeShortName} {color} {routeType} />
		<h3 class="min-w-0 flex-1 pt-1.5 text-base leading-snug font-semibold text-balance">
			{nextDestination ?? routeShortName}
		</h3>
		{#if onClose}
			<Button
				aria-label={$t('sheet.close')}
				class="-mt-1.5 size-11 text-muted-foreground"
				onclick={onClose}
				size="icon"
				variant="ghost"
			>
				<X class="size-4.5" />
			</Button>
		{/if}
	</div>

	{#if !arrivalTime && nextStopName}
		<p class="pe-2.5">
			<span class="text-muted-foreground">{$t('vehicle.next_stop_label')}</span>
			<bdi class="font-medium">{nextStopName}</bdi>
		</p>
	{/if}

	<div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pe-2.5">
		<p class="flex flex-wrap gap-x-2">
			{#if eta}<bdi class="font-semibold tabular-nums">{eta}</bdi>{/if}
			{#if status}<bdi class={status.color}>{status.text}</bdi>{/if}
		</p>
		{#if isLive}
			<p class="flex items-center gap-1 text-on-time tabular-nums">
				<Rss aria-hidden="true" class="size-3" />
				<bdi>{age}</bdi>
			</p>
		{:else}
			<p class="text-muted-foreground">
				{isStale ? $t('vehicle.last_seen', { values: { time: age } }) : $t('vehicle.scheduled')}
			</p>
		{/if}
	</div>
</section>
