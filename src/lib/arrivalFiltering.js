/* eslint-disable no-restricted-syntax */
/**
 * Arrival filtering utilities for dynamic arrival list updates.
 *
 * Pure functions with no side effects — safe to import anywhere and
 * straightforward to unit-test without mocking Svelte or the DOM.
 */

const MS_IN_MINS = 60000;

/** @typedef {import('onebusaway-sdk/resources/arrival-and-departure').ArrivalAndDepartureListResponse['data']['entry']['arrivalsAndDepartures'][number]} ArrivalsAndDeparture */

/**
 * Produces a stable composite key for an arrival, used to identify the same
 * trip visit across successive poll responses. stopSequence is required so a
 * loop/circulator that serves the same stop twice in one trip does not share
 * a keyed {#each} identity. Headway trips (`frequency`) also need the vehicle,
 * since several run the same tripId at once. Headway runs with no vehicle have
 * nothing stable to tell them apart, so they share one key.
 *
 * @param {{ tripId: string, serviceDate: number, stopSequence?: number, frequency?: unknown, vehicleId?: string }} arrival
 * @returns {string} Stable composite key for diffing across polls
 */
export function makeKey(arrival) {
	const key = `${arrival.tripId}_${arrival.serviceDate}_${arrival.stopSequence}`;
	return arrival.frequency && arrival.vehicleId ? `${key}_${arrival.vehicleId}` : key;
}

/**
 * True while a vehicle waits at the stop: it has arrived, but its departure is
 * still ahead. Some trips wait several minutes partway, for example at a transit
 * center, and riders can still board. Not true at a trip's last stop, or where
 * the trip only drops riders off.
 *
 * @param {ArrivalsAndDeparture} arrival - Arrival/departure row from the OBA API
 * @param {number} now - Current time in milliseconds since epoch
 * @returns {boolean}
 */
export function isWaitingToDepart(arrival, now) {
	if (arrival.stopSequence === arrival.totalStopsInTrip - 1) return false;
	if (arrival.departureEnabled === false) return false;

	// Don't mix a predicted arrival with a scheduled departure: an early vehicle
	// that has left would look like it is still waiting.
	const isPredicted = arrival.predicted && arrival.predictedArrivalTime > 0;
	const arrives = isPredicted ? arrival.predictedArrivalTime : arrival.scheduledArrivalTime;
	const departs = isPredicted ? arrival.predictedDepartureTime : arrival.scheduledDepartureTime;

	const nowMins = Math.floor(now / MS_IN_MINS);
	return Math.floor(arrives / MS_IN_MINS) < nowMins && Math.floor(departs / MS_IN_MINS) >= nowMins;
}

/**
 * Filters out arrivals whose best estimated time of arrival (ETA) is negative,
 * meaning the vehicle has already arrived or departed (as the row displays it).
 *
 * ETA is computed as:
 *   bestTimeMins - nowMins
 * where bestTime is the predicted time when prediction is available and > 0,
 * otherwise the scheduled time.
 *
 * Must stay aligned with ArrivalDeparture.svelte, which distinguishes first-stop
 * origin rows (stopSequence === 0) as departures (using departure times) from
 * intermediate/final stop rows (using arrival times). Both show the departure
 * time while a vehicle waits at the stop (see isWaitingToDepart).
 *
 * @param {ArrivalsAndDeparture[]} arrivals - Arrival/departure rows from the OBA API
 * @param {number} now - Current time in milliseconds since epoch
 * @returns {ArrivalsAndDeparture[]} Filtered array containing only non-departed arrivals (ETA >= 0)
 */
export function filterDeparted(arrivals, now) {
	if (!arrivals || arrivals.length === 0) return [];

	const nowMins = Math.floor(now / MS_IN_MINS);

	return arrivals.filter((arrival) => {
		if (isWaitingToDepart(arrival, now)) return true;

		const isFirstStop = (arrival.stopSequence ?? 1) === 0;
		let predicted, scheduled;

		if (isFirstStop) {
			const hasDepartureTime =
				(arrival.predicted && arrival.predictedDepartureTime > 0) ||
				arrival.scheduledDepartureTime > 0;
			if (hasDepartureTime) {
				predicted = arrival.predictedDepartureTime;
				scheduled = arrival.scheduledDepartureTime;
			} else {
				predicted = arrival.predictedArrivalTime;
				scheduled = arrival.scheduledArrivalTime;
			}
		} else {
			predicted = arrival.predictedArrivalTime;
			scheduled = arrival.scheduledArrivalTime;
		}

		const bestTime = arrival.predicted && predicted > 0 ? predicted : scheduled;

		const eta = Math.floor(bestTime / MS_IN_MINS) - nowMins;
		return eta >= 0;
	});
}

