<!-- eslint-disable svelte/block-lang -->
<script>
	import { t } from 'svelte-i18n';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import { isWaitingToDepart } from '$lib/arrivalFiltering';
	import { msToLocalArrivalDepartureTimeString } from '$lib/dateTimeFormat';
	import RouteBadge from '$components/RouteBadge.svelte';
	import { Clock, Rss } from '@lucide/svelte';
	let {
		arrivalDeparture,
		includeArrivalDepartureInStatusLabel = true,
		route = null,
		expanded = false,
		// Resolved by the map layer so the badge, the polyline, and the vehicle
		// markers all use one color per route. mapContrastColor adjusts most
		// GTFS colors for the basemap, so without this the badge and the line would
		// differ for nearly every route in dark mode.
		routeColors = null,
		// The last refresh failed, so these times may be out of date: show them muted
		// and without the live icon.
		stale = false
	} = $props();

	const MS_IN_MINS = 60000;
	const region = useCurrentRegion();
	const regionTz = $derived(region.timezone);

	let routeShortName = $derived(arrivalDeparture.routeShortName);
	let tripHeadsign = $derived(arrivalDeparture.tripHeadsign);
	let scheduledArrivalTime = $derived(arrivalDeparture.scheduledArrivalTime);
	let predictedArrivalTime = $derived(arrivalDeparture.predictedArrivalTime);
	let scheduledDepartureTime = $derived(arrivalDeparture.scheduledDepartureTime);
	let predictedDepartureTime = $derived(arrivalDeparture.predictedDepartureTime);
	let tripStatus = $derived(arrivalDeparture.tripStatus);
	let frequency = $derived(arrivalDeparture.frequency);
	let stopSequence = $derived(arrivalDeparture.stopSequence ?? 1); // Default to 1 if not provided

	let isCanceled = $derived(tripStatus?.status === 'CANCELED');

	function computeColor(roundedDelay, isPredicted) {
		// Each colored branch returns the 600 shade for light mode (passes WCAG AA
		// on white) paired with the 400 shade in dark mode (passes on gray-800).
		// The colored 500 shades fail 4.5:1 in both modes for normal-size status
		// text — the neutral gray-500/400 below is the exception (gray-500 ≈ 4.8:1
		// on white, gray-400 passes on gray-800), so it's safe here.
		if (!isPredicted || stale) {
			// Scheduled (no real-time) and stale arrivals read fully muted, per the mockup.
			// gray-500 passes WCAG AA on white; gray-400 passes on the dark gray-800 surface.
			return 'text-gray-500 dark:text-gray-400';
		}

		if (roundedDelay > 0) {
			return 'text-violet-600 dark:text-violet-400';
		} else if (roundedDelay < -1) {
			return 'text-red-600 dark:text-red-400';
		} else {
			return 'text-green-600 dark:text-green-400';
		}
	}

	function computeArrivalInfo(now = Date.now()) {
		const nowMins = Math.floor(now / MS_IN_MINS);

		let scheduled, predicted, isArrival;

		// Show the departure at the first stop in sequence or while the vehicle waits at
		// this stop, and the arrival otherwise
		if (stopSequence !== 0 && !isWaitingToDepart(arrivalDeparture, now)) {
			scheduled = scheduledArrivalTime;
			predicted = predictedArrivalTime;
			isArrival = true;
		} else {
			isArrival = false;
			const hasDepartureTime =
				(arrivalDeparture.predicted && predictedDepartureTime > 0) || scheduledDepartureTime > 0;
			if (hasDepartureTime) {
				scheduled = scheduledDepartureTime;
				predicted = predictedDepartureTime;
			} else {
				scheduled = scheduledArrivalTime;
				predicted = predictedArrivalTime;
			}
		}

		const scheduledMins = scheduled ? Math.floor(scheduled / MS_IN_MINS) : 0;
		const predictedMins = predicted ? Math.floor(predicted / MS_IN_MINS) : 0;
		const delayMs = predicted - scheduled;
		const delay = scheduled > 0 && predicted > 0 ? delayMs / MS_IN_MINS : 0;
		const roundedDelay = delay < 0 ? -Math.round(Math.abs(delay)) : Math.round(Math.abs(delay));

		// eta is "estimated time of arrival" in minutes:
		// - Positive number: Bus arrives/departs in X minutes from now (e.g., eta = 5 means "5 minutes from now")
		// - Negative number: Bus already arrived/departed X minutes ago (e.g., eta = -3 means "3 minutes ago")
		// - Zero: Bus is arriving/departing right now
		// reference: Android App - ArrivalInfo.java
		let eta, displayTime, isPredicted;

		if (arrivalDeparture.predicted && predicted > 0) {
			isPredicted = true;
			eta = predictedMins - nowMins;
			displayTime = predicted;
		} else {
			isPredicted = false;
			eta = scheduledMins - nowMins;
			displayTime = scheduled;
		}

		const isScheduledPast = !isPredicted && eta < 0 && !frequency && scheduled > 0;
		const color = computeColor(roundedDelay, isPredicted);
		const statusText = computeStatusLabel(
			now,
			isPredicted,
			roundedDelay,
			isArrival,
			eta,
			scheduled
		);
		const timeText = computeTimeLabel(eta);

		return {
			eta,
			displayTime,
			isPredicted,
			color,
			statusText,
			timeText,
			isArrival,
			hideTimePrefix:
				(isScheduledPast && includeArrivalDepartureInStatusLabel) ||
				!displayTime ||
				displayTime <= 0
		};
	}

	function computeStatusLabel(now, isPredicted, delay, isArrival, eta, scheduledTime) {
		if (isCanceled) {
			return $t('status.canceled');
		}

		// Frequency (exact_times=0) trips
		if (frequency) {
			const headwayAsMinutes = Math.floor(frequency.headway / 60);

			if (now < frequency.startTime) {
				const label = msToLocalArrivalDepartureTimeString(frequency.startTime, regionTz);
				return $t('status.frequency_from', {
					values: {
						headway: headwayAsMinutes,
						time: label
					}
				});
			} else {
				const label = msToLocalArrivalDepartureTimeString(frequency.endTime, regionTz);
				return $t('status.frequency_until', {
					values: {
						headway: headwayAsMinutes,
						time: label
					}
				});
			}
		}

		if (isPredicted) {
			if (eta >= 0) {
				// Bus hasn't yet arrived/departed
				return computeArrivalLabelFromDelay(delay);
			} else {
				// Arrival/departure time has passed
				if (!includeArrivalDepartureInStatusLabel) {
					if (delay === 0) {
						return $t('status.on_time');
					} else if (delay > 0) {
						return $t('status.late_without_arrive_depart', {
							values: { delay: Math.abs(delay) }
						});
					} else if (delay < 0) {
						return $t('status.early_without_arrive_depart', {
							values: { delay: Math.abs(delay) }
						});
					}
				}

				if (isArrival) {
					// Is an arrival time
					if (delay === 0) {
						return $t('status.arrived_ontime');
					} else if (delay > 0) {
						return $t('status.arrived_delayed', { values: { delay: Math.abs(delay) } });
					} else if (delay < 0) {
						return $t('status.arrived_early', { values: { delay: Math.abs(delay) } });
					}
				} else {
					// Is a departure time
					if (delay === 0) {
						return $t('status.departed_ontime');
					} else if (delay > 0) {
						return $t('status.depart_delayed', { values: { delay: Math.abs(delay) } });
					} else if (delay < 0) {
						return $t('status.depart_early', { values: { delay: Math.abs(delay) } });
					}
				}
			}
		} else {
			// Scheduled times
			if (eta < 0) {
				if (!includeArrivalDepartureInStatusLabel || !scheduledTime || scheduledTime === 0) {
					return $t('status.scheduled');
				}
				const formattedTime = msToLocalArrivalDepartureTimeString(scheduledTime, regionTz);
				return isArrival
					? $t('status.arrived_at_time', { values: { time: formattedTime } })
					: $t('status.departed_at_time', { values: { time: formattedTime } });
			}

			if (!includeArrivalDepartureInStatusLabel) {
				return $t('status.scheduled');
			}
			return isArrival ? $t('status.scheduled_arrival') : $t('status.scheduled_departure');
		}
	}

	function computeArrivalLabelFromDelay(delay) {
		if (delay === 0) {
			return $t('status.on_time');
		} else if (delay > 0) {
			return $t('status.late_without_arrive_depart', {
				values: { delay: Math.abs(delay) }
			});
		} else if (delay < 0) {
			return $t('status.early_without_arrive_depart', {
				values: { delay: Math.abs(delay) }
			});
		}
	}

	function computeTimeLabel(eta) {
		if (eta < 0) {
			return '';
		}
		if (eta === 0) {
			return $t('time.now');
		}
		// Compact minute form (e.g. "19m", "1m"). Unit is localizable.
		return $t('time.min_compact', { values: { n: eta } });
	}

	let currentTime = $state(Date.now());

	$effect(() => {
		const interval = setInterval(() => {
			currentTime = Date.now();
		}, 30000);

		return () => clearInterval(interval);
	});

	let arrivalInfo = $derived(computeArrivalInfo(currentTime));
