/* eslint-disable no-restricted-syntax */
/**
 * @type {Map<activeTripId, trip>}
 * for faster lookup
 */

const activeTripMap = new Map();

/**
 * @type {Map<routeId, route>}
 */
const routeMap = new Map();

/**
 * @type {Map<stopId, stop>}
 */
const stopRefMap = new Map();

/**
 * @type {Map<vehicleId, {marker, routeId}>}
 * Keyed by the physical vehicle id. The trips-for-route response can report the
 * same activeTripId for two different vehicles (e.g. the vehicle actually serving
 * the trip plus a second one still parked at the base), so keying by trip id
 * collapsed both into one marker that flipped between their positions on every
 * refresh. Falls back to activeTripId only when a status has no vehicleId.
 * see (https://developer.onebusaway.org/api/where/elements/trip-status)
 *
 * `routeId` records which route owns each marker, so a sweep across several
 * concurrently-polled routes only removes markers belonging to routes it
 * actually fetched.
 */
const vehicleMarkersMap = new Map();

/**
 * @returns {Promise<Object|null>} the trips-for-route payload, or `null` when
 * the request failed or came back malformed.
 *
 * Failure and emptiness must be distinguishable: a caller sweeping stale markers
 * across several routes would otherwise read a 500 as "this route has no
 * vehicles" and delete every marker the route owns.
 */
export async function fetchVehicles(routeId) {
	const response = await fetch(`/api/oba/trips-for-route/${encodeURIComponent(routeId)}`);
	if (!response.ok) {
		console.warn('fetchVehicles: request failed', routeId, response.status);
		return null;
	}
	const responseBody = await response.json();
	const data = responseBody.data;
	if (!data?.references?.trips || !Array.isArray(data.list)) {
		console.warn('fetchVehicles: unexpected response structure for route', routeId);
		return null;
	}
	return data;
}

/**
 * Draws/updates the vehicles for one route from an already-fetched payload, and
 * returns the marker keys this route currently owns.
 */
function applyRouteVehicles(
	data,
	routeId,
	mapProvider,
	routeType,
	highlightedTripId,
	highlightedVehicleId,
	routeColor
) {
	const activeKeys = new Set();

	for (const trip of data.references.trips) {
		if (!activeTripMap.has(trip.id)) {
			activeTripMap.set(trip.id, trip);
		}
	}

	for (const route of data.references.routes ?? []) {
		routeMap.set(route.id, route);
	}

	for (const stop of data.references.stops ?? []) {
		stopRefMap.set(stop.id, stop);
	}

	for (const tripStatus of data.list) {
		const activeTripId = tripStatus?.status?.activeTripId;
		const activeTrip = activeTripMap.get(activeTripId);

		// OBA puts the trip state string on status.status (e.g. SCHEDULED, CANCELED), not on status itself
		if (activeTrip && activeTrip.routeId === routeId && tripStatus.status?.status !== 'CANCELED') {
			const vehicleStatus = tripStatus.status;

			// Highlight the vehicle serving the trip the user clicked on.
			const isHighlighted =
				highlightedTripId != null &&
				activeTripId === highlightedTripId &&
				(!highlightedVehicleId || vehicleStatus.vehicleId === highlightedVehicleId);

			// Key by the physical vehicle so two vehicles sharing an activeTripId
			// don't collide into one marker that jumps between their positions.
			const markerKey = vehicleStatus.vehicleId || activeTripId;

			activeKeys.add(markerKey);

			const existing = vehicleMarkersMap.get(markerKey);
			if (existing) {
				mapProvider.updateVehicleMarker(
					existing.marker,
					vehicleStatus,
					activeTrip,
					routeType,
					isHighlighted,
					routeColor
				);
				// A physical vehicle can move between routes across a shift; re-stamp
				// ownership so the sweep attributes it to the route reporting it now.
				existing.routeId = routeId;
			} else {
				const marker = mapProvider.addVehicleMarker(
					vehicleStatus,
					activeTrip,
					routeType,
					isHighlighted,
					routeColor
				);
				vehicleMarkersMap.set(markerKey, { marker, routeId });
			}
		}
	}

	return activeKeys;
}

