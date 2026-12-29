<!-- eslint-disable svelte/block-lang -->
<!--
    @component
    Draws the routes a rider can actually board from the selected stop, plus the
    live vehicles feeding those arrivals.

    Deliberately narrower than RouteMap, which draws a single trip's shape and
    clears the map first. This layer draws one shape per *route* in the arrivals
    list and owns its own teardown, so a stop selection and a trip expansion can
    coexist.

    Routes that share a street run side by side along it (see routeLanes.ts).

    @prop {Object} mapProvider
    @prop {ActiveRoute[]} activeRoutes - soonest arrival first
    @prop {Map<string, RouteColors>} routeColors
    @prop {string|null} promotedRouteId - the expanded arrival's route, drawn wider, on top,
        with the others faded
    @prop {StopVehicle[]} vehicles - the buses behind the listed arrivals (see stopVehicles.ts)
    @prop {string|null} highlightedTripId - the expanded arrival's trip; its vehicle glows
    @prop {string|null} highlightedVehicleId - the expanded arrival's vehicle, if it has one
    @prop {string|null} pointedVehicleKey - the vehicle whose arrival the rider is pointing at
    @prop {string|null} pointedRouteId - the route the rider is pointing at, here or in the
        arrivals list, drawn wider and over its neighbors
    @prop {string|null} cardVehicleKey - the vehicle whose card is open
    @prop {(vehicle: StopVehicle) => void} onVehicleSelect
    @prop {(key: string|null) => void} onVehiclePoint
    @prop {(routeId: string|null) => void} onRoutePoint - the rider is pointing at this route's line
    @prop {() => void} onCardClose - the rider closed the card, or its vehicle has gone
    @prop {() => Object} getCardPadding - the part of the map covered by panels
    @prop {Map<string,string>} routeStopIds - bindable out: stop id -> ring-dot color
