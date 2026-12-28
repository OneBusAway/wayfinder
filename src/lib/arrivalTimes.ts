/**
 * How an arrival's scheduled and live times are chosen and compared. Shared by the
 * arrival row, the expanded trip view, the map's vehicle popup and the departed-row
 * filter, so they can't show a rider different answers for the same bus.
 */

const MS_IN_MINS = 60000;

/** Differences up to this many minutes, early or late, count as on time. */
const ON_TIME_MINUTES = 1;

export interface ArrivalTimeFields {
	predicted?: boolean;
	stopSequence?: number;
	totalStopsInTrip?: number;
	departureEnabled?: boolean;
	scheduledArrivalTime?: number | null;
	predictedArrivalTime?: number | null;
	scheduledDepartureTime?: number | null;
	predictedDepartureTime?: number | null;
	frequency?: unknown;
}

export interface ArrivalTimes {
	/** False where riders board a departure: at the trip's first stop, or while it waits. */
	isArrival: boolean;
	/** Scheduled time in ms, or 0 when there is none. */
	scheduled: number;
	/** The live time if there is one, otherwise the scheduled time, in ms. */
	displayTime: number;
	/** Whether `displayTime` is live. */
	isPredicted: boolean;
	/** Whole minutes behind schedule; negative means early, 0 means on time. */
	delay: number;
	/** The live time differs enough from the schedule to show both. */
	differsFromSchedule: boolean;
}

/** Rounds to whole minutes, treating anything within the on-time window as 0. */
export function delayInMinutes(delayMs: number): number {
	const minutes = Math.sign(delayMs) * Math.round(Math.abs(delayMs) / MS_IN_MINS);
	return Math.abs(minutes) <= ON_TIME_MINUTES ? 0 : minutes;
}

/** Whole minutes until a time as a clock shows it; negative once it has passed. */
export function minutesUntil(ms: number, now: number): number {
	return Math.floor(ms / MS_IN_MINS) - Math.floor(now / MS_IN_MINS);
}

/**
 * True while a vehicle waits at the stop: it has arrived, but its departure is
 * still ahead. Some trips wait several minutes partway, for example at a transit
 * center, and riders can still board. Not true at a trip's last stop, or where
 * the trip only drops riders off.
 */
function isWaitingToDepart(arrival: ArrivalTimeFields, now: number): boolean {
	if (arrival.stopSequence === (arrival.totalStopsInTrip ?? 0) - 1) return false;
	if (arrival.departureEnabled === false) return false;

	// Don't mix a predicted arrival with a scheduled departure: an early vehicle
	// that has left would look like it is still waiting.
	const isPredicted = arrival.predicted && (arrival.predictedArrivalTime ?? 0) > 0;
	const arrives = isPredicted ? arrival.predictedArrivalTime : arrival.scheduledArrivalTime;
	const departs = isPredicted ? arrival.predictedDepartureTime : arrival.scheduledDepartureTime;
	return minutesUntil(arrives ?? 0, now) < 0 && minutesUntil(departs ?? 0, now) >= 0;
}

/** @param now - without it, a vehicle waiting at the stop has only its arrival */
export function getArrivalTimes(arrival: ArrivalTimeFields, now?: number): ArrivalTimes {
	const isArrival =
		(arrival.stopSequence ?? 1) !== 0 && (now === undefined || !isWaitingToDepart(arrival, now));
	const hasDepartureTime =
		(arrival.predicted && (arrival.predictedDepartureTime ?? 0) > 0) ||
		(arrival.scheduledDepartureTime ?? 0) > 0;
	const useDeparture = !isArrival && hasDepartureTime;

	const scheduled =
		(useDeparture ? arrival.scheduledDepartureTime : arrival.scheduledArrivalTime) || 0;
	const predicted =
		(useDeparture ? arrival.predictedDepartureTime : arrival.predictedArrivalTime) || 0;

	const isPredicted = Boolean(arrival.predicted) && predicted > 0;
	const delay = isPredicted && scheduled > 0 ? delayInMinutes(predicted - scheduled) : 0;

	return {
		isArrival,
		scheduled,
		displayTime: isPredicted ? predicted : scheduled,
		isPredicted,
		delay,
		// Headway trips run every N minutes, so they have no schedule to compare with.
		differsFromSchedule: delay !== 0 && !arrival.frequency
	};
}

/** Text color for a live early/late/on-time status (see app.css). Strong red means canceled. */
export function delayTextClass(delay: number): string {
	if (delay > 0) return 'text-late';
	if (delay < 0) return 'text-early';
	return 'text-on-time';
}