/**
 * Removes markers that are no longer active — but only among routes we actually
 * polled successfully. A route whose fetch failed keeps its markers.
 *
 * @param {Set<string>} activeKeys
 * @param {Object} mapProvider
 * @param {Set<string>|null} [polledRouteIds] - when omitted, every marker is in
 * scope (single-route callers didn't fetch a subset).
 */
export function removeInactiveMarkers(activeKeys, mapProvider, polledRouteIds = null) {
	for (const [markerKey, entry] of vehicleMarkersMap) {
		if (polledRouteIds && !polledRouteIds.has(entry.routeId)) continue;
		if (!activeKeys.has(markerKey)) {
			mapProvider.removeVehicleMarker(entry.marker);
			vehicleMarkersMap.delete(markerKey);
		}
	}
}

const VEHICLE_POLL_INTERVAL_MS = 30000;

/**
 * Polls several routes' vehicles on one interval.
 *
 * @param {Array<{id: string, type?: number}>} routes
 * @param {Object} mapProvider
 * @param {{highlightedTripId?: string|null|(() => string|null), highlightedVehicleId?: string|null|(() => string|null), colorsByRouteId?: Map<string,{line:string}>}} [options]
 * `highlightedTripId` may be a plain value (captured once, for callers that
 * genuinely never change it) or a getter function, resolved fresh on every
 * tick — the trip-expansion glow needs the latter: the poll is started once
 * per route-set redraw, but the highlighted trip changes independently of
 * that redraw (see StopRoutesLayer's second effect), so a value captured at
 * start time would go stale until the next redraw. `highlightedVehicleId` works
 * the same way, and narrows the glow to one vehicle when several share the trip.
 * @returns {Promise<{intervalId: number, tick: () => Promise<void>, refresh: () => void}>} the
 * poll's interval id, plus `tick` so a caller can force an immediate refresh
 * (e.g. to move the highlight glow right away) instead of waiting up to
 * VEHICLE_POLL_INTERVAL_MS for the next scheduled one. `refresh` reapplies the
 * last successful data with the current colors/highlight without a network
 * request, so theme changes remain immediate even when offline.
 */
export async function fetchAndUpdateVehiclesForRoutes(
	routes,
	mapProvider,
	{ highlightedTripId = null, highlightedVehicleId = null, colorsByRouteId = new Map() } = {}
) {
	const resolveHighlightedTripId = () =>
		typeof highlightedTripId === 'function' ? highlightedTripId() : highlightedTripId;
	const resolveHighlightedVehicleId = () =>
		typeof highlightedVehicleId === 'function' ? highlightedVehicleId() : highlightedVehicleId;
	const lastData = new Map();
	let tickGeneration = 0;
	const refresh = () => {
		for (const route of routes) {
			const data = lastData.get(route.id);
			if (data) {
				// A route whose last fetch failed still has older data here. Skip any
				// vehicle that has since moved to another route or left the map.
				const list = data.list.filter((tripStatus) => {
					const markerKey = tripStatus?.status?.vehicleId || tripStatus?.status?.activeTripId;
					return vehicleMarkersMap.get(markerKey)?.routeId === route.id;
				});
				applyRouteVehicles(
					{ ...data, list },
					route.id,
					mapProvider,
					route.type,
					resolveHighlightedTripId(),
					resolveHighlightedVehicleId(),
					colorsByRouteId.get(route.id)?.line
				);
			}
		}
	};

	const tick = async () => {
		const generation = ++tickGeneration;
		const results = await Promise.all(
			routes.map((route) =>
				fetchVehicles(route.id).catch((error) => {
					console.error('fetchAndUpdateVehiclesForRoutes: fetch failed', route.id, error);
					return null;
				})
			)
		);
		// Interval and manual ticks can overlap. A superseded response must not
		// move markers backwards, replace the refresh cache, or sweep newer data.
		if (generation !== tickGeneration) return;

		const activeKeys = new Set();
		const polledRouteIds = new Set();

		routes.forEach((route, index) => {
			const data = results[index];
			// null means the fetch failed, which is NOT the same as "no vehicles".
			// Leave this route out of the sweep scope so its markers survive.
			if (!data) return;

			// A synchronous throw here (e.g. a map-provider bug) must not abort the
			// routes ordered after this one in the forEach, nor skip the sweep below.
			// Treat it the same as a failed fetch: leave the route's markers alone.
			try {
				const routeKeys = applyRouteVehicles(
					data,
					route.id,
					mapProvider,
					route.type,
					resolveHighlightedTripId(),
					resolveHighlightedVehicleId(),
					colorsByRouteId.get(route.id)?.line
				);
				lastData.set(route.id, data);
				polledRouteIds.add(route.id);
				routeKeys.forEach((key) => activeKeys.add(key));
			} catch (error) {
				console.error(
					'fetchAndUpdateVehiclesForRoutes: applying route vehicles failed',
					route.id,
					error
				);
			}
		});

		removeInactiveMarkers(activeKeys, mapProvider, polledRouteIds);
	};

	try {
		await tick();
	} catch (error) {
		console.error('fetchAndUpdateVehiclesForRoutes: initial tick failed', error);
	}

	const intervalId = setInterval(() => {
		tick().catch((error) => {
			console.error('fetchAndUpdateVehiclesForRoutes: polling tick failed', error);
		});
	}, VEHICLE_POLL_INTERVAL_MS);

	return { intervalId, tick, refresh };
}

