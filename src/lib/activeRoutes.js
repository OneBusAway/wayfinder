/* eslint-disable no-restricted-syntax */
import { visibleArrivals } from '$lib/arrivalFiltering.js';
import { mapContrastColor, colorDistance, contrastRatio } from '$lib/colorUtils.js';
import { ROUTE_FALLBACK_PALETTE } from '$lib/colors.js';

/**
 * Derives the set of routes a rider can actually board from a stop, from that
 * stop's arrivals-and-departures response.
 *
 * This is deliberately narrower than "routes the stop is signed for": a stop
 * signed "128, 22, 773, C Line" whose 773 has no arrival in the current window
 * yields three routes, not four. A line on the map then means "a bus you can
 * catch from here is running this route now."
 */

/**
 * @typedef {Object} ActiveRoute
 * @property {string} id
 * @property {number} type
 * @property {string|null} tripId
 * @property {{id: string, serviceDate?: number}[]} tripCandidates
 * @property {string|null} gtfsColor
 */

/**
 * Effective arrival/departure time for ordering.
 *
 * OBA sends `predictedArrivalTime: 0` (or `predictedDepartureTime: 0`) — not null —
 * when there is no real-time prediction, so `predictedTime ?? scheduledTime` would
 * read every unpredicted arrival as "at the epoch" and sort it to the front.
 * Mirrors the guard ArrivalDeparture.svelte and arrivalFiltering.js use, distinguishing
 * first-stop origin rows (stopSequence === 0) as departures from intermediate/final stop
 * rows as arrivals.
 * @param {Object} arrival
 * @returns {number}
 */
function effectiveArrivalTime(arrival) {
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

	return arrival.predicted && predicted > 0 ? predicted : scheduled;
}

/**
 * @param {Object} response - an /arrivals-and-departures-for-stop response
 * @param {{now?: number}} options - when supplied, ignore arrivals that have already departed
 * @returns {ActiveRoute[]} distinct routes, soonest arrival first
 */
export function activeRoutesFromArrivals(response, { now } = {}) {
	const rawArrivals = response?.data?.entry?.arrivalsAndDepartures;
	if (!Array.isArray(rawArrivals)) return [];

	// Reduce to the rows StopPane renders so the map cannot draw a shape for a
	// laid-over trip (or, when the caller supplies its clock, a just-departed
	// one) that the list no longer shows.
	const arrivals = visibleArrivals(rawArrivals, now);

	const routeRefs = new Map(
		(response?.data?.references?.routes ?? []).map((route) => [route.id, route])
	);

	/** @type {Map<string, {arrival: Object, time: number, index: number}[]>} */
	const arrivalsByRoute = new Map();

	for (const [index, arrival] of arrivals.entries()) {
		const routeId = arrival?.routeId;
		if (!routeId) continue;

		const time = effectiveArrivalTime(arrival);
		if (!arrivalsByRoute.has(routeId)) arrivalsByRoute.set(routeId, []);
		arrivalsByRoute.get(routeId).push({ arrival, time, index });
	}

	const grouped = [...arrivalsByRoute.entries()].map(([routeId, candidates]) => {
		candidates.sort((a, b) => a.time - b.time || a.index - b.index);
		return [routeId, candidates];
	});

	return grouped
		.sort((a, b) => a[1][0].time - b[1][0].time || a[1][0].index - b[1][0].index)
		.map(([routeId, candidates]) => {
			const ref = routeRefs.get(routeId);
			const seenTrips = new Set();
			const tripCandidates = candidates
				.map(({ arrival: candidate }) => ({
					id: candidate.tripId,
					...(candidate.serviceDate != null ? { serviceDate: candidate.serviceDate } : {})
				}))
				.filter((candidate) => {
					const key = `${candidate.id}@${candidate.serviceDate ?? ''}`;
					if (!candidate.id || seenTrips.has(key)) return false;
					seenTrips.add(key);
					return true;
				});
			return {
				id: routeId,
				type: ref?.type ?? 3,
				tripId: tripCandidates[0]?.id ?? null,
				tripCandidates,
				gtfsColor: ref?.color || null
			};
		});
}

/**
 * How many routes the map draws for one stop. A downtown stop can serve twenty,
 * which is more lines than anyone can follow and more than the palette has colors
 * for. Matches the iOS app.
 */
export const MAX_DRAWN_ROUTES = 6;

/**
 * @typedef {Object} RouteColors
 * @property {string} line    - '#rrggbb', for polylines and vehicle markers
 * @property {string} badgeBg - 'rrggbb' (no '#'), for RouteBadge `color`
 * @property {string} badgeFg - 'rrggbb' (no '#'), for RouteBadge `textColor`
 */

// Stable index into the fallback palette. Keyed on the route id rather than the
// route's position in the list so a 30s refresh that reorders arrivals doesn't
// change any route's color.
function paletteIndexFor(routeId) {
	let hash = 0;
	for (let i = 0; i < routeId.length; i++) {
		hash = (hash * 31 + routeId.charCodeAt(i)) | 0;
	}
	return Math.abs(hash) % ROUTE_FALLBACK_PALETTE.length;
}

