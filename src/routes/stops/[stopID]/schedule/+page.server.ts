import { error } from '@sveltejs/kit';
import { getTodayDateForInput } from '$lib/dateTimeInput';
import { getRouteSchedules } from '$lib/scheduleForStop';
import { getScheduleForStop } from '$lib/server/obaScheduleForStop';
import { timeZoneForStop } from '$lib/server/regionTimeZone';
import { getAgencyFilter, filterRoutes, filterRouteIds, filterByRouteId } from '$lib/agencyFilter';

/**
 * Loads schedule and route data for a stop on a given service day,
 * applying agency filtering if configured.
 */
export async function load({ params }) {
	const timeZone = await timeZoneForStop(params.stopID);
	const serviceDay = getTodayDateForInput(timeZone);
	const response = await getScheduleForStop(params.stopID, serviceDay);

	// OBA answers for a stop that doesn't exist with an empty response (or code 404).
	if (!response || response.code === 404) {
		error(404, 'Stop not found.');
	}

	if (response.code !== 200) {
		error(500, 'Unable to fetch stop-for-schedule.');
	}

	const scheduleForStop = response.data;
	const { stopId } = scheduleForStop.entry;
	const stop = scheduleForStop.references.stops.find((stop) => stop.id === stopId);

	// OBA includes the stop in the references; the page can't render without it.
	if (!stop) {
		error(500, 'Unable to fetch stop.');
	}

	const agencyFilter = getAgencyFilter();
	if (agencyFilter) {
		if (scheduleForStop.references?.routes) {
			scheduleForStop.references.routes = filterRoutes(
				scheduleForStop.references.routes,
				agencyFilter
			);
		}
		if (scheduleForStop.entry?.stopRouteSchedules) {
			scheduleForStop.entry.stopRouteSchedules = filterByRouteId(
				scheduleForStop.entry.stopRouteSchedules,
				agencyFilter
			);
		}
		if (stop.routeIds) {
			stop.routeIds = filterRouteIds(stop.routeIds, agencyFilter);
		}
	}

	return {
		routes: scheduleForStop.references?.routes ?? [],
		schedules: getRouteSchedules(scheduleForStop, serviceDay, timeZone || undefined),
		serviceDay,
		stop,
		stopId
	};
}