/**
 * Single-route wrapper, kept so SearchPane runs through the same
 * code path. Signature and behavior are unchanged: unlike
 * `fetchAndUpdateVehiclesForRoutes`, this still resolves to a bare interval
 * id — SearchPane.svelte does
 * `currentIntervalId = await fetchAndUpdateVehicles(...)` and later
 * `clearInterval(currentIntervalId)`, so returning `{ intervalId, tick }`
 * here instead would silently break that caller.
 */
export async function fetchAndUpdateVehicles(
	routeId,
	mapProvider,
	routeType,
	highlightedTripId = null,
	routeColor = undefined
) {
	const { intervalId } = await fetchAndUpdateVehiclesForRoutes(
		[{ id: routeId, type: routeType }],
		mapProvider,
		{
			highlightedTripId,
			colorsByRouteId: routeColor ? new Map([[routeId, { line: routeColor }]]) : new Map()
		}
	);
	return intervalId;
}

export function clearVehicleMarkersMap() {
	vehicleMarkersMap.clear();
	activeTripMap.clear();
	routeMap.clear();
	stopRefMap.clear();
}

/**
 * Removes only the vehicle markers owned by the given routes, leaving markers
 * for any other route (e.g. one a sibling component is polling) untouched.
 *
 * Self-scoped counterpart to `removeInactiveMarkers`: that sweep decides which
 * markers within a set of *polled* routes are stale; this one removes every
 * marker for a set of routes outright, for a caller (StopRoutesLayer's
 * teardown) tearing down its own selection rather than reconciling a poll.
 *
 * @param {Iterable<string>} routeIds
 * @param {Object} mapProvider
 */
export function removeVehicleMarkersForRoutes(routeIds, mapProvider) {
	const idsToRemove = routeIds instanceof Set ? routeIds : new Set(routeIds);
	for (const [markerKey, entry] of vehicleMarkersMap) {
		if (idsToRemove.has(entry.routeId)) {
			mapProvider.removeVehicleMarker(entry.marker);
			vehicleMarkersMap.delete(markerKey);
		}
	}
}

export function buildVehiclePopupData(vehicle, activeTrip, stopsMap) {
	const route = routeMap.get(activeTrip?.routeId);
	return {
		nextDestination: activeTrip?.tripHeadsign,
		vehicleId: vehicle.vehicleId,
		lastUpdateTime: vehicle.lastUpdateTime,
		nextStopName: (stopsMap.get(vehicle.nextStop) ?? stopRefMap.get(vehicle.nextStop))?.name,
		predicted: vehicle.predicted,
		routeShortName: activeTrip?.routeShortName || route?.shortName || route?.longName,
		routeColor: route?.color,
		routeTextColor: route?.textColor,
		routeType: route?.type,
		scheduleDeviation: vehicle.scheduleDeviation,
		nextStopTimeOffset: vehicle.nextStopTimeOffset
	};
}
