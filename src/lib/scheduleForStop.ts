import type { ScheduleForStopRetrieveResponse } from 'onebusaway-sdk/resources/schedule-for-stop';
import { error } from '@sveltejs/kit';
import { msToPlainDateTime } from '$lib/dateTimeFormat.js';
import { compareRoutes, removeAgencyPrefix } from '$lib/routeUtils';

export type ScheduleStopTime =
	ScheduleForStopRetrieveResponse.Data.Entry.StopRouteSchedule.StopRouteDirectionSchedule.ScheduleStopTime & {
		/**
		 * The trip's own headsign, added by `getScheduleForStop`
		 */
		tripHeadsign?: string;
	};

export interface ScheduleTableStopTime {
	/**
	 * Minute within its hour group: of the departure, where the trip waits at the stop.
	 */
	minute: number;
	destination: string;
	isShortLine: boolean;
}

export interface RouteSchedule {
	/**
	 * Keyed by hour of the service day. Hours after midnight count on from 24,
	 * as in GTFS: 12:23 AM the next morning is hour 24.
	 */
	stopTimes: Record<number, ScheduleTableStopTime[]>;
	/** Where the direction's trips usually end. */
	headsign: string;
	route: ScheduleRoute;
}

export interface ScheduleRoute {
	id: string;
	/** Its short name, or failing that its long name or its id. */
	name: string;
	color?: string;
	textColor?: string;
	type?: number;
}

/**
 * Fetches a stop's schedule for one service day through the app's API route,
 * which the schedule page uses in the browser for dates other than today. The
 * route and the page's server load share `$lib/server/obaScheduleForStop`, so both
 * get the same agency filtering and trip headsigns.
 *
 * @param fetch
 * @param stopId Full agency-prefixed OBA id
 * @param serviceDay YYYY-MM-DD
 * @param [options]
 */
export async function fetchScheduleForStop(
	fetch: typeof globalThis.fetch,
	stopId: string,
	serviceDay: string,
	{ signal }: { signal?: AbortSignal } = {}
): Promise<ScheduleForStopRetrieveResponse.Data> {
	const response = await fetch(
		`/api/oba/schedule-for-stop/${encodeURIComponent(stopId)}?date=${serviceDay}`,
		{ signal }
	);
	if (!response.ok) {
		error(response.status, 'Unable to fetch schedule for stop.');
	}
	const { data }: ScheduleForStopRetrieveResponse = await response.json();
	return data;
}

/**
 * The date picker works in local midnight `Date`s; the API takes YYYY-MM-DD.
 * Converting through local date parts (not `toISOString()`, which is UTC)
 * keeps the calendar day the user picked.
 *
 * @param serviceDay YYYY-MM-DD
 */
export function serviceDayToDate(serviceDay: string): Date {
	const { day, month, year } = Temporal.PlainDate.from(serviceDay);
	return new Date(year, month - 1, day);
}

/**
 * @param date
 * @returns YYYY-MM-DD
 */
export function dateToServiceDay(date: Date): string {
	return new Temporal.PlainDate(date.getFullYear(), date.getMonth() + 1, date.getDate()).toString();
}

/**
 * One schedule per route direction at the stop. The schedule page's
 * server load groups today's this way, so the page arrives ready to render and
 * the browser doesn't group it again; the page groups other dates as they load.
 *
 * @param scheduleForStop
 * @param serviceDay YYYY-MM-DD, the day the schedule was requested for
 * @param [timeZone]
 */
export function getRouteSchedules(
	scheduleForStop: ScheduleForStopRetrieveResponse.Data,
	serviceDay: string,
	timeZone?: string
): RouteSchedule[] {
	const routeReference = new Map(
		scheduleForStop.references.routes.map((route) => [route.id, route])
	);

	const schedules = scheduleForStop.entry.stopRouteSchedules.flatMap((routeSchedule) => {
		// `getScheduleForStop` passes malformed entries through (see
		// `addTripHeadsigns`); skip them here too rather than failing the whole page.
		const directions = routeSchedule?.stopRouteDirectionSchedules;
		if (!routeSchedule?.routeId || !Array.isArray(directions)) return [];

		const reference = routeReference.get(routeSchedule.routeId);
		const route: ScheduleRoute = {
			id: routeSchedule.routeId,
			// A route missing from the references (or without a name) is labeled by
			// its id rather than having its times dropped.
			name:
				reference?.shortName || reference?.longName || removeAgencyPrefix(routeSchedule.routeId),
			color: reference?.color,
			textColor: reference?.textColor,
			type: reference?.type
		};

		return directions.flatMap((directionSchedule) =>
			Array.isArray(directionSchedule?.scheduleStopTimes)
				? [
						{
							stopTimes: groupStopTimesByHour(
								directionSchedule.scheduleStopTimes,
								directionSchedule.tripHeadsign,
								serviceDay,
								timeZone
							),
							headsign: directionSchedule.tripHeadsign,
							route
						}
					]
				: []
		);
	});

	// In the order the stop's routes are listed in everywhere else.
	const reference = ({ route }: RouteSchedule) => routeReference.get(route.id) ?? { id: route.id };
	return schedules.sort((a, b) => compareRoutes(reference(a), reference(b)));
}

/**
 * When a trip leaves the stop. Some wait several minutes partway, and riders can
 * board until then. Its arrival where it only drops riders off, or has no later departure.
 */
function departureTimeOf({ arrivalTime, departureTime, departureEnabled }: ScheduleStopTime) {
	return departureEnabled !== false && departureTime > arrivalTime ? departureTime : arrivalTime;
}

/**
 * Arrange a direction's stop times by the hour and flag trips that
 * end before the direction's normal destination.
 *
 * A service day runs past midnight. Hours are counted from the start of
 * `serviceDay` (YYYY-MM-DD), as GTFS does, so a trip at 12:23 AM the next
 * morning is in hour 24 and stays after the 11 PM trips.
 *
 * Pass the region's timezone so times are grouped and shown as the agency
 * schedules them, not shifted to the viewer's (or the server's) timezone.
 *
 * `stopHeadsign` is not populated by OBA's schedule-for-stop endpoint.
 * `getScheduleForStop` adds the per-trip `tripHeadsign` from schedule-for-route.
 */
export function groupStopTimesByHour(
	stopTimes: ScheduleStopTime[],
	directionHeadsign: string,
	serviceDay: string,
	timeZone?: string
): Record<number, ScheduleTableStopTime[]> {
	const serviceDate = Temporal.PlainDate.from(serviceDay);
	const grouped: Record<number, ScheduleTableStopTime[]> = {};
	for (const stopTime of stopTimes) {
		// A time without a valid arrival can't be placed in an hour; skip it so it
		// doesn't take down the rest of the schedule.
		if (!Number.isFinite(stopTime?.arrivalTime)) continue;

		const time = msToPlainDateTime(departureTimeOf(stopTime), timeZone);
		// A time can't fall before its service day unless the timezone isn't the
		// region's; one that does keeps its clock hour.
		const daysAfter = Math.max(0, serviceDate.until(time.toPlainDate()).days);
		const hour = time.hour + 24 * daysAfter;
		if (!grouped[hour]) grouped[hour] = [];

		const destination = stopTime.tripHeadsign?.trim() || directionHeadsign;
		grouped[hour].push({
			minute: time.minute,
			destination,
			isShortLine: destination !== directionHeadsign
		});
	}

	return grouped;
}
