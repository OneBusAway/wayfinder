/* eslint-disable no-restricted-syntax */
import { env } from '$env/dynamic/private';
import { isPocketMode } from '$lib/server/pocket/config';

/**
 * Returns a Set of agency IDs from the PRIVATE_OBA_AGENCY_FILTER env var,
 * or null if the filter is not configured. Pocket mode has no filter: its IDs
 * name a region, not an agency.
 * @returns {Set<string> | null}
 */
export function getAgencyFilter() {
	const raw = env.PRIVATE_OBA_AGENCY_FILTER;
	if (!raw || isPocketMode()) return null;
	const ids = raw
		.split(',')
		.map((id) => id.trim())
		.filter(Boolean);
	return ids.length > 0 ? new Set(ids) : null;
}

/**
 * Checks if a route ID belongs to one of the target agencies.
 * OBA route IDs follow the convention: agencyId_routeNumber.
 * If the route ID contains no underscore, the entire ID is treated as the agency prefix.
 * @param {string | null} routeId
 * @param {Set<string> | null} agencyIds
 * @returns {boolean}
 */
export function routeBelongsToAgency(routeId, agencyIds) {
	if (!routeId || !agencyIds) return false;
	const prefix = routeId.split('_')[0];
	return agencyIds.has(prefix);
}

/**
 * Filters routes by agencyId field or route id prefix.
 * @param {Array<{agencyId?: string, id?: string}> | null} routes
 * @param {Set<string> | null} agencyIds
 * @returns {Array}
 */
export function filterRoutes(routes, agencyIds) {
	if (!routes) return [];
	if (!agencyIds) return routes;
	return routes.filter(
		(route) =>
			(route.agencyId && agencyIds.has(route.agencyId)) || routeBelongsToAgency(route.id, agencyIds)
	);
}

/**
 * Filters route IDs by agency prefix.
 * @param {string[] | null} routeIds
 * @param {Set<string> | null} agencyIds
 * @returns {string[]}
 */
export function filterRouteIds(routeIds, agencyIds) {
	if (!routeIds) return [];
	if (!agencyIds) return routeIds;
	return routeIds.filter((id) => routeBelongsToAgency(id, agencyIds));
}

/**
 * Trims a stop's routeIds to target agencies without mutating the input,
 * returning the stop untouched when agencyIds is null or routeIds is absent.
 * @template {Record<string, any> | null | undefined} T
 * @param {T} stop
 * @param {Set<string> | null} agencyIds
 * @returns {T}
 */
export function filterStopRouteIds(stop, agencyIds) {
	if (!stop || !agencyIds || !stop.routeIds) return stop;
	return { ...stop, routeIds: filterRouteIds(stop.routeIds, agencyIds) };
}

/**
 * Filters stops to only those serving routes from target agencies and trims
 * excluded routeIds from kept stops.
 * @param {Array<{routeIds?: string[], onDemandServiceIds?: string[]}> | null} stops
 * @param {Set<string> | null} agencyIds
 * @returns {Array}
 */
export function filterStops(stops, agencyIds) {
	if (!stops) return [];
	if (!agencyIds) return stops;
	return stops
		.filter((stop) => {
			// On-demand service ids share the route id's agency prefix, so a flex-only
			// stop (no routeIds) is kept when its service belongs to a target agency.
			const ids = [...(stop.routeIds ?? []), ...(stop.onDemandServiceIds ?? [])];
			return ids.some((id) => routeBelongsToAgency(id, agencyIds));
		})
		.map((stop) => filterStopRouteIds(stop, agencyIds));
}

/**
 * Filters route references and trims routeIds on referenced stops in an OBA
 * references object, returning references untouched when agencyIds is null.
 * @template {Record<string, any> | null | undefined} T
 * @param {T} references
 * @param {Set<string> | null} agencyIds
 * @returns {T}
 */
export function filterStopReferences(references, agencyIds) {
	if (!references || !agencyIds) return references;
	return {
		...references,
		...(references.routes ? { routes: filterRoutes(references.routes, agencyIds) } : {}),
		...(references.stops
			? { stops: references.stops.map((stop) => filterStopRouteIds(stop, agencyIds)) }
			: {})
	};
}

/**
 * Filters items (arrivals or schedule routes) by routeId prefix.
 * @param {Array<{routeId: string}> | null} items
 * @param {Set<string> | null} agencyIds
 * @returns {Array}
 */
export function filterByRouteId(items, agencyIds) {
	if (!items) return [];
	if (!agencyIds) return items;
	return items.filter((item) => routeBelongsToAgency(item.routeId, agencyIds));
}

/**
 * Checks if a GTFS-RT alert belongs to one of the target agencies.
 * Matches on informedEntity agencyId or routeId prefix.
 * Returns true (passthrough) when agencyIds is null, meaning all alerts
 * are shown when no filter is configured.
 * @param {{ informedEntity?: Array<{ agencyId?: string, routeId?: string }> }} alert
 * @param {Set<string> | null} agencyIds
 * @returns {boolean}
 */
export function alertBelongsToAgency(alert, agencyIds) {
	if (!agencyIds) return true;
	return (
		alert.informedEntity?.some((entity) => {
			if (entity.agencyId && agencyIds.has(entity.agencyId)) return true;
			if (entity.routeId && routeBelongsToAgency(entity.routeId, agencyIds)) return true;
			return false;
		}) ?? false
	);
}
