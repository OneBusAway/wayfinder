/* eslint-disable no-restricted-syntax */
/**
 * Locate the vehicle's current stop within a trip's ordered `stopTimes`, using
 * the stop IDs the server reports for exactly this purpose. `closestStop` is the
 * stop nearest the vehicle's current position; fall back to `nextStop`.
 *
 * This intentionally does NOT infer position from raw lat/lon: that assumed
 * stops were ordered monotonically by coordinate, which is false on most route
 * directions and highlighted the wrong stop.
 *
 * @param {{ closestStop?: string, nextStop?: string } | null | undefined} status
 * @param {Array<{ stopId: string }> | null | undefined} stopTimes
 * @returns {number} index into `stopTimes`, or -1 when it can't be determined
 */
export function resolveVehicleStopIndex(status, stopTimes) {
	if (!status || !stopTimes) return -1;

	const targetStopId = status.closestStop || status.nextStop;
	return targetStopId ? stopTimes.findIndex((st) => st.stopId === targetStopId) : -1;
}

/**
 * Decide how the trip selected by the rider relates to the live status in the
 * trip-details response.
 *
 * - `live`: a vehicle is running this exact trip (and is the selected vehicle,
 *   when one was selected).
 * - `previous-trip`: a vehicle is assigned to the block but is still finishing
 *   the trip immediately before this one (the schedule's `previousTripId`).
 * - `scheduled`: anything else, including no vehicle, a vehicle already on a
 *   later trip, a vehicle further back in the block, or a different vehicle than
 *   the one selected. Nothing can be claimed about live progress, so the pane
 *   shows the schedule only. A headway run with no vehicle is always scheduled,
 *   since any vehicle on its trip is another run.
 *
 * @param {{
 *   status?: { activeTripId?: string, vehicleId?: string } | null,
 *   schedule?: { previousTripId?: string } | null,
 *   frequency?: unknown
 * } | null | undefined} details
 * @param {string} tripId
 * @param {string | null} [vehicleId]
 * @returns {{ state: 'live' | 'previous-trip' | 'scheduled', isLive: boolean }}
 */
export function resolveLiveState(details, tripId, vehicleId = null) {
	const status = details?.status;
	if (!status?.vehicleId) return { state: 'scheduled', isLive: false };

	const selectedVehicleAvailable = vehicleId != null && vehicleId !== '';
	if (selectedVehicleAvailable && status.vehicleId !== vehicleId) {
		return { state: 'scheduled', isLive: false };
	}

	if (!selectedVehicleAvailable && details.frequency) {
		return { state: 'scheduled', isLive: false };
	}

	if (status.activeTripId === tripId) return { state: 'live', isLive: true };

	const previousTripId = details?.schedule?.previousTripId;
	if (previousTripId && status.activeTripId === previousTripId) {
		return { state: 'previous-trip', isLive: false };
	}

	return { state: 'scheduled', isLive: false };
}

/**
 * Locate the rider's stop within a trip's ordered `stopTimes`. A trip can visit
 * the same stop more than once (e.g. a loop that starts and ends at one stop), so
 * the stop id alone is ambiguous.
 *
 * `stopSequence` is the arrival's zero-based position in the trip's stop list
 * (`arrivals-and-departures-for-stop`), and is used when it points at the
 * rider's stop. Otherwise the first visit at or after `fromIndex` (the vehicle's
 * position, when known) is used, then the first visit anywhere in the trip.
 *
 * @param {Array<{ stopId: string }> | null | undefined} stopTimes
 * @param {string} riderStopId the rider's selected stop id
 * @param {number | null} [stopSequence] the arrival's zero-based stop position
 * @param {number} [fromIndex] index to start the fallback search from
 * @returns {number} index into `stopTimes`, or -1 when the stop isn't in the trip
 */