// Badge text: the background is no longer the agency's own color, so the
// agency's textColor (chosen for that original hex) may be unreadable against
// it. Pick from the resolved background instead.
//
// Picking whichever of white/black has the higher *true* WCAG contrast
// (contrastRatio, not the NTSC-weighted getBrightness) is a structural
// guarantee, not an empirical one: the worst case is the background luminance
// L where white and black tie, i.e. (L+0.05)/0.05 == 1.05/(L+0.05), which
// solves to L ≈ 0.1791 and a ratio of ≈4.58. Since 4.58 > the 4.5:1 WCAG AA
// text minimum, "better of white/black" clears AA for *any* background hex —
// no palette-specific tuning required.
function badgeForeground(hex) {
	const whiteContrast = contrastRatio(hex, '#ffffff');
	const blackContrast = contrastRatio(hex, '#000000');
	return blackContrast >= whiteContrast ? '000000' : 'ffffff';
}

// Two lines closer than this in RGB look like one color. Agency yellows and the
// palette's amber, say, differ by hex but not to a rider.
export const MIN_COLOR_DISTANCE = 60;

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Resolves one color per route, used identically by the polyline, the vehicle
 * markers, and the arrival badge.
 *
 * Every route gets a color that looks unlike the rest while there are enough to
 * go around.
 * `others` are routes the map isn't drawing: each gets a color unlike any of
 * `routes`, but may share one with another of the `others`. That way a rider can open
 * any one of them and its line is distinct, without a single color changing.
 *
 * `previous` is the last result for the same stop and theme. Routes come and go as
 * arrivals roll over, and one that stays keeps its color as long as it is still
 * unlike the rest, so no line changes color while a rider is following it.
 *
 * `openedId` is the one of the `others` the rider has open, if any. It is on the map
 * too, so a route joining `routes` leaves it the color it had.
 *
 * @param {ActiveRoute[]} routes - in draw order (soonest arrival first)
 * @param {{ dark?: boolean, others?: ActiveRoute[], previous?: Map<string, RouteColors>, openedId?: string | null }} options
 * @returns {Map<string, RouteColors>}
 */
export function assignRouteColors(
	routes,
	{ dark = false, others = [], previous = new Map(), openedId = null } = {}
) {
	/** @type {Map<string, RouteColors>} */
	const colors = new Map();
	const heldColor = others.some((route) => route.id === openedId)
		? previous.get(openedId)?.line
		: null;
	/** @type {string[]} */
	const taken = heldColor ? [heldColor] : [];
	// How far a color is from the nearest line already on the map.
	const clearance = (hex) => Math.min(...taken.map((line) => colorDistance(hex, line)));

	const ifDistinct = (hex) => (hex && clearance(hex) > MIN_COLOR_DISTANCE ? hex : null);
	const previousColorFor = (route) => ifDistinct(previous.get(route.id)?.line);
	const ownColorFor = (route) => ifDistinct(mapContrastColor(route.gtfsColor, { dark }));

	const finish = (routeId, line) => {
		const badgeBg = line.slice(1);
		colors.set(routeId, { line, badgeBg, badgeFg: badgeForeground(line) });
	};
	/** Gives each route the color `colorFor` finds it; returns those left without. */
	const claim = (candidates, colorFor) =>
		candidates.filter((route) => {
			const line = colorFor(route);
			if (!line) return true;
			taken.push(line);
			finish(route.id, line);
			return false;
		});

	// Separate passes so palette assignment is order-independent: every route that can
	// keep its own GTFS color claims it first, and only then do the leftovers pick
	// from the palette. A single pass would let an early colorless route grab a
	// palette slot that a later route's GTFS color also maps to.
	//
	// Every pass goes by route id, not draw order. Draw order is soonest arrival
	// first, which reshuffles on every 30s poll, so "first in the array wins" would
	// flip the colors of two contending routes with no underlying data change.
	const needsColor = claim([...routes].sort(byId), previousColorFor);
	const needsFallback = claim(needsColor, ownColorFor);

	// Linear-probe from the hashed slot to the first palette entry that stands
	// apart from every line on the map, or failing that, the one that does best.
	const fallbackFor = (route) => {
		const start = paletteIndexFor(route.id);
		let best = null;
		let bestClearance = -1;
		for (let offset = 0; offset < ROUTE_FALLBACK_PALETTE.length; offset++) {
			const entry = ROUTE_FALLBACK_PALETTE[(start + offset) % ROUTE_FALLBACK_PALETTE.length];
			const candidate = dark ? entry.dark : entry.light;
			const candidateClearance = clearance(candidate);
			if (candidateClearance > MIN_COLOR_DISTANCE) return candidate;
			if (candidateClearance > bestClearance) {
				best = candidate;
				bestClearance = candidateClearance;
			}
		}
		return best;
	};

	claim(needsFallback, fallbackFor);

	// Only `routes` had to keep off it: the opened route takes it back here, and the
	// rest of the `others` may share it.
	if (heldColor) taken.shift();
	for (const route of others) {
		finish(route.id, previousColorFor(route) ?? ownColorFor(route) ?? fallbackFor(route));
	}

	return colors;
}

/**
 * The colors of a route shown on its own, on the map and beside it.
 *
 * @param {{ id: string, color?: string | null }} route
 * @param {{ dark?: boolean }} [options]
 * @returns {RouteColors}
 */
export function colorsForRoute(route, { dark = false } = {}) {
	const colors = assignRouteColors(
		[/** @type {ActiveRoute} */ ({ id: route.id, gtfsColor: route.color ?? null })],
		{ dark }
	);
	return /** @type {RouteColors} */ (colors.get(route.id));
}