/**
 * True when `arrival` is the row for a trip's final stop with a vehicle
 * assigned -- the only rows that can be the arrival half of a layover pair.
 */
function endsTripHere(arrival) {
	return arrival.stopSequence === arrival.totalStopsInTrip - 1 && Boolean(arrival.vehicleId);
}

/**
 * True when `departure` is the same vehicle beginning the next trip of its
 * block right after finishing `arrival`'s trip at this stop.
 *
 * "Next trip" is pinned to blockTripSequence + 1 so a vehicle on a short route
 * that revisits the stop later in the window (trip N+2, N+3, ...) is not
 * merged with an unrelated earlier arrival.
 */
function continuesTrip(arrival, departure) {
	return (
		departure.stopSequence === 0 &&
		departure.vehicleId === arrival.vehicleId &&
		departure.serviceDate === arrival.serviceDate &&
		departure.blockTripSequence === arrival.blockTripSequence + 1
	);
}

/**
 * Collapses layover pairs: when a vehicle ends one trip at this stop and
 * begins its next trip here, the API returns two rows for one parked bus --
 * the arrival on the finishing trip's final stop and the departure on the
 * next trip's first stop. Drops the arrival row and keeps the departure the
 * rider can actually board.
 *
 * Matching is by vehicleId, so rows with no vehicle assigned (schedule-only
 * data, or a trip before AVL picks it up) are never collapsed.
 *
 * @param {ArrivalsAndDeparture[]} arrivals - Arrival/departure rows from the OBA API
 * @returns {ArrivalsAndDeparture[]} Arrivals with layover arrival rows removed
 */
export function collapseLayovers(arrivals) {
	if (!arrivals || arrivals.length === 0) return [];

	return arrivals.filter(
		(arrival) =>
			!(
				arrival &&
				endsTripHere(arrival) &&
				arrivals.some((other) => other && continuesTrip(arrival, other))
			)
	);
}

function lastFixTime(arrival) {
	return arrival.tripStatus?.lastLocationUpdateTime ?? 0;
}

/**
 * Drops duplicate rows for the same trip visit (same makeKey), keeping the one
 * with the most recent GPS fix. Puget Sound sometimes reports one trip twice:
 * once for the real bus and once for a phantom vehicle whose id is the trip's
 * block id and which has no GPS fix (tripStatus.lastLocationUpdateTime is 0).
 * The top-level lastUpdateTime cannot tell them apart -- the phantom's is
 * often newer. Left in, the duplicate crashes keyed {#each} blocks with
 * each_key_duplicate.
 *
 * @param {ArrivalsAndDeparture[]} arrivals - Arrival/departure rows from the OBA API
 * @returns {ArrivalsAndDeparture[]} One row per trip visit, in first-seen order
 */
export function dedupeTripVisits(arrivals) {
	if (!arrivals || arrivals.length === 0) return [];

	const byKey = new Map();
	const result = [];
	for (const arrival of arrivals) {
		if (!arrival) {
			result.push(arrival);
			continue;
		}
		const key = makeKey(arrival);
		const index = byKey.get(key);
		if (index === undefined) {
			byKey.set(key, result.length);
			result.push(arrival);
		} else if (lastFixTime(arrival) > lastFixTime(result[index])) {
			result[index] = arrival;
		}
	}
	return result;
}

/**
 * The rows a rider should see for a stop: duplicate trip visits removed, then
 * departed rows removed (when a clock is supplied), then layover pairs
 * collapsed. Every consumer that renders or reasons about the arrival list
 * (StopPane, the map's active-route picker) goes through this so they cannot
 * disagree about which trips are boardable.
 *
 * @param {ArrivalsAndDeparture[]} arrivals - Arrival/departure rows from the OBA API
 * @param {number} [now] - Current time in ms since epoch; omit to skip the
 *   clock-dependent departed filter (e.g. a server-rendered seed that must
 *   hydrate identically on the client)
 * @returns {ArrivalsAndDeparture[]} Boardable arrivals in their original order
 */
export function visibleArrivals(arrivals, now) {
	const unique = dedupeTripVisits(arrivals);
	const upcoming = Number.isFinite(now) ? filterDeparted(unique, now) : unique;
	return collapseLayovers(upcoming);
}