export function resolveRiderStopIndex(stopTimes, riderStopId, stopSequence = null, fromIndex = 0) {
	if (!stopTimes || stopTimes.length === 0) return -1;

	if (
		Number.isInteger(stopSequence) &&
		stopSequence >= 0 &&
		stopSequence < stopTimes.length &&
		stopTimes[stopSequence].stopId === riderStopId
	) {
		return stopSequence;
	}

	const from = Math.max(fromIndex, 0);
	const ahead = stopTimes.findIndex((st, i) => i >= from && st.stopId === riderStopId);
	return ahead >= 0 ? ahead : stopTimes.findIndex((st) => st.stopId === riderStopId);
}

/**
 * Restrict a trip's stop list to the segment the rider cares about: from the
 * vehicle's current position through the rider's selected stop. Stops the bus
 * has already passed (before its current position) and stops beyond the rider's
 * stop are hidden.
 *
 * When the vehicle position is unknown (`busPosition < 0`, e.g. a scheduled
 * trip), the range starts at the first stop — passed stops can't be inferred
 * without a live position. The start is never allowed past the rider's stop.
 *
 * @param {Array<{ stopId: string }> | null | undefined} stopTimes
 * @param {number} busPosition index of the vehicle's current stop, or -1
 * @param {string} riderStopId the rider's selected stop id
 * @param {number | null} [riderStopSequence] the arrival's zero-based stop
 *   position, to pick the right visit on trips that visit a stop twice
 * @returns {{ start: number, end: number }} inclusive index range to render
 *   (`end < start` means nothing should be shown)
 */
export function computeVisibleStopRange(
	stopTimes,
	busPosition,
	riderStopId,
	riderStopSequence = null
) {
	if (!stopTimes || stopTimes.length === 0) return { start: 0, end: -1 };

	const lastIndex = stopTimes.length - 1;
	const riderIndex = resolveRiderStopIndex(stopTimes, riderStopId, riderStopSequence, busPosition);
	const end = riderIndex >= 0 ? riderIndex : lastIndex;
	const rawStart = busPosition >= 0 ? busPosition : 0;
	const start = Math.min(rawStart, end);

	return { start, end };
}

/**
 * Build the ordered list of rows to render for the trip's visible stop segment,
 * collapsing the middle stops into a single "N stops" marker when the vehicle is
 * far from the rider's stop — mirroring the iOS trip view.
 *
 * Within the visible range (vehicle position → rider stop) the head stop and the
 * last `tailCount` stops before the rider's stop (plus the rider's stop itself)
 * are always shown; anything in between is collapsed. When `tailCount` or fewer
 * intermediate stops exist, nothing is collapsed and every stop is rendered.
 *
 * @param {Array<{ stopId: string }> | null | undefined} stopTimes
 * @param {number} busPosition index of the vehicle's current stop, or -1
 * @param {string} riderStopId the rider's selected stop id
 * @param {number} [tailCount] stops to keep before the rider's stop (default 3)
 * @param {number | null} [riderStopSequence] the arrival's zero-based stop position
 * @returns {Array<{ type: 'stop', index: number } | { type: 'collapsed', count: number }>}
 *   ordered render items; empty when there is nothing to show
 */
export function buildStopSegments(
	stopTimes,
	busPosition,
	riderStopId,
	tailCount = 3,
	riderStopSequence = null
) {
	const { start, end } = computeVisibleStopRange(
		stopTimes,
		busPosition,
		riderStopId,
		riderStopSequence
	);
	if (end < start) return [];

	const intermediate = end - start - 1;
	if (intermediate <= tailCount) {
		const segments = [];
		for (let index = start; index <= end; index++) {
			segments.push({ type: 'stop', index });
		}
		return segments;
	}

	const segments = [
		{ type: 'stop', index: start },
		{ type: 'collapsed', count: intermediate - tailCount }
	];
	for (let index = end - tailCount; index <= end; index++) {
		segments.push({ type: 'stop', index });
	}
	return segments;
}
