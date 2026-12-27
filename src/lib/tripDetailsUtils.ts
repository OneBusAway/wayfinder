interface VehicleStatus {
	activeTripId?: string;
	vehicleId?: string;
	closestStop?: string;
	/** Seconds until the vehicle reaches `closestStop`, or since it left. */
	closestStopTimeOffset?: number;
	nextStop?: string;
}

interface StopTime {
	stopId?: string;
}

interface TripDetails {
	status?: VehicleStatus | null;
	schedule?: { previousTripId?: string; nextTripId?: string } | null;
	frequency?: unknown;
}

export interface LiveState {
	state: 'live' | 'previous-trip' | 'scheduled';
	isLive: boolean;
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
 *   the one selected. Nothing can be claimed about live progress. A headway run
 *   with no vehicle is always scheduled, since any vehicle on its trip is
 *   another run.
 */
export function resolveLiveState(
	details: TripDetails | null | undefined,
	tripId: string,
	vehicleId: string | null = null
): LiveState {
	const status = details?.status;
	if (!status?.vehicleId) return { state: 'scheduled', isLive: false };

	const selectedVehicleAvailable = vehicleId != null && vehicleId !== '';
	if (selectedVehicleAvailable && status.vehicleId !== vehicleId) {
		return { state: 'scheduled', isLive: false };
	}

	if (!selectedVehicleAvailable && details?.frequency) {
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
 * @returns index into `stopTimes`, or -1 when the stop isn't in the trip
 */
export function resolveRiderStopIndex(
	stopTimes: StopTime[] | null | undefined,
	riderStopId: string,
	stopSequence: number | null = null,
	fromIndex = 0
): number {
	if (!stopTimes || stopTimes.length === 0) return -1;

	if (
		stopSequence !== null &&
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

/** A vehicle is "near" a stop within this many seconds of it. */
const NEAR_SECONDS = 60;

export interface VehicleProgress {
	/** The stop it's close to right now, if any. */
	nearStopId: string | null;
	nextStopId: string | null;
	/** Stops between it and the rider's; 0 when the rider's is next, null if unknown. */
	stopsAway: number | null;
}

/**
 * Where a vehicle is along its trip. `closestStop` alone can't say: on a long
 * express stretch the rider's stop can be the closest while the vehicle is still
 * minutes away.
 */
export function vehicleProgress(
	status: VehicleStatus | null | undefined,
	stopTimes: StopTime[] | null | undefined,
	riderStopId: string,
	stopSequence: number | null = null
): VehicleProgress {
	const { closestStop, closestStopTimeOffset, nextStop } = status ?? {};
	const isNear =
		closestStop && closestStopTimeOffset != null && Math.abs(closestStopTimeOffset) <= NEAR_SECONDS;

	const nextIndex = stopTimes?.findIndex(({ stopId }) => stopId === nextStop) ?? -1;
	const riderIndex = resolveRiderStopIndex(stopTimes, riderStopId, stopSequence, nextIndex);
	return {
		nearStopId: isNear ? closestStop : null,
		nextStopId: nextStop || null,
		stopsAway: nextIndex >= 0 && riderIndex >= nextIndex ? riderIndex - nextIndex : null
	};
}
