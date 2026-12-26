<!-- eslint-disable svelte/block-lang -->
<!--
    @component
    Draws the routes a rider can actually board from the selected stop, plus the
    live vehicles feeding those arrivals.

    Deliberately narrower than RouteMap, which draws a single trip's shape and
    clears the map first. This layer draws one shape per *route* in the arrivals
    list and owns its own teardown, so a stop selection and a trip expansion can
    coexist.

    @prop {Object} mapProvider
    @prop {ActiveRoute[]} activeRoutes - soonest arrival first; drives draw order
    @prop {Map<string, RouteColors>} routeColors
    @prop {string|null} promotedRouteId - the expanded arrival's route, drawn on top
    @prop {StopVehicle[]} vehicles - the buses behind the listed arrivals (see stopVehicles.ts)
    @prop {string|null} highlightedTripId - the expanded arrival's trip; its vehicle glows
    @prop {string|null} highlightedVehicleId - the expanded arrival's vehicle, if it has one
    @prop {Map<string,string>} routeStopIds - bindable out: stop id -> ring-dot color
-->
<script>
	import { onDestroy, untrack } from 'svelte';
	// From the provider-neutral module, NOT from a provider: importing either
	// provider here would pull its whole map stack into the bundle regardless of
	// which one PUBLIC_OBA_MAP_PROVIDER selects.
	import { ROUTE_PANE } from '$lib/mapPanes.js';
	import { notifyPartialRouteShape } from '$lib/routeNotifications';
	import { notifications } from '$stores/notificationStore';

	let {
		mapProvider,
		activeRoutes = [],
		routeColors = new Map(),
		vehicles = [],
		promotedRouteId = null,
		highlightedTripId = null,
		highlightedVehicleId = null,
		routeStopIds = $bindable(new Map())
	} = $props();

	// Widest route draws first and each subsequent route is a little narrower, so
	// a route underneath shows as a colored fringe either side of the one above
	// it. This is what keeps two routes legible in a shared corridor: all casings
	// live in one pane below all colored strokes, so the fringe isn't covered.
	// A true perpendicular offset would need a zoom-reactive screen-space
	// transform and has no cross-provider primitive — see the design spec.
	const BASE_WEIGHT = 7;
	const MIN_WEIGHT = 4;
	// Bound the degraded path: a busy route can have dozens of arrivals in the
	// loaded window, but trying all of them serially would amplify an upstream
	// outage. Three candidates cover the immediate service without an unbounded
	// request chain.
	const MAX_TRIP_SHAPE_CANDIDATES = 3;
	// GTFS shapes are immutable for the lifetime of this layer. Cache successes
	// indefinitely and failures briefly, so redraws do not repeat healthy requests
	// or hammer an unhealthy upstream forever.
	const SHAPE_FAILURE_CACHE_MS = 30_000;

	// How often markers are redrawn between arrivals updates, so a vehicle that
	// goes quiet fades even when the arrivals themselves stop loading.
	const VEHICLE_REFRESH_MS = 30_000;

	/**
	 * What this layer has drawn, or is drawing, per route. `slot` is the route's
	 * place in the stacking order, kept for as long as it stays on the map: the
	 * live arrival order reshuffles, but a drawn line's width can't follow it.
	 * @typedef {{ slot: number, color: string | undefined, polylines: Object[], stopIds: string[], failed: boolean }} DrawnRoute
	 */
	/** @type {Map<string, DrawnRoute>} */
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const drawnRoutes = new Map();
	/** @type {Map<string, Object>} vehicle key -> its marker */
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const vehicleMarkers = new Map();
	// The content signature (see the $effect below) of the routes currently on the
	// map, so an update can be skipped when a new activeRoutes/routeColors identity
	// carries identical content.
	let lastSignature = null;
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const tripShapeCache = new Map();
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const routeShapeCache = new Map();
	// The route currently sitting in ROUTE_PANE.PROMOTED, so the promotion
	// effect can demote it before promoting a new one.
	let currentlyPromotedRouteId = null;

	function weightFor(slot) {
		return Math.max(MIN_WEIGHT, BASE_WEIGHT - slot);
	}

	function lowestFreeSlot() {
		const used = new Set(Array.from(drawnRoutes.values(), (drawn) => drawn.slot));
		let slot = 0;
		while (used.has(slot)) slot++;
		return slot;
	}

	function cachedShapeRequest(cache, key, load) {
		const cached = cache.get(key);
		if (cached && cached.expiresAt > Date.now()) return cached.promise;

		const entry = { expiresAt: Number.POSITIVE_INFINITY, promise: null };
		entry.promise = load().catch((error) => {
			entry.expiresAt = Date.now() + SHAPE_FAILURE_CACHE_MS;
			throw error;
		});
		cache.set(key, entry);
		return entry.promise;
	}

	function fetchTripShape(candidate) {
		const cacheKey = `${candidate.id}@${candidate.serviceDate ?? ''}`;
		return cachedShapeRequest(tripShapeCache, cacheKey, async () => {
			// includeStatus=false: the endpoint defaults it to true, and we need only
			// the shape id and the stop times. serviceDate disambiguates trips on OBA
			// deployments that reuse a trip id across service days.
			// local to this function
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			const query = new URLSearchParams({ includeStatus: 'false' });
			if (candidate.serviceDate != null) query.set('serviceDate', String(candidate.serviceDate));
			const tripResponse = await fetch(
				`/api/oba/trip-details/${encodeURIComponent(candidate.id)}?${query}`
			);
			if (!tripResponse.ok) {
				throw new Error(`trip-details ${tripResponse.status} for trip ${candidate.id}`);
			}
			const tripData = await tripResponse.json();

			const entry = tripData?.data?.entry;
			const tripRef = tripData?.data?.references?.trips?.find((trip) => trip.id === candidate.id);
			// Most OBA servers put the trip in references; tolerate servers that put
			// the expanded object directly on the entry instead.
			const shapeId = tripRef?.shapeId ?? entry?.trip?.shapeId ?? entry?.shapeId;
			if (!shapeId) {
				throw new Error(`no shapeId for trip ${candidate.id}`);
			}

			const shapeResponse = await fetch(`/api/oba/shape/${encodeURIComponent(shapeId)}`);
			if (!shapeResponse.ok) {
				throw new Error(`shape ${shapeResponse.status} for shape ${shapeId}`);
			}
			const shapeData = await shapeResponse.json();
			const points = shapeData?.data?.entry?.points;
			if (!points) throw new Error(`shape ${shapeId} contains no points`);

			const stopIds = (entry?.schedule?.stopTimes ?? [])
				.map((stopTime) => stopTime.stopId)
				.filter(Boolean);

			return { points, stopIds, tripId: candidate.id, shapeId };
		});
	}

	function fetchRouteFallback(route) {
		return cachedShapeRequest(routeShapeCache, route.id, async () => {
			const response = await fetch(`/api/oba/stops-for-route/${encodeURIComponent(route.id)}`);
			if (!response.ok) {
				throw new Error(`stops-for-route ${response.status} for route ${route.id}`);
			}
			const data = await response.json();
			const stopIds = (data?.data?.references?.stops ?? []).map((stop) => stop.id).filter(Boolean);
			// local to this function
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			const seenPoints = new Set();
			const shapes = (data?.data?.entry?.polylines ?? [])
				.map((polyline) => polyline?.points)
				.filter((points) => {
					if (!points || seenPoints.has(points)) return false;
					seenPoints.add(points);
					return true;
				})
				.map((points) => ({ points, stopIds }));

			if (shapes.length === 0) {
				throw new Error(`stops-for-route returned no points for route ${route.id}`);
			}
			return shapes;
		});
	}

	async function fetchRouteShapes(route) {
		const candidates = (
			route.tripCandidates?.length
				? route.tripCandidates
				: route.tripId
					? [{ id: route.tripId }]
					: []
		).slice(0, MAX_TRIP_SHAPE_CANDIDATES);
		const failures = [];

		// A single malformed or stale arrival must not remove the route. Try the
		// remaining boardable trips for the same route in arrival order first, so
		// the successful shape still represents a direction the rider can board.
		for (const candidate of candidates) {
			try {
				const shape = await fetchTripShape(candidate);
				if (failures.length > 0) {
					console.warn('StopRoutesLayer: using alternate trip shape', {
						routeId: route.id,
						tripId: shape.tripId,
						shapeId: shape.shapeId,
						failedTripIds: candidates
							.slice(0, failures.length)
							.map((failedCandidate) => failedCandidate.id),
						failures
					});
				}
				return [shape];
			} catch (error) {
				failures.push(error);
			}
		}

		// Last-resort degraded view: route-level geometry may include more than one
		// direction, but is preferable to showing a live vehicle with no line at
		// all. SearchPane already uses this endpoint for its route overview.
		let shapes;
		try {
			shapes = await fetchRouteFallback(route);
		} catch (error) {
			throw new AggregateError([...failures, error], `no usable shape for route ${route.id}`);
		}

		console.warn('StopRoutesLayer: using route-level shape fallback', {
			routeId: route.id,
			tripIds: candidates.map((candidate) => candidate.id),
			failures
		});
		return shapes;
	}

	let notificationId = null;

	/**
	 * Brings the map in line with `routes`, touching only the ones that changed.
	 * Routes come and go as arrivals roll over, and opening an arrival can add one,
	 * so redrawing them all would flash every line for one that moved.
	 */
	async function syncRoutes(routes, colors) {
		notifications.dismiss(notificationId);

		const wanted = new Map(routes.map((route) => [route.id, colors.get(route.id)?.line]));
		for (const [routeId, drawn] of drawnRoutes) {
			// A route that failed gets another try whenever the set changes.
			if (drawn.failed || isWiped(drawn) || !wanted.has(routeId)) {
				removeRoute(routeId);
			} else if (wanted.get(routeId) !== drawn.color) {
				drawn.color = wanted.get(routeId);
				recolor(drawn);
			}
		}
		// Straight away, not once new shapes arrive: a leftover ring lies about which
		// routes are drawn, while a missing one just looks momentary.
		publishStopIds();

		const added = routes
			.filter((route) => !drawnRoutes.has(route.id))
			.map((route) => {
				const drawn = {
					slot: lowestFreeSlot(),
					color: wanted.get(route.id),
					polylines: [],
					stopIds: [],
					failed: false
				};
				drawnRoutes.set(route.id, drawn);
				return { route, drawn };
			});
		await Promise.all(added.map(({ route, drawn }) => drawRoute(route, drawn)));

		// Only for routes still wanted: a stop closed meanwhile has nothing to report.
		if (added.some(({ route, drawn }) => drawn.failed && drawnRoutes.get(route.id) === drawn)) {
			notificationId = notifyPartialRouteShape();
		}
	}

	async function drawRoute(route, drawn) {
		// False once the route has been removed, or removed and drawn again.
		const isCurrent = () => drawnRoutes.get(route.id) === drawn;

		let shapes;
		try {
			shapes = await fetchRouteShapes(route);
		} catch (error) {
			// Exhausting every trip plus the route-level fallback degrades only
			// this route; neighboring routes still draw.
			console.error('StopRoutesLayer: could not load shape', route.id, error);
			drawn.failed = true;
			return;
		}
		if (!isCurrent()) return;

		const isPromoted = promotedRouteId != null && route.id === promotedRouteId;
		const color = drawn.color;
		const polylines = [];
		for (const shape of shapes) {
			let polyline = null;
			try {
				polyline = await mapProvider.createPolyline(shape.points, {
					color,
					casing: true,
					weight: weightFor(drawn.slot),
					pane: isPromoted ? ROUTE_PANE.PROMOTED : ROUTE_PANE.LINE,
					casingPane: ROUTE_PANE.CASING
				});
			} catch (error) {
				console.error('StopRoutesLayer: could not create polyline', route.id, error);
				continue;
			}

			if (!isCurrent()) {
				// Google creates polylines asynchronously. If the route was dropped
				// meanwhile, remove every segment this call attached before returning.
				if (polyline) mapProvider.removePolyline(polyline);
				for (const created of polylines) mapProvider.removePolyline(created);
				return;
			}
			if (!polyline) {
				console.error('StopRoutesLayer: could not create polyline', route.id);
				continue;
			}
			polylines.push(polyline);
		}

		if (polylines.length === 0) {
			drawn.failed = true;
			return;
		}

		drawn.polylines = polylines;
		drawn.stopIds = shapes.flatMap((shape) => shape.stopIds);
		// The theme can change while Google is still creating the lines.
		if (drawn.color !== color) recolor(drawn);
		if (isPromoted) currentlyPromotedRouteId = route.id;

		// Reveal only this route: its neighbors may already be drawn, and
		// re-animating them on every resolution would look like a glitch.
		mapProvider.revealPolylines({ only: polylines, duration: 0.8 });
		// Lines are added in the order their shapes load, which is not their
		// stacking order.
		reassertLinePaintOrder();
		publishStopIds();
	}

	// Loading a route from search clears every line on the map, this layer's
	// included. If that load fails, the stop is still open and needs them back.
	function isWiped({ polylines }) {
		return polylines.some((polyline) => !mapProvider.hasPolyline(polyline));
	}

	function recolor({ polylines, color }) {
		for (const polyline of polylines) mapProvider.setPolylineColor(polyline, color);
	}

	function removeRoute(routeId) {
		for (const polyline of drawnRoutes.get(routeId)?.polylines ?? []) {
			mapProvider.removePolyline(polyline);
		}
		drawnRoutes.delete(routeId);
		if (currentlyPromotedRouteId === routeId) currentlyPromotedRouteId = null;
	}

	/** A stop on several routes takes the color of the one lowest in the stack. */
	function publishStopIds() {
		// local to this function
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const next = new Map();
		for (const { stopIds, color } of inSlotOrder().reverse()) {
			for (const stopId of stopIds) next.set(stopId, color);
		}
		routeStopIds = next;
	}

	function inSlotOrder() {
		return Array.from(drawnRoutes.values()).sort((a, b) => a.slot - b.slot);
	}

	// Self-scoped: this must remove only what THIS layer drew, never the whole map.
	// A map-wide clearAllPolylines()/clearVehicleMarkers() here would also wipe a
	// route SearchPane just drew on top of an open stop sheet (see MapExperience's
	// handleRouteSelected, which closes the sheet — and therefore unmounts this
	// layer — *after* SearchPane has already drawn the newly selected route).
	function teardown() {
		notifications.dismiss(notificationId);
		// mapProvider can be null: a cold deep-link whose arrivals land before
		// initMap() resolves mounts this layer with no provider yet.
		if (!mapProvider) return;
		for (const routeId of [...drawnRoutes.keys()]) removeRoute(routeId);
		for (const marker of vehicleMarkers.values()) mapProvider.removeVehicleMarker(marker);
		vehicleMarkers.clear();
	}

	// Keeps the widest line backmost and the narrowest frontmost. Lines join their
	// pane in the order they load, and setPolylineLayer's OSM implementation
	// re-adds a demoted line in front of the rest; either way the widest one could
	// end up covering its narrower neighbors, hiding the fringe the widths exist to
	// keep visible. Ascending, so the last call — the narrowest line — wins.
	// bringToFront is a Leaflet Path method; other providers don't have it.
	// The promoted route has a pane of its own above these, so it's left out.
	function reassertLinePaintOrder() {
		const promoted = drawnRoutes.get(currentlyPromotedRouteId);
		for (const drawn of inSlotOrder()) {
			if (drawn === promoted) continue;
			for (const polyline of drawn.polylines) polyline.bringToFront?.();
		}
	}

	function syncVehicles() {
		if (!mapProvider) return;

		const listed = new Set(vehicles.map((vehicle) => vehicle.key));
		for (const [key, marker] of vehicleMarkers) {
			if (listed.has(key)) continue;
			mapProvider.removeVehicleMarker(marker);
			vehicleMarkers.delete(key);
		}

		for (const vehicle of vehicles) {
			const args = [
				vehicle.status,
				vehicle.trip,
				vehicle.routeType,
				isHighlighted(vehicle),
				routeColors.get(vehicle.routeId)?.line
			];
			// One bad vehicle must not cost the rider the rest.
			try {
				const marker = vehicleMarkers.get(vehicle.key);
				// Not if something cleared the whole map (see isWiped): draw it again
				// rather than move a detached marker.
				if (marker && mapProvider.hasVehicleMarker(marker)) {
					mapProvider.updateVehicleMarker(marker, ...args);
				} else {
					const added = mapProvider.addVehicleMarker(...args);
					if (added) vehicleMarkers.set(vehicle.key, added);
				}
			} catch (error) {
				console.error('StopRoutesLayer: could not draw vehicle', vehicle.key, error);
			}
		}
	}

	function isHighlighted(vehicle) {
		return (
			highlightedTripId != null &&
			vehicle.tripIds.includes(highlightedTripId) &&
			(!highlightedVehicleId || vehicle.key === highlightedVehicleId)
		);
	}

	// Tracks only activeRoutes and routeColors, which define what needs to be on
	// the map. promotedRouteId is read further in, but must not become a
	// dependency: expanding a trip only moves a line between panes, which the
	// promotion effect below handles.
	$effect(() => {
		const routes = activeRoutes;
		const colors = routeColors;

		// Keyed on content, not on identity. StopPane polls arrivals every ~30s, and
		// MapExperience's $derived recomputes activeRoutes and routeColors from
		// scratch each time, handing this effect a brand-new array and Map even when
		// nothing changed.
		//
		// Sorted deliberately: activeRoutes is ordered soonest-arrival-first and
		// genuinely reshuffles as predictions update, which changes nothing drawn.
		//
		// Candidate trips don't take part. Polling naturally adds and removes them
		// every 30s, and the line already drawn for the route remains valid.
		const signature = routes
			.map((route) => `${route.id}:${colors.get(route.id)?.line ?? ''}`)
			.sort()
			.join('|');

		if (!mapProvider) return;
		const wiped = untrack(() => [...drawnRoutes.values()].some(isWiped));
		if (signature === lastSignature && !wiped) return;
		lastSignature = signature;

		untrack(() => {
			syncRoutes(routes, colors).catch((error) => {
				console.error('StopRoutesLayer: syncRoutes failed', error);
			});
		});
	});

	// Expanding a trip raises its route above the others. No redraw, no request.
	$effect(() => {
		const promoted = promotedRouteId;

		untrack(() => {
			if (!mapProvider || promoted === currentlyPromotedRouteId) return;

			// Either route may have nothing drawn: its shape may still be loading, or
			// have failed. drawRoute picks the right pane for one that lands later.
			for (const polyline of drawnRoutes.get(currentlyPromotedRouteId)?.polylines ?? []) {
				mapProvider.setPolylineLayer(polyline, ROUTE_PANE.LINE);
			}
			for (const polyline of drawnRoutes.get(promoted)?.polylines ?? []) {
				mapProvider.setPolylineLayer(polyline, ROUTE_PANE.PROMOTED);
			}

			currentlyPromotedRouteId = promoted;
			reassertLinePaintOrder();
		});
	});

	// Names what it follows: the providers keep reactive state of their own, which
	// must not decide when this runs.
	$effect(() => {
		void [mapProvider, vehicles, routeColors, highlightedTripId, highlightedVehicleId];
		untrack(syncVehicles);
	});

	$effect(() => {
		const intervalId = setInterval(syncVehicles, VEHICLE_REFRESH_MS);
		return () => clearInterval(intervalId);
	});

	onDestroy(() => {
		teardown();
		tripShapeCache.clear();
		routeShapeCache.clear();
	});
</script>
