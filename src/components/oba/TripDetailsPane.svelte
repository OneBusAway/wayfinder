<!-- eslint-disable svelte/block-lang -->
<script>
	import { _ } from 'svelte-i18n';
	import { untrack } from 'svelte';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import { Check, Clock, MapPin, RadioTower, Rss } from '@lucide/svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faBus } from '@fortawesome/free-solid-svg-icons';
	import {
		formatScheduleTimeFromSeconds,
		msToLocalArrivalDepartureTimeString
	} from '$lib/dateTimeFormat';
	import { isolate } from '$lib/bidi';
	import { routeLabel } from '$lib/stopNumber';
	import {
		resolveLiveState,
		resolveVehicleStopIndex,
		resolveRiderStopIndex,
		buildStopSegments
	} from '$lib/tripDetailsUtils';

	/**
	 * @typedef {Object} Props
	 * @property {import('$lib/types').Stop} stop
	 * @property {string} tripId
	 * @property {number | null} [serviceDate]
	 * @property {string | null} [vehicleId]
	 * @property {number | null} [stopSequence] the arrival's zero-based position in
	 *   the trip's stop list; picks the right visit when a trip visits the stop twice
	 * @property {import('$lib/arrivalTimes').ArrivalTimes | null} [riderTimes] the
	 *   arrival row's own times, so the rider's stop shows the same time as the row
	 * @property {boolean} [stale] the last arrivals refresh failed, so riderTimes may
	 *   be out of date
	 */

	/** @type {Props} */
	let {
		stop,
		tripId,
		serviceDate = null,
		vehicleId = null,
		stopSequence = null,
		riderTimes = null,
		stale = false
	} = $props();

	// Stop times are shown in the region's wall-clock time, matching the arrival cards.
	const region = useCurrentRegion();
	const regionTz = $derived(region.timezone);

	let tripDetails = $state(null);
	let routeInfo = $state(null);
	let stopInfo = $state({});
	let error = $state(null);
	let latestRequestId = 0;
	let liveState = $derived(resolveLiveState(tripDetails, tripId, vehicleId));
	let busPosition = $derived(
		liveState.isLive
			? resolveVehicleStopIndex(tripDetails?.status, tripDetails?.schedule?.stopTimes)
			: -1
	);

	// Rows to render for the segment from the vehicle's current position through
	// the rider's selected stop: stops already passed and stops beyond the rider's
	// stop are hidden, and a long run of stops in the middle is collapsed into a
	// single "N stops" marker (mirroring the iOS trip view).
	let stopSegments = $derived(
		buildStopSegments(tripDetails?.schedule?.stopTimes, busPosition, stop.id, 3, stopSequence)
	);

	// The rider's own visit of the stop. A loop trip can pass the same stop twice,
	// so only this index is marked as the rider's stop.
	let riderIndex = $derived(
		resolveRiderStopIndex(tripDetails?.schedule?.stopTimes, stop.id, stopSequence, busPosition)
	);

	$effect(() => {
		const selectedTripId = tripId;
		const selectedServiceDate = serviceDate;
		const controller = new AbortController();
		let timer;
		let disposed = false;

		tripDetails = null;
		routeInfo = null;
		stopInfo = {};
		error = null;

		async function loadTripDetails() {
			const requestId = ++latestRequestId;
			const selectedVehicleId = untrack(() => vehicleId);
			try {
				const query = new URLSearchParams({
					includeTrip: 'true',
					includeSchedule: 'true',
					includeStatus: 'true',
					...(selectedServiceDate != null ? { serviceDate: String(selectedServiceDate) } : {}),
					...(selectedVehicleId ? { vehicleId: selectedVehicleId } : {})
				}).toString();

				const response = await fetch(`/api/oba/trip-details/${selectedTripId}?${query}`, {
					signal: controller.signal
				});

				if (!response.ok) {
					throw new Error('Unable to fetch trip details');
				}

				const jsonBody = await response.json();
				const data = jsonBody?.data;
				const entry = data?.entry;
				const status = entry?.status;

				const tripIdMismatch = entry?.tripId !== selectedTripId;
				const serviceDateMismatch =
					selectedServiceDate != null && entry?.serviceDate !== selectedServiceDate;
				if (tripIdMismatch || serviceDateMismatch) {
					if (import.meta.env.DEV) {
						console.warn('Trip details response did not match the selected trip', {
							selected: {
								tripId: selectedTripId,
								serviceDate: selectedServiceDate
							},
							response: {
								tripId: entry?.tripId ?? null,
								serviceDate: entry?.serviceDate ?? null
							}
						});
					}
					throw new Error('Trip details response did not match the selected trip');
				}

				if (
					selectedVehicleId != null &&
					status?.vehicleId !== selectedVehicleId &&
					import.meta.env.DEV
				) {
					console.warn('Trip details vehicle did not match the selected arrival', {
						selectedVehicleId,
						responseVehicleId: status?.vehicleId ?? null,
						tripId: selectedTripId
					});
				}

				if (requestId !== latestRequestId || controller.signal.aborted) return;

				error = null;
				tripDetails = entry;
				routeInfo = data?.references?.routes?.find((route) => route.id === entry.routeId) ?? null;
				stopInfo = (data?.references?.stops ?? []).reduce((acc, item) => {
					acc[item.id] = item;
					return acc;
				}, {});
			} catch (err) {
				if (
					requestId === latestRequestId &&
					!controller.signal.aborted &&
					!(err instanceof Error && err.name === 'AbortError')
				) {
					console.error('Error fetching trip details:', err);
					error =
						err instanceof Error &&
						(err.message === 'Unable to fetch trip details' ||
							err.message === 'Trip details response did not match the selected trip')
							? err.message
							: 'Error fetching trip details';
				}
			} finally {
				if (!disposed && !controller.signal.aborted && requestId === latestRequestId) {
					timer = setTimeout(loadTripDetails, 30000);
				}
			}
		}

		void loadTripDetails();

		return () => {
			disposed = true;
			clearTimeout(timer);
			controller.abort();
			latestRequestId++;
		};
	});
