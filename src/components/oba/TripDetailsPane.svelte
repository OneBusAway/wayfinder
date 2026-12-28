<!--
	@component
	What opens under an arrival: where its vehicle is now, the stops it still has to
	make, and when it gets to the rider's stop.
-->
<script lang="ts">
	import { t } from 'svelte-i18n';
	import { slide } from 'svelte/transition';
	import { ChevronDown, Rss } from '@lucide/svelte';
	import type { TripDetailRetrieveResponse } from 'onebusaway-sdk/resources/trip-details';
	import VehicleGlyph from '$components/icons/VehicleGlyph.svelte';
	import { Button } from '$components/ui/button';
	import { Skeleton } from '$components/ui/skeleton';
	import type { ArrivalTimes } from '$lib/arrivalTimes';
	import { isolate } from '$lib/bidi';
	import { msToLocalArrivalDepartureTimeString } from '$lib/dateTimeFormat';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import { resolveLiveState, vehicleProgress } from '$lib/tripDetailsUtils';
	import { isStaleVehicle } from '$lib/vehicleFreshness';
	import { vehicleName } from '$lib/vehicleName';

	interface Props {
		stop: { id: string };
		tripId: string;
		serviceDate?: number | null;
		vehicleId?: string | null;
		/** The arrival's place in the trip, for trips that visit the stop twice. */
		stopSequence?: number | null;
		/** The arrival row's own times, so both always say the same. None if canceled. */
		riderTimes?: ArrivalTimes | null;
		/** The arrivals couldn't be refreshed, so nothing here can be called live. */
		stale?: boolean;
		routeType?: number;
		/** The color of the route's line on the map. */
		color?: string;
	}

	let {
		stop,
		tripId,
		serviceDate = null,
		vehicleId = null,
		stopSequence = null,
		riderTimes = null,
		stale = false,
		routeType,
		color = '#374151'
	}: Props = $props();

	const POLL_MS = 30_000;
	const MS_IN_MINUTE = 60_000;

	type TripDetails = TripDetailRetrieveResponse['data'];

	const region = useCurrentRegion();
	let details = $state.raw<TripDetails | null>(null);
	let failed = $state(false);
	let attempt = $state(0);
	let showsStops = $state(false);
	let now = $state(Date.now());

	// A vehicle can be assigned while the row is open. Only the next request needs it.
	let currentVehicleId: string | null = null;
	$effect.pre(() => {
		currentVehicleId = vehicleId;
	});

	$effect(() => {
		const url = `/api/oba/trip-details/${tripId}`;
		const day = serviceDate;
		const controller = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		void attempt;

		async function load() {
			try {
				const query = new URLSearchParams({
					includeTrip: 'true',
					includeSchedule: 'true',
					includeStatus: 'true',
					...(day != null ? { serviceDate: String(day) } : {}),
					...(currentVehicleId ? { vehicleId: currentVehicleId } : {})
				});
				const response = await fetch(`${url}?${query}`, { signal: controller.signal });
				if (!response.ok) throw new Error(`trip-details responded with ${response.status}`);

				const { data } = (await response.json()) as TripDetailRetrieveResponse;
				if (controller.signal.aborted) return;
				if (data?.entry?.tripId !== tripId || (day != null && data.entry.serviceDate !== day)) {
					throw new Error(`trip-details answered about another trip than ${tripId}`);
				}
				details = data;
				failed = false;
			} catch (error) {
				if (controller.signal.aborted) return;
				console.error('Error fetching trip details:', error);
				failed = true;
			}
			// After a failure too: what's still shown is that much older.
			now = Date.now();
			timer = setTimeout(load, POLL_MS);
		}

		void load();
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});

	// Nothing about one trip may linger under another.
	$effect.pre(() => {
		void [tripId, serviceDate];
		details = null;
		failed = false;
		showsStops = false;
	});

	const entry = $derived(details?.entry);
	const liveState = $derived(resolveLiveState(entry, tripId, vehicleId));
	const progress = $derived(
		vehicleProgress(entry?.status, entry?.schedule?.stopTimes, stop.id, stopSequence)
	);
	// The clock only has to move with the polls.
	const isQuiet = $derived(isStaleVehicle(entry?.status ?? {}, now));

	/**
	 * The stops before the rider's: from the vehicle's next one or, when it isn't on
	 * this trip yet, from the trip's first. Empty if the vehicle's place is unknown.
	 */
	const stopsBefore = $derived.by(() => {
		const { riderIndex, stopsAway } = progress;
		if (riderIndex < 0) return [];
		const from = liveState === 'live' ? riderIndex - (stopsAway ?? 0) : 0;
		return entry?.schedule?.stopTimes?.slice(from, riderIndex) ?? [];
	});
	/** A trip that runs every so often has no timetable: its stop times are a template's. */
	const hasTimetable = $derived(!entry?.frequency);
	/** A quiet vehicle may have passed some of them, so they aren't all "away". */
	const stopsText = $derived(
		$t(
			liveState === 'live' && !isQuiet ? 'trip_details.stops_away' : 'trip_details.collapsed_stops',
			{ values: { count: stopsBefore.length } }
		)
	);

	const stopName = (id: string) =>
		details?.references?.stops?.find((candidate) => candidate.id === id)?.name;
	const time = (ms: number) => isolate(msToLocalArrivalDepartureTimeString(ms, region.timezone));

	const place = $derived.by(() => {
		const near = progress.nearStopId && stopName(progress.nearStopId);
		if (near) return $t('trip_details.near', { values: { stop: isolate(near) } });
		const next = progress.nextStopId && stopName(progress.nextStopId);
		if (next) return $t('trip_details.next_stop', { values: { stop: isolate(next) } });
		return $t('trip_details.on_its_way');
	});
	const lastSeen = $derived(
		$t('vehicle.last_seen', {
			values: {
				time: $t('trip_details.minutes_ago', {
					values: {
						n: Math.floor((now - (entry?.status?.lastUpdateTime ?? 0)) / MS_IN_MINUTE)
					}
				})
			}
		})
	);