-->
<script>
	import { onDestroy, untrack } from 'svelte';
	import PolylineUtil from 'polyline-encoded';
	// From the provider-neutral module, NOT from a provider: importing either
	// provider here would pull its whole map stack into the bundle regardless of
	// which one PUBLIC_OBA_MAP_PROVIDER selects.
	import { ROUTE_PANE } from '$lib/mapPanes.js';
	import {
		FADED_OPACITY,
		OPENED_EXTRA_WEIGHT,
		POINTED_EXTRA_WEIGHT,
		lanePath,
		lanesNeedRedraw,
		laneStyle,
		layOutLanes
	} from '$lib/routeLanes';
	import { notifyRouteLinesFailed } from '$lib/routeNotifications';
	import { notifications } from '$stores/notificationStore';

	let {
		mapProvider,
		activeRoutes = [],
		routeColors = new Map(),
		vehicles = [],
		promotedRouteId = null,
		highlightedTripId = null,
		highlightedVehicleId = null,
		pointedVehicleKey = null,
		pointedRouteId = null,
		cardVehicleKey = null,
		onVehicleSelect = null,
		onVehiclePoint = null,
		onRoutePoint = null,
		onCardClose = null,
		getCardPadding = null,
		routeStopIds = $bindable(new Map())
	} = $props();

	// Bound the degraded path: a busy route can have dozens of arrivals in the
	// loaded window, but trying all of them serially would amplify an upstream
	// outage. Three candidates cover the immediate service without an unbounded
	// request chain.
	const MAX_TRIP_SHAPE_CANDIDATES = 3;
	// GTFS shapes are immutable for the lifetime of this layer. Cache successes
	// indefinitely and failures briefly, so redraws do not repeat healthy requests
	// or hammer an unhealthy upstream forever.
	const SHAPE_FAILURE_CACHE_MS = 30_000;
	// A failed route gets one more try, once its failures have left the cache.
	const RETRY_DELAY_MS = SHAPE_FAILURE_CACHE_MS;
	// OneBusAway servers turn away an app that asks for much at once.
	const MAX_ROUTES_AT_ONCE = 2;
	// What our API answers when the OneBusAway server refuses it or is down.
	const UPSTREAM_REFUSED = 502;

	// How often markers are redrawn between arrivals updates, so a vehicle that
	// goes quiet fades even when the arrivals themselves stop loading.
	const VEHICLE_REFRESH_MS = 30_000;

	/**
	 * What this layer has drawn, or is drawing, per route. `paths` holds the true
	 * path of each of its polylines, which are drawn to one side of it.
	 * @typedef {{ color: string | undefined, polylines: Object[], paths: import('$lib/routeLanes').LatLng[][], stopIds: string[], failed: boolean }} DrawnRoute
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
	// The route drawn as the one pointed at, wherever the rider is pointing.
	let currentlyPointedRouteId = null;
	// The line under the pointer. One route can have several.
	/** @type {{ routeId: string } | null} */
	let lineUnderPointer = null;
	// The key of the vehicle under the pointer.
	let vehicleUnderPointer = null;
	// Whether the last pointer used was a finger. The maps don't all say, and one device
	// can have both a touchscreen and a mouse.
	let isTouching = false;
	/** @type {Map<string, import('$lib/routeLanes').Lane[]>} route id -> the lane of each polyline */
	let lanes = new Map();
	// The zoom the lanes were last drawn at.
	let lanesZoom = null;

	/** An error that remembers the response's status. */
	const responseError = (what, { status }) =>
		Object.assign(new Error(`${what}: ${status}`), { status });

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

	/** So that a retry asks again, even about a route that failed only just before it. */
	function forgetFailures() {
		for (const cache of [tripShapeCache, routeShapeCache]) {
			for (const [key, { expiresAt }] of cache) {
				if (Number.isFinite(expiresAt)) cache.delete(key);
			}
		}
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
				throw responseError(`trip-details for trip ${candidate.id}`, tripResponse);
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
				throw responseError(`shape ${shapeId}`, shapeResponse);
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
				throw responseError(`stops-for-route for route ${route.id}`, response);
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

	async function fetchRouteShapes(route, drawn, isRetry) {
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
			// The rider has moved on, so there's nothing left to look for.
			if (!isCurrent(route, drawn)) return [];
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
				// Asking a struggling server for more only makes it refuse more. The retry
				// does go on, in case it's only this trip that the server can't answer.
				if (error.status === UPSTREAM_REFUSED && !isRetry) throw error;
				failures.push(error);
			}
		}

		// Last-resort degraded view: route-level geometry may include more than one
		// direction, but is preferable to showing a live vehicle with no line at
		// all. SearchPane already uses this endpoint for its route overview.
		if (!isCurrent(route, drawn)) return [];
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
	/** Set while failed routes wait for their retry. */
	let retryTimer = null;

	/**
	 * Brings the map in line with `routes`, touching only the ones that changed.
	 * Routes come and go as arrivals roll over, and opening an arrival can add one,
	 * so redrawing them all would flash every line for one that moved.
	 */
	async function syncRoutes(routes, colors) {
		notifications.dismiss(notificationId);

		const wanted = new Map(routes.map((route) => [route.id, colors.get(route.id)?.line]));
		let removed = false;
		for (const [routeId, drawn] of drawnRoutes) {
			// A route whose retry failed too gets another try whenever the set changes.
			// One still waiting for its retry keeps it, or a set that changes often
			// would put that off for good.
			if ((drawn.failed && retryTimer === null) || isWiped(drawn) || !wanted.has(routeId)) {
				removeRoute(routeId);
				removed = true;
			} else if (wanted.get(routeId) !== drawn.color) {
				drawn.color = wanted.get(routeId);
				recolor(drawn);
			}
		}
		// New routes are laid out as their shapes arrive.
		if (removed) layOut();
		// Straight away, not once new shapes arrive: a leftover ring lies about which
		// routes are drawn, while a missing one just looks momentary.
		publishStopIds();

		const added = routes
			.filter((route) => !drawnRoutes.has(route.id))
			.map((route) => {
				const drawn = {
					color: wanted.get(route.id),
					polylines: [],
					paths: [],
					stopIds: [],
					failed: false
				};
				drawnRoutes.set(route.id, drawn);
				return { route, drawn };
			});
		const failed = await drawRoutes(added);
		if (failed.length > 0) retryTimer ??= setTimeout(retryFailedRoutes, RETRY_DELAY_MS);
	}

	/** The rider hears of a missing line only if this doesn't bring it back. */
	async function retryFailedRoutes() {
		retryTimer = null;
		const retried = activeRoutes
			.map((route) => ({ route, drawn: drawnRoutes.get(route.id) }))
			.filter(({ drawn }) => drawn?.failed);
		for (const { drawn } of retried) drawn.failed = false;
		forgetFailures();

		const failed = await drawRoutes(retried, { isRetry: true });
		if (failed.length > 0) {
			notificationId = notifyRouteLinesFailed(failed.map(({ route }) => route.name));
		}
	}

	/**
	 * Draws a few routes at a time, in the order given.
	 * @returns {Promise<{ route: Object, drawn: DrawnRoute }[]>} those that failed
	 */
	async function drawRoutes(entries, { isRetry = false } = {}) {
		const waiting = [...entries];
		async function drawWaiting() {
			while (waiting.length > 0) {
				const { route, drawn } = waiting.shift();
				if (isCurrent(route, drawn)) await drawRoute(route, drawn, isRetry);
			}
		}
		await Promise.all(Array.from({ length: MAX_ROUTES_AT_ONCE }, drawWaiting));
		// Only routes still wanted: a stop closed meanwhile has nothing to report.
		return entries.filter(({ route, drawn }) => drawn.failed && isCurrent(route, drawn));
	}

	/** False once the route has been removed, or removed and drawn again. */
	const isCurrent = (route, drawn) => drawnRoutes.get(route.id) === drawn;

	async function drawRoute(route, drawn, isRetry) {
		let shapes;
		try {
			shapes = await fetchRouteShapes(route, drawn, isRetry);
		} catch (error) {
			// Exhausting every trip plus the route-level fallback degrades only
			// this route; neighboring routes still draw.
			console.error('StopRoutesLayer: could not load shape', route.id, error);
			drawn.failed = true;
			return;
		}
		if (!isCurrent(route, drawn)) return;

		const isPromoted = promotedRouteId != null && route.id === promotedRouteId;
		const color = drawn.color;
		const polylines = [];
		const paths = [];
		for (const shape of shapes) {
			let polyline = null;
			const line = { routeId: route.id };
			try {
				polyline = await mapProvider.createPolyline(shape.points, {
					color,
					lane: true,
					weight: laneStyle(mapProvider.getScaleZoom()).weight,
					pane: isPromoted ? ROUTE_PANE.PROMOTED : ROUTE_PANE.LINE,
					onPoint: (isPointedAt) => handleLinePoint(line, isPointedAt)
				});
			} catch (error) {
				console.error('StopRoutesLayer: could not create polyline', route.id, error);
				continue;
			}

			if (!isCurrent(route, drawn)) {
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
			paths.push(PolylineUtil.decode(shape.points).map(([lat, lng]) => ({ lat, lng })));
		}

		if (polylines.length === 0) {
			drawn.failed = true;
			return;
		}

		drawn.polylines = polylines;
		drawn.paths = paths;
		drawn.stopIds = shapes.flatMap((shape) => shape.stopIds);
		// The theme can change while Google is still creating the lines.
		if (drawn.color !== color) recolor(drawn);
		if (isPromoted) currentlyPromotedRouteId = route.id;

		layOut();

		// Reveal only this route: its neighbors may already be drawn, and
		// re-animating them on every resolution would look like a glitch.
		mapProvider.revealPolylines({ only: polylines, duration: 0.8 });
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
		// A line taken off the map never says that the pointer left it.
		if (lineUnderPointer?.routeId === routeId) handleLinePoint(lineUnderPointer, false);
	}

	function notePointerType({ pointerType }) {
		isTouching = pointerType === 'touch';
	}

	function handleLinePoint(line, isPointedAt) {
		// A tap would leave the route marked after the finger lifts.
		if (isPointedAt && isTouching) return;
		// The pointer may already be on another line by the time it leaves this one.
		if (!isPointedAt && lineUnderPointer !== line) return;
		lineUnderPointer = isPointedAt ? line : null;
		onRoutePoint?.(lineUnderPointer?.routeId ?? null);
	}

	function handleVehiclePoint(key, isPointedAt) {
		if (!isPointedAt && vehicleUnderPointer !== key) return;
		vehicleUnderPointer = isPointedAt ? key : null;
		onVehiclePoint?.(vehicleUnderPointer);
	}

	function removeVehicle(key) {
		mapProvider.removeVehicleMarker(vehicleMarkers.get(key));
		vehicleMarkers.delete(key);
		// Like a line, it never says that the pointer left it.
		handleVehiclePoint(key, false);
	}

	/**
	 * Gives every route its lane. Adding or removing one can move the others over
	 * wherever they share a street with it.
	 */
	function layOut() {
		lanes = layOutLanes(inLaneOrder().map(([id, { paths }]) => ({ id, paths })));
		drawLanes();
		stackLines();
	}

	function drawLanes() {
		lanesZoom = mapProvider.getScaleZoom();
		for (const routeId of drawnRoutes.keys()) drawLane(routeId);
	}

	/** Draws one route's lines, at the zoom the others were drawn at. */
	function drawLane(routeId) {
		const polylines = drawnRoutes.get(routeId)?.polylines ?? [];
		const { weight, spacing } = laneStyle(lanesZoom);
		// Nothing fades until the opened route has a line to stand out.
		const opened = drawnRoutes.get(currentlyPromotedRouteId)?.polylines.length
			? currentlyPromotedRouteId
			: null;
		const isOpened = routeId === opened;
		const isPointed = routeId === currentlyPointedRouteId;
		const extraWeight = isPointed ? POINTED_EXTRA_WEIGHT : isOpened ? OPENED_EXTRA_WEIGHT : 0;
		polylines.forEach((polyline, i) =>
			mapProvider.setLane(polyline, {
				path: lanePath(lanes.get(routeId)[i], spacing, lanesZoom),
				weight: weight + extraWeight,
				opacity: opened && !isOpened && !isPointed ? FADED_OPACITY : 1
			})
		);
	}

	/**
	 * A stop on several routes takes the color of the opened one, or else of the
	 * first in lane order.
	 */
	function publishStopIds() {
		// local to this function
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const next = new Map();
		const routes = inLaneOrder().reverse();
		const opened = drawnRoutes.get(currentlyPromotedRouteId);
		if (opened) routes.push([currentlyPromotedRouteId, opened]);
		for (const [, { stopIds, color }] of routes) {
			for (const stopId of stopIds) next.set(stopId, color);
		}
		routeStopIds = next;
	}

	// By id, because arrival order rolls over as buses leave, and would swap the
	// lines from side to side.
	function inLaneOrder() {
		return [...drawnRoutes].sort(([a], [b]) => (a < b ? -1 : 1));
	}

	// Self-scoped: this must remove only what THIS layer drew, never the whole map.
	// A map-wide clearAllPolylines()/clearVehicleMarkers() here would also wipe a
	// route SearchPane just drew on top of an open stop sheet (see MapExperience's
	// handleRouteSelected, which closes the sheet — and therefore unmounts this
	// layer — *after* SearchPane has already drawn the newly selected route).
	function teardown() {
		clearTimeout(retryTimer);
		notifications.dismiss(notificationId);
		// mapProvider can be null: a cold deep-link whose arrivals land before
		// initMap() resolves mounts this layer with no provider yet.
		if (!mapProvider) return;
		for (const routeId of [...drawnRoutes.keys()]) removeRoute(routeId);
		for (const key of [...vehicleMarkers.keys()]) removeVehicle(key);
		openCardKey = null;
	}

	// Lines still cross, and close up when zoomed out. Which is on top must not depend
	// on the order they loaded, or on which was opened last. The opened route has a
	// layer of its own above these, so it's left out. The one pointed at goes on top.
	function stackLines() {
		const isPointed = ([routeId]) => Number(routeId === currentlyPointedRouteId);
		mapProvider.stackPolylines(
			inLaneOrder()
				.filter(([routeId]) => routeId !== currentlyPromotedRouteId)
				.sort((a, b) => isPointed(a) - isPointed(b))
				.flatMap(([, { polylines }]) => polylines)
		);
	}

	// The vehicle whose card is on the map, so an arrivals update leaves it alone.
	let openCardKey = null;

	function syncCard() {
		if (!mapProvider) return;
		if (openCardKey && openCardKey !== cardVehicleKey) {
			const key = openCardKey;
			openCardKey = null;
			mapProvider.closeVehiclePopup(vehicleMarkers.get(key));
		}
		if (!cardVehicleKey || openCardKey) return;

		const key = cardVehicleKey;
		const marker = vehicleMarkers.get(key);
		if (!marker) {
			onCardClose?.();
			return;
		}
		openCardKey = key;
		mapProvider.openVehiclePopup(marker, {
			padding: getCardPadding?.(),
			// Runs however the card closes, including by syncCard itself.
			onClose: () => {
				if (openCardKey !== key) return;
				openCardKey = null;
				onCardClose?.();
			}
		});
	}

	function syncVehicles() {
		if (!mapProvider) return;

		const listed = new Set(vehicles.map((vehicle) => vehicle.key));
		for (const key of [...vehicleMarkers.keys()]) {
			if (listed.has(key)) continue;
			// syncCard reports it.
			if (openCardKey === key) openCardKey = null;
			removeVehicle(key);
		}

		const hasSelection = vehicles.some(isHighlighted);
		for (const vehicle of vehicles) {
			const args = [
				vehicle.status,
				vehicle.trip,
				vehicle.routeType,
				emphasisOf(vehicle, hasSelection),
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
					const added = mapProvider.addVehicleMarker(...args, {
						onSelect: () => onVehicleSelect?.(vehicles.find(({ key }) => key === vehicle.key)),
						onPoint: (isPointedAt) => handleVehiclePoint(vehicle.key, isPointedAt)
					});
					if (added) vehicleMarkers.set(vehicle.key, added);
				}
			} catch (error) {
				console.error('StopRoutesLayer: could not draw vehicle', vehicle.key, error);
			}
		}
	}

	function emphasisOf(vehicle, hasSelection) {
		if (isHighlighted(vehicle)) return 'selected';
		if (vehicle.key === pointedVehicleKey) return 'pointed';
		return hasSelection ? 'faded' : 'normal';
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
			drawLanes();
			stackLines();
			publishStopIds();
		});
	});

	// Only the two routes that change are drawn again, to keep up with the pointer.
	$effect(() => {
		const pointed = pointedRouteId;

		untrack(() => {
			if (!mapProvider || pointed === currentlyPointedRouteId) return;
			const previous = currentlyPointedRouteId;
			currentlyPointedRouteId = pointed;
			drawLane(previous);
			drawLane(pointed);
			stackLines();
		});
	});

	// Lanes are a set number of pixels apart, so each zoom has its own.
	$effect(() => {
		if (!mapProvider) return;
		return mapProvider.onZoomChange(() => {
			if (lanesNeedRedraw(lanesZoom, mapProvider.getScaleZoom())) drawLanes();
		});
	});

	// Names what it follows: the providers keep reactive state of their own, which
	// must not decide when this runs.
	$effect(() => {
		void [mapProvider, vehicles, routeColors, highlightedTripId, highlightedVehicleId];
		void pointedVehicleKey;
		untrack(syncVehicles);
	});

	// After the vehicles, so a card has its marker to open on.
	$effect(() => {
		void [mapProvider, vehicles, cardVehicleKey];
		untrack(syncCard);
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

<!-- Before the map hears of it, or stops it from getting here. -->
<svelte:window onpointerdowncapture={notePointerType} onpointermovecapture={notePointerType} />
