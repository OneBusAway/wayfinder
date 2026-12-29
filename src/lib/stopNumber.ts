import { pocketModeEnabled } from '$lib/pocket/mode';
import { removeAgencyPrefix } from '$lib/routeUtils';

/**
 * The number riders know a stop by, or null when it has none. With a OneBusAway
 * server that is its ID without the agency; in Pocket mode IDs are internal, so
 * only the code posted at the stop will do.
 */
export function stopNumber(stop: { id: string; code?: string | null }): string | null {
	return pocketModeEnabled() ? stop.code || null : removeAgencyPrefix(stop.id);
}

/**
 * The code to list a stop by, or null when it has none. With a OneBusAway
 * server a stop without a code is listed by its ID without the agency; in
 * Pocket mode, where IDs are internal, by nothing.
 */
export function stopCode(stop: { id: string; code?: string | null }): string | null {
	return stop.code || (pocketModeEnabled() ? null : removeAgencyPrefix(stop.id));
}

/**
 * The name to label a route with, or null when it has none. With a OneBusAway
 * server that is its short name, and callers fall back to its ID without the
 * agency; in Pocket mode, where IDs are internal, a route without a short name
 * goes by its long one, as every route of some small agencies does.
 */
export function routeLabel(route: {
	shortName?: string | null;
	longName?: string | null;
}): string | null {
	return route.shortName || (pocketModeEnabled() && route.longName) || null;
}

/** What a route's badge says: its label, or for lack of one its ID without the agency. */
export function routeBadgeName(route: {
	id: string;
	shortName?: string | null;
	longName?: string | null;
}): string {
	return routeLabel(route) || removeAgencyPrefix(route.id);
}