</script>

<div class="trip-details-pane">
	{#if error}
		<p>{error}</p>
	{:else if tripDetails}
		{#if liveState.isLive}
			<h2 class="flex items-center gap-2 text-sm font-semibold">
				<RadioTower class="h-4 w-4 text-brand" />
				{$_('trip_details.live_vehicle', {
					values: { vehicleId: isolate(tripDetails.status.vehicleId) }
				})}
			</h2>
		{:else if liveState.state === 'previous-trip'}
			<h2 class="text-sm font-semibold">{$_('trip_details.previous_trip')}</h2>
		{:else if routeInfo}
			<h2 class="text-sm font-semibold">
				{$_('trip_details.route')}
				{routeLabel(routeInfo)}
			</h2>
		{/if}
		{#if tripDetails.schedule?.stopTimes.length > 0}
			<!-- The times below are the schedule. Only the rider's stop has a live time. -->
			<p
				class="flex items-center justify-end gap-1 text-xs font-medium text-gray-500 dark:text-gray-400"
			>
				<Clock class="h-3 w-3" aria-hidden="true" />
				<span class="block first-letter:uppercase">{$_('status.scheduled')}</span>
			</p>
			<div>
				{#each stopSegments as segment, i (segment.type === 'stop' ? `stop-${segment.index}` : 'collapsed')}
					{@const isFirst = i === 0}
					{@const isLast = i === stopSegments.length - 1}
					{#if segment.type === 'collapsed'}
						<div class="flex items-stretch">
							<div class="relative flex w-8 shrink-0 justify-center">
								<!-- Zig-zag connector standing in for the collapsed stops. It IS this
								     row's rail segment, so it joins the straight rail above and below
								     without needing an opaque mask. -->
								<svg
									class="text-neutral-400"
									width="16"
									height="56"
									viewBox="0 0 16 56"
									fill="none"
									aria-hidden="true"
								>
									<path
										d="M8 0 L8 8 L12 16 L4 24 L12 32 L4 40 L8 48 L8 56"
										stroke="currentColor"
										stroke-width="1.5"
										stroke-linejoin="round"
									/>
								</svg>
							</div>
							<div class="ml-4 flex items-center text-sm text-gray-500 dark:text-gray-400">
								{$_('trip_details.collapsed_stops', { values: { count: segment.count } })}
							</div>
						</div>
					{:else}
						{@const index = segment.index}
						{@const tripStop = tripDetails.schedule.stopTimes[index]}
						<div class="flex items-stretch">
							<div class="relative flex w-8 shrink-0 justify-center">
								<!-- Per-row rail line, centered on the marker. Trimmed to a half at
								     the first and last rows so it never overshoots the endpoints. -->
								{#if !(isFirst && isLast)}
									<div
										class="absolute w-px bg-neutral-400 {isFirst
											? 'top-1/2 bottom-0'
											: isLast
												? 'top-0 h-1/2'
												: 'inset-y-0'}"
									></div>
								{/if}
								<div
									class="relative my-2 flex size-8 items-center justify-center {index ===
									busPosition
										? 'rounded-md bg-neutral-800 dark:bg-neutral-200'
										: ''}"
								>
									{#if index === busPosition}
										<FontAwesomeIcon
											icon={faBus}
											class="text-sm text-white dark:text-neutral-900"
										/>
										{#if index === riderIndex}
											<Check
												class="absolute -top-1 -right-1 rounded-full border border-white bg-brand p-0.5 text-white"
												size={14}
											/>
										{/if}
									{:else if index === riderIndex}
										<MapPin class="h-5 w-5 text-brand-accent" />
									{:else}
										<div
											class="size-4 rounded-full border-2 border-neutral-400 bg-white dark:bg-neutral-800"
										></div>
									{/if}
								</div>
							</div>
							<div class="ml-4 flex flex-1 items-center justify-between space-x-1">
								<div
									class="text-md dark:text-white {index === riderIndex
										? 'font-bold'
										: 'font-semibold'}"
								>
									{stopInfo[tripStop.stopId] ? stopInfo[tripStop.stopId].name : tripStop.stopId}
								</div>
								{#if index === riderIndex && riderTimes?.isPredicted}
									<div class="flex shrink-0 flex-col items-end text-sm whitespace-nowrap">
										<span
											class="flex items-start gap-0.5 {stale
												? 'text-gray-500 dark:text-gray-400'
												: 'font-semibold text-gray-900 dark:text-white'}"
										>
											<bdi
												>{msToLocalArrivalDepartureTimeString(
													riderTimes.displayTime,
													regionTz
												)}</bdi
											>
											{#if !stale}
												<Rss class="h-3 w-3" aria-hidden="true" />
											{/if}
										</span>
										{#if riderTimes.differsFromSchedule}
											<span class="sr-only">{$_('status.scheduled')}</span>
											<s class="text-gray-500 dark:text-gray-400"
												><bdi
													>{msToLocalArrivalDepartureTimeString(
														riderTimes.scheduled,
														regionTz
													)}</bdi
												></s
											>
										{/if}
									</div>
								{:else}
									<bdi class="text-sm whitespace-nowrap text-gray-500 dark:text-gray-400"
										>{formatScheduleTimeFromSeconds(
											tripStop.arrivalTime,
											tripDetails.serviceDate ?? serviceDate,
											regionTz
										)}</bdi
									>
								{/if}
							</div>
						</div>
					{/if}
				{/each}
			</div>
		{:else}
			<p class="text-black dark:text-white">{$_('trip_details.no_stops')}</p>
		{/if}
	{:else}
		<p class="text-black dark:text-white">{$_('trip_details.loading')}</p>
	{/if}
</div>