</script>

<div class="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-3.5 text-sm">
	<div class="relative flex justify-center" aria-hidden="true">
		{#if riderTimes}
			<span class="absolute top-3.5 bottom-0 w-[3px]" style:background-color={color}></span>
		{/if}
		<span
			class="relative flex size-7 items-center justify-center rounded-full"
			style:background-color={color}
		>
			<VehicleGlyph {routeType} {color} class="size-[15px]" />
		</span>
	</div>
	<div class="flex min-h-14 flex-col items-start gap-0.5 pt-1 pb-4" aria-live="off">
		{#if !details && failed}
			<p>{$t('trip_details.load_failed')}</p>
			<Button class="-ms-3 h-11 text-link" onclick={() => (attempt += 1)} size="sm" variant="ghost">
				{$t('search.retry')}
			</Button>
		{:else if !details}
			<div role="status" aria-label={$t('trip_details.loading')} class="space-y-2 py-1">
				<Skeleton class="h-3.5 w-24" />
				<Skeleton class="h-3 w-44" />
			</div>
		{:else if liveState === 'scheduled'}
			<p class="font-semibold">{$t('trip_details.no_live_location')}</p>
			{#if riderTimes && !riderTimes.isPredicted}
				<p class="text-muted-foreground">{$t('trip_details.from_schedule')}</p>
			{/if}
		{:else}
			<p class="flex items-center gap-2 font-semibold">
				<bdi>{vehicleName(routeType, entry?.status?.vehicleId, $t)}</bdi>
				{#if liveState === 'live' && !isQuiet && !stale}
					<span class="flex items-center gap-1 font-medium text-on-time">
						<Rss class="size-3" aria-hidden="true" />
						{$t('trip_details.live')}
					</span>
				{/if}
			</p>
			{#if liveState === 'previous-trip'}
				<p class="text-muted-foreground">{$t('trip_details.previous_trip')}</p>
			{:else}
				<p class="text-muted-foreground">{place}</p>
				{#if isQuiet}
					<p class="text-muted-foreground">{lastSeen}</p>
				{/if}
			{/if}
		{/if}

		{#if stopsBefore.length > 0}
			<div class="flex w-full items-center justify-between gap-3">
				<Button
					aria-expanded={showsStops}
					class="-ms-2.5 h-9 px-2.5 text-link pointer-coarse:h-11"
					onclick={() => (showsStops = !showsStops)}
					variant="ghost"
				>
					{stopsText}
					<ChevronDown class="size-4 transition-transform {showsStops ? 'rotate-180' : ''}" />
				</Button>
				{#if showsStops && hasTimetable}
					<!-- The times below don't follow the vehicle's delay, unlike the rider's. -->
					<span class="inline-block text-muted-foreground first-letter:uppercase">
						{$t('status.scheduled')}
					</span>
				{/if}
			</div>
			{#if showsStops}
				<!-- Reaches back over the line, to put a bead on it for each stop. -->
				<ol
					class="-ms-17.5 flex flex-col gap-2 self-stretch ps-17.5 pt-1"
					transition:slide={{ duration: 200 }}
				>
					{#each stopsBefore as stopTime, i (progress.riderIndex - stopsBefore.length + i)}
						<li class="relative flex items-baseline justify-between gap-3">
							{#if riderTimes}
								<span
									aria-hidden="true"
									class="absolute -start-[2.9375rem] top-[5px] size-2.5 rounded-full border-2 bg-white"
									style:border-color={color}
								></span>
							{/if}
							<bdi>{stopName(stopTime.stopId ?? '') ?? stopTime.stopId}</bdi>
							{#if entry && hasTimetable && stopTime.arrivalTime != null}
								<!-- Counted from the start of the service day, which also holds when the
								     clocks change. -->
								<bdi class="shrink-0 text-muted-foreground tabular-nums">
									{msToLocalArrivalDepartureTimeString(
										(entry.serviceDate ?? 0) + stopTime.arrivalTime * 1000,
										region.timezone
									)}
								</bdi>
							{/if}
						</li>
					{/each}
				</ol>
			{/if}
		{/if}
	</div>

	{#if riderTimes}
		<div class="relative flex justify-center" aria-hidden="true">
			<span class="absolute top-0 h-2.5 w-[3px]" style:background-color={color}></span>
			<span
				class="relative mt-[3px] size-3.5 rounded-full border-3 bg-white"
				style:border-color={color}
			></span>
		</div>
		<div class="flex flex-col gap-0.5">
			<p class="font-semibold">
				{$t(riderTimes.isArrival ? 'trip_details.arrives_here' : 'trip_details.departs_here', {
					values: { time: time(riderTimes.displayTime) }
				})}
			</p>
			{#if riderTimes.differsFromSchedule}
				<p class="text-muted-foreground">
					{$t('trip_details.scheduled_time', { values: { time: time(riderTimes.scheduled) } })}
				</p>
			{/if}
		</div>
	{/if}
</div>
