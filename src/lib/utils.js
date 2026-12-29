/* eslint-disable no-restricted-syntax */
import { compareRoutes, removeAgencyPrefix } from './routeUtils';
import { routeLabel, stopCode } from './stopNumber';

export { removeAgencyPrefix };

export function debounce(func, wait) {
	let timeout = null;

	function debounced(...args) {
		clearTimeout(timeout);
		timeout = setTimeout(() => {
			timeout = null;
			func.apply(this, args);
		}, wait);
	}

	// Consumers that own a lifecycle (such as a map view) must be able to
	// discard a queued call before its target is torn down.
	debounced.cancel = () => {
		if (timeout != null) clearTimeout(timeout);
		timeout = null;
	};

	return debounced;
}

/**
 * Extracts the sorted route short names served by a stop from an
 * arrivals-and-departures API response.
 *
 * @param {import('onebusaway-sdk/resources/arrival-and-departure').ArrivalAndDepartureListResponse | null} arrivalsAndDeparturesResponse - Response from the arrivals-and-departures-for-stop API
 * @param {import('$lib/types').Stop} stop - Stop object with a routeIds array
 * @returns {Array<string>|null} Lexicographically sorted route short names (falling back to the
 *   route id without its agency prefix), or null when the response has no route references
 *   or the stop has no routeIds array
 */
export function routeShortNamesForStop(arrivalsAndDeparturesResponse, stop) {
	const routes = arrivalsAndDeparturesResponse?.data?.references?.routes;
	if (!routes || !Array.isArray(stop?.routeIds)) {
		return null;
	}

	const stopRouteIds = new Set(stop.routeIds);

	return (
		routes
			.filter((r) => stopRouteIds.has(r.id))
			.sort(compareRoutes)
			// the route id will always be present, so if the name is missing, fall back to the id without its agency prefix
			.map((r) => routeLabel(r) || removeAgencyPrefix(r.id))
	);
}

/**
 * Localizes a stop's compass direction code ("N", "SW", …) via the `direction.*`
 * messages. OneBusAway is not guaranteed to return one of the eight codes those
 * messages cover — CompassArrow already hides its arrow for anything else — so an
 * unrecognized code falls back to itself rather than leaking the literal message
 * id ("direction.FOO") into the UI.
 *
 * @param {string | null | undefined} direction - Compass code from the OBA stop
 * @param {(id: string, options?: Object) => string} translate - svelte-i18n's `$t`
 * @returns {string | null} The localized direction, or null when the stop has none
 */
export function directionLabel(direction, translate) {
	if (!direction) {
		return null;
	}
	return translate(`direction.${direction}`, { default: direction });
}

const COMPASS_CODES = new Set(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);

/**
 * The line under a stop's name: its number and which way it faces. A stop with
 * no code falls back to its id, except in Pocket mode, where an ID means nothing
 * to riders (see `stopCode`).
 *
 * @param {Object} stop - Stop object with `direction`, `code` and `id`
 * @param {(id: string, options?: Object) => string} translate - svelte-i18n's `$t`
 * @returns {string} e.g. "Stop 41242, southwestbound"
 */
export function stopSubtitle(stop, translate) {
	const code = stopCode(stop);
	if (!code) return directionLabel(stop.direction, translate) ?? '';
	if (!COMPASS_CODES.has(stop.direction)) {
		return translate('stop_subtitle.code', { values: { code } });
	}
	return translate('stop_subtitle.code_direction', {
		values: { code, direction: translate(`stop_subtitle.${stop.direction}`) }
	});
}

/**
 * Joins each stop's `routeIds` against a response's route references and attaches
 * the resolved objects as `stop.routes`, which is what marker and popup code reads.
 * OneBusAway returns the two side by side but never pre-joined, so every caller
 * that draws stops has to do this itself.
 *
 * Mutates the stops in place, the same way MapView does for stops-for-location.
 *
 * @param {Array<Object>} stops - Stop references, each with a `routeIds` array
 * @param {Array<Object>} routes - The same response's `references.routes`
 * @returns {Array<Object>} The same stops, each with a `routes` array
 */
export function attachRoutesToStops(stops, routes) {
	const lookup = new Map((routes ?? []).map((route) => [route.id, route]));

	for (const stop of stops ?? []) {
		stop.routes = stop.routeIds?.map((id) => lookup.get(id)).filter(Boolean) ?? [];
	}

	return stops ?? [];
}