</script>

<div class="flex w-full min-w-0 items-center gap-3 pr-1">
	<RouteBadge
		shortName={routeShortName}
		color={routeColors?.badgeBg ?? route?.color}
		textColor={routeColors?.badgeFg ?? route?.textColor}
	/>

	<div class="min-w-0 flex-1">
		<p class="line-clamp-2 text-lg font-semibold text-gray-900 dark:text-white">
			{tripHeadsign}
		</p>
		<!-- Wraps instead of truncating: translated statuses can be long. -->
		<p class="text-sm">
			{#if isCanceled}
				{#if arrivalInfo.displayTime > 0}
					<s class="text-gray-500 dark:text-gray-400"
						>{msToLocalArrivalDepartureTimeString(arrivalInfo.displayTime, regionTz)}</s
					>
				{/if}
			{:else}
				{#if !arrivalInfo.hideTimePrefix && arrivalInfo.displayTime > 0}
					<span class="text-gray-500 dark:text-gray-400"
						>{msToLocalArrivalDepartureTimeString(arrivalInfo.displayTime, regionTz)} ·</span
					>
				{/if}
				<span class={arrivalInfo.color}>{arrivalInfo.statusText}</span>
			{/if}
		</p>
	</div>

	<div class="flex shrink-0 flex-col items-center gap-1">
		{#if isCanceled}
			<!-- Takes the countdown's place, so nobody waits for a trip that isn't coming. -->
			<span class="text-sm leading-none font-bold text-red-600 dark:text-red-400"
				>{arrivalInfo.statusText}</span
			>
		{:else if arrivalInfo.timeText || (arrivalInfo.isPredicted && !stale)}
			<div class="flex items-start gap-0.5">
				{#if arrivalInfo.timeText}
					<span class="text-xl leading-none font-bold {arrivalInfo.color}"
						>{arrivalInfo.timeText}</span
					>
				{/if}
				{#if arrivalInfo.isPredicted && !stale}
					<Rss class="h-3 w-3 {arrivalInfo.color}" />
				{:else if arrivalInfo.timeText}
					<Clock class="h-3 w-3 {arrivalInfo.color}" />
				{/if}
			</div>
		{/if}
		<!-- Expand/collapse chevron, stacked under the ETA (AccordionItem's own
		     chevron is hidden via hideChevron). -->
		<svg
			class="h-5 w-5 text-gray-500 transition-transform dark:text-gray-400"
			class:rotate-180={expanded}
			fill="none"
			stroke="currentColor"
			viewBox="0 0 24 24"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
		</svg>
	</div>
</div>
