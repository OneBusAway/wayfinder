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
    @prop {string|null} highlightedTripId - the expanded arrival's trip; its vehicle glows
    @prop {Map<string,string>} routeStopIds - bindable out: stop id -> ring-dot color
-->
<script>
	import { onDestroy, untrack } from 'svelte';
	import {
		fetchAndUpdateVehiclesForRoutes,
		removeVehicleMarkersForRoutes
	} from '$lib/vehicleUtils.js';
	// From the provider-neutral module, NOT from a provider: importing either
	// provider here would pull its whole map stack into the bundle regardless of
	// which one PUBLIC_OBA_MAP_PROVIDER selects.
	import { ROUTE_PANE } from '$lib/mapPanes.js';
	import { decodeRoutePolyline, calculateRouteProgress } from '$lib/mathUtils';
	import { notifyPartialRouteShape } from '$lib/routeNotifications';
	import { notifications } from '$stores/notificationStore';

	let {
		mapProvider,
		activeRoutes = [],
		routeColors = new Map(),
		promotedRouteId = null,
		highlightedTripId = null,
		progressTripId = null,
		progressServiceDate = null,
		trackingLocation = null,
		trackingStatus = 'idle',
		trackingSession = 0,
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

	let vehicleIntervalId = null;
	// Kept separately from polylinesByRouteId because vehicle polling starts for
	// every active route, including a route whose shape ultimately cannot draw.
	// Teardown must still remove that route's vehicle markers.
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	let polledRouteIds = new Set();
	// Forces an immediate vehicle refresh (see fetchAndUpdateVehiclesForRoutes)
	// rather than waiting up to 30s for the next scheduled poll. Set once the
	// poll started by the main redraw effect below resolves; read by the
	// promotion effect so expanding a trip moves the amber glow right away.
	let vehicleTick = null;
	// Incremented per load so a superseded selection's in-flight fetches bail out
	// instead of drawing over the newer one.
	let loadToken = 0;
	// The content signature (see the $effect below) that produced the routes
	// currently on the map, so a redraw can be skipped when a new
	// activeRoutes/routeColors identity carries identical content.
	let lastSignature = null;
	// routeId -> the polylines drawn for it, so the promotion effect below can
	// re-pane a route without re-fetching or re-creating anything. A route-level
	// fallback can contain multiple shape segments, hence the array value. Named
	// distinctly from drawRoutes' local `drawnPolylines` paint-order array
	// below, which tracks something else (resolution order, for
	// bringToFront). Populated as each route's shape resolves in drawRoutes;
	// cleared in teardown().
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	let polylinesByRouteId = new Map();
	// routeId -> the index it drew at (see weightFor), so the promotion
	// effect below can restore LINE-pane paint order after a demote without
	// re-deriving it from the live activeRoutes prop — which can reorder
	// (soonest-arrival-first) without a redraw, per the main effect's
	// signature-dedup comment below, and so would no longer match the order
	// the polylines were actually drawn/weighted in. Populated alongside
	// polylinesByRouteId in drawRoutes; cleared in teardown().
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	let routeDrawIndex = new Map();
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const tripShapeCache = new Map();
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const routeShapeCache = new Map();
	// The route currently sitting in ROUTE_PANE.PROMOTED, so the promotion
	// effect can demote it before promoting a new one. Reset in teardown()
	// since a redraw discards every polyline, promoted or not.
	let currentlyPromotedRouteId = null;

	function weightFor(index) {
		return Math.max(MIN_WEIGHT, BASE_WEIGHT - index);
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
			const shapeRouteId = tripRef?.routeId ?? entry?.trip?.routeId ?? null;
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

			return { points, stopIds, tripId: candidate.id, shapeId, routeId: shapeRouteId };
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
	let isMounted = true;
	/** @type {Array<{lat: number, lng: number}>} */
	let progressRoutePoints = $state([]);
	let previousRouteProgress = null;
	let previousTrackingSession = 0;
	let progressLoadToken = 0;

	async function drawRoutes(routes, colors, token) {
		if (token !== loadToken) return;

		// Publish immediately rather than waiting for the first shape to
		// resolve (or, if every fetch fails, never). Between teardown and the
		// first resolution this briefly leaves dots un-ringed rather than
		// still ringed for the *previous* stop's routes — a stale ring lies
		// about which stop is selected, an absent one just looks momentary.
		routeStopIds = new Map();

		// Accumulated outside the map closure so concurrent resolutions merge
		// into one shared map instead of each mapper invocation racing to publish
		// its own partial snapshot over the others.
		// local to this function
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const nextStopIds = new Map();
		// Which route index currently claims each stop, so a shared stop is
		// decided by index priority (soonest-arrival-first) rather than by
		// whichever shape happens to resolve first over the network.
		// local to this function
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const stopClaimIndex = new Map();
		// Polylines drawn so far this call, so paint order can be restored to
		// index order after every resolution — Leaflet/Google paint in the
		// order createPolyline resolved, which is shape-fetch race order, not
		// activeRoutes order.
		const drawnPolylines = [];
		let attemptedRoutes = 0;
		let drawnRoutes = 0;

		await Promise.all(
			routes.map(async (route, index) => {
				const color = colors.get(route.id)?.line;
				let shapes;
				try {
					shapes = await fetchRouteShapes(route);
				} catch (error) {
					// Exhausting every trip plus the route-level fallback degrades only
					// this route; neighboring routes still draw.
					console.error('StopRoutesLayer: could not load shape', route.id, error);
					attemptedRoutes++;
					return;
				}
				if (token !== loadToken) return;

				attemptedRoutes++;

				// untrack: this read happens after an await, so Svelte would not treat
				// it as an effect dependency anyway — but reading it explicitly through
				// untrack makes that non-dependency intentional rather than incidental,
				// so a future refactor that moves this above the await doesn't silently
				// turn trip-expansion into a full redraw.
				const promoted = untrack(() => promotedRouteId);
				const isPromoted = promoted != null && route.id === promoted;
				const routePolylines = [];

				for (const shape of shapes) {
					let polyline = null;
					try {
						polyline = await mapProvider.createPolyline(shape.points, {
							color,
							casing: true,
							weight: weightFor(index),
							pane: isPromoted ? ROUTE_PANE.PROMOTED : ROUTE_PANE.LINE,
							casingPane: ROUTE_PANE.CASING
						});
					} catch (error) {
						console.error('StopRoutesLayer: could not create polyline', route.id, error);
						continue;
					}

					if (token !== loadToken) {
						// Google creates polylines asynchronously. If a newer stop wins
						// during a multi-segment fallback, remove every segment this stale
						// route attached before returning.
						if (polyline) mapProvider.removePolyline(polyline);
						for (const created of routePolylines) mapProvider.removePolyline(created);
						return;
					}
					if (!polyline) {
						console.error('StopRoutesLayer: could not create polyline', route.id);
						continue;
					}

					routePolylines.push(polyline);
					drawnPolylines.push({ index, polyline });
				}

				if (routePolylines.length === 0) return;

				drawnRoutes++;

				// Retained so the promotion effect can re-pane this route later
				// without redrawing it. isPromoted was already decided above (from
				// the untracked promotedRouteId read at the top of this callback),
				// so the promotion effect's own idea of "currently promoted" starts
				// in sync with what was actually drawn.
				polylinesByRouteId.set(route.id, routePolylines);
				routeDrawIndex.set(route.id, index);
				if (isPromoted) currentlyPromotedRouteId = route.id;

				// Reveal only this route: its neighbors may already be drawn, and
				// re-animating them on every resolution would look like a glitch.
				mapProvider.revealPolylines({ only: routePolylines, duration: 0.8 });

				// Paint order is shape-fetch resolution order, not index order, so
				// re-assert index order after every resolution: the widest route
				// (lowest index) must stay backmost and the narrower ones (higher
				// index) frontmost, or the widest — if it happens to resolve last —
				// paints over the narrower ones entirely and the fringe described
				// above disappears. Calling bringToFront() ascending by index, last
				// call wins, puts the highest index frontmost. bringToFront is a
				// Leaflet Path method the OSM provider's polyline exposes directly;
				// it's a no-op on Google's polyline object, whose paint order already
				// comes from the pane's zIndex set at creation, so this line is
				// harmless there.
				drawnPolylines.sort((a, b) => a.index - b.index);
				for (const drawn of drawnPolylines) {
					drawn.polyline.bringToFront?.();
				}

				// A shared stop is claimed by index priority: only a lower index
				// (sooner-arriving route) may overwrite a stop already claimed by a
				// higher one, regardless of which of the two resolves first. Both
				// the mutation and the publish happen synchronously within this
				// resolved route's turn, so two routes resolving "at the same time"
				// (already-resolved microtasks) still apply one at a time rather than
				// clobbering each other's contribution.
				for (const shape of shapes) {
					for (const stopId of shape.stopIds) {
						const claimedIndex = stopClaimIndex.get(stopId);
						if (claimedIndex === undefined || index < claimedIndex) {
							nextStopIds.set(stopId, color);
							stopClaimIndex.set(stopId, index);
						}
					}
				}
				routeStopIds = new Map(nextStopIds);
			})
		);

		if (token !== loadToken || !isMounted) return;

		if (attemptedRoutes > 0 && drawnRoutes < attemptedRoutes) {
			notificationId = notifyPartialRouteShape();
		}
	}

	function stopVehiclePolling() {
		if (vehicleIntervalId) {
			clearInterval(vehicleIntervalId);
			vehicleIntervalId = null;
		}
		vehicleTick = null;
	}

	function teardown() {
		notifications.dismiss(notificationId);
		stopVehiclePolling();
		// mapProvider can be null: a cold deep-link whose arrivals land before
		// initMap() resolves mounts this layer with no provider yet, and
		// onDestroy calls teardown() unconditionally.
		//
		// Self-scoped: this must remove only what THIS layer drew, never the
		// whole map. A map-wide clearAllPolylines()/clearVehicleMarkers() here
		// would also wipe a route SearchPane just drew on top of an open stop
		// sheet (see MapExperience's handleRouteSelected, which closes the
		// sheet — and therefore unmounts this layer — *after* SearchPane has
		// already drawn the newly selected route). polylinesByRouteId's keys
		// are exactly the route ids this layer drew as of the last completed
		// drawRoutes() call: on a signature-change redraw this runs before the
		// new drawRoutes() starts, so it still reflects the *previous* draw,
		// which is what needs clearing.
		if (mapProvider) {
			for (const polylines of polylinesByRouteId.values()) {
				for (const polyline of polylines) mapProvider.removePolyline(polyline);
			}
			// Snapshot the union: a failed route can have vehicle markers despite
			// having no entry in polylinesByRouteId.
			removeVehicleMarkersForRoutes(
				Array.from(new Set([...polylinesByRouteId.keys(), ...polledRouteIds])),
				mapProvider
			);
		}
		// promotion effect's own bookkeeping must be reset here too, or it would
		// try to re-pane a polyline that no longer exists.
		polylinesByRouteId.clear();
		polledRouteIds.clear();
		routeDrawIndex.clear();
		currentlyPromotedRouteId = null;
	}

	// Restores drawRoutes' widest-backmost / narrowest-frontmost LINE-pane
	// order after a promote/demote pass. setPolylineLayer's OSM
	// implementation detaches and re-adds the polyline's <path>, which
	// appends it to the end of the pane's SVG container regardless of index
	// — so a demoted route (e.g. the widest one in a shared corridor) would
	// otherwise land frontmost and paint over its narrower neighbor,
	// hiding the fringe drawRoutes' stacking order exists to keep visible.
	// Same mechanism drawRoutes itself uses (see its bringToFront comment
	// above): call bringToFront() ascending by index so the last call —
	// the highest index, narrowest route — wins and ends up frontmost.
	// Excludes whichever route currently sits in ROUTE_PANE.PROMOTED: it
	// lives in a separate pane above LINE and isn't part of this ordering.
	function reassertLinePaintOrder() {
		const nonPromoted = [];
		for (const [routeId, index] of routeDrawIndex) {
			if (routeId === currentlyPromotedRouteId) continue;
			const polylines = polylinesByRouteId.get(routeId) ?? [];
			for (const polyline of polylines) nonPromoted.push({ index, polyline });
		}
		nonPromoted.sort((a, b) => a.index - b.index);
		for (const { polyline } of nonPromoted) {
			polyline.bringToFront?.();
		}
	}

	// Tracks only activeRoutes and routeColors: those two are what define which
	// routes and colors need to be on the map, so only they should tear down and
	// redraw everything. promotedRouteId and highlightedTripId are consumed here
	// too (to pick the promoted pane and to seed the vehicle poll's highlight),
	// but neither is allowed to become a dependency:
	//  - promotedRouteId is read inside drawRoutes' per-route callback, after an
	//    `await` — Svelte only tracks reads that happen synchronously within the
	//    effect's own call stack, and an async function's continuation after its
	//    first await runs in a later microtask, outside that stack. So this read
	//    is naturally untracked; it's wrapped in untrack() anyway so that stays
	//    true even if the code is later reordered above the await.
	//  - highlightedTripId is passed down as a getter closure (see
	//    fetchAndUpdateVehiclesForRoutes' `highlightedTripId` option), not read
	//    directly here, so defining the closure doesn't itself read the prop —
	//    only *calling* it later would. It's still wrapped in untrack() for the
	//    same defensive reason as promotedRouteId above: so a future refactor
	//    that calls the getter synchronously, inside this effect, doesn't
	//    silently start tracking it.
	// Net effect: expanding a trip (which only changes promotedRouteId /
	// highlightedTripId) does not re-fire this effect, does not tear down and
	// redraw every polyline, and does not restart the vehicle poll — exactly the
	// "no flash on expand" requirement. Moving the promoted pane and the
	// highlight glow in response to those two props is instead handled by the
	// second, narrowly-scoped $effect below.
	$effect(() => {
		const routes = activeRoutes;
		const colors = routeColors;

		// Redraw is keyed on a content signature, not on activeRoutes/routeColors
		// identity. StopPane polls arrivals every ~30s, and MapExperience's
		// $derived recomputes activeRoutesFromArrivals/assignRouteColors from
		// scratch on every poll, handing this effect a brand-new array and a
		// brand-new Map even when nothing actually changed. Keying on identity
		// tore down and redrew everything — every polyline and casing, every
		// vehicle marker (restarting animateMarker's position interpolation from
		// scratch), 2x the shape/vehicle requests, and a replayed 0.8s draw
		// animation — every 30 seconds. A signature built from route ids and
		// their resolved line colors catches actual changes while ignoring
		// re-allocation noise.
		//
		// Sorted deliberately: activeRoutes is ordered soonest-arrival-first and
		// genuinely reshuffles as predictions update, so an order-sensitive
		// signature would still redraw on every reshuffle even when the route
		// set and colors are unchanged. The cost is that stroke weights (which
		// come from index/order — see weightFor) reflect whichever order was
		// current at the *first* draw of this route set, not the live
		// soonest-first order; that's a far smaller price than refetching and
		// re-animating every 30 seconds.
		// Candidate trips deliberately do not participate in this signature.
		// Arrival polling naturally adds/removes candidates every 30s; the drawn
		// route remains valid, so rebuilding it would flash the line and restart
		// vehicle polling for no user-visible benefit.
		const signature = routes
			.map((route) => `${route.id}:${colors.get(route.id)?.line ?? ''}`)
			.sort()
			.join('|');

		if (!mapProvider) return;
		if (signature === lastSignature) return;
		lastSignature = signature;

		const token = ++loadToken;
		teardown();

		// An emptied route set must still tear down (polylines, vehicle
		// markers, the poll interval) rather than leaving the previous
		// selection on the map indefinitely — teardown() above already
		// happened; there's just nothing to redraw.
		if (routes.length === 0) return;

		drawRoutes(routes, colors, token).catch((error) => {
			console.error('StopRoutesLayer: drawRoutes failed', error);
		});

		// A getter, not a captured value: highlightedTripId can change (via trip
		// expansion) without this effect re-running, so the poll must re-read it
		// on every tick rather than freezing whatever it was when the poll
		// started. Wrapped in untrack() so that if a future refactor ever calls
		// this getter synchronously from inside an effect, it still won't
		// register highlightedTripId as that effect's dependency.
		polledRouteIds = new Set(routes.map((route) => route.id));
		fetchAndUpdateVehiclesForRoutes(routes, mapProvider, {
			highlightedTripId: () => untrack(() => highlightedTripId),
			colorsByRouteId: colors
		})
			.then(({ intervalId, tick }) => {
				// A newer load took over while this poll was starting; don't leak it.
				if (token !== loadToken) {
					clearInterval(intervalId);
					return;
				}
				vehicleIntervalId = intervalId;
				vehicleTick = tick;
			})
			.catch((error) => {
				console.error('StopRoutesLayer: vehicle poll failed', error);
			});
	});

	// Narrowly scoped: tracks only promotedRouteId and highlightedTripId, the
	// two props the main redraw effect above deliberately excludes. This is
	// what actually makes trip expansion move the promoted pane and the
	// highlight glow — every other read in here is wrapped in untrack() so
	// this effect can never fire a redraw, a shape refetch, or a poll restart;
	// see the main effect's comment for why that separation exists.
	$effect(() => {
		const promoted = promotedRouteId;
		// Read only to register as a dependency — the value itself is consumed
		// live, inside vehicleUtils' tick(), via the getter closure passed to
		// fetchAndUpdateVehiclesForRoutes above.
		void highlightedTripId;

		untrack(() => {
			// No-op before the first draw has landed: mapProvider may still be
			// null (a cold deep-link mounts this layer before initMap()
			// resolves), and before any route has been drawn there is nothing to
			// re-pane and no poll yet to nudge.
			if (!mapProvider) return;

			if (promoted !== currentlyPromotedRouteId) {
				// Demote the previously promoted route first — if the polyline it
				// named ever resolved. Tolerated as a no-op otherwise (its shape
				// fetch may have failed, or nothing was promoted yet).
				const previousPolylines = currentlyPromotedRouteId
					? polylinesByRouteId.get(currentlyPromotedRouteId)
					: [];
				for (const polyline of previousPolylines ?? []) {
					mapProvider.setPolylineLayer(polyline, ROUTE_PANE.LINE);
				}

				// Promote the new one — same tolerance: promotedRouteId may name a
				// route whose shape fetch failed, in which case there's no
				// polyline to move and this is a no-op.
				const nextPolylines = promoted ? polylinesByRouteId.get(promoted) : [];
				for (const polyline of nextPolylines ?? []) {
					mapProvider.setPolylineLayer(polyline, ROUTE_PANE.PROMOTED);
				}

				currentlyPromotedRouteId = promoted;

				// The demote above (setPolylineLayer(..., ROUTE_PANE.LINE)) just
				// re-added the outgoing route's polyline to the LINE pane, which on
				// OSM appends it — making it frontmost regardless of its index.
				// Re-assert index order over the pane now, the same way drawRoutes
				// does, so the widest-backmost / narrowest-frontmost stacking that
				// keeps a shared corridor legible survives the pane move.
				reassertLinePaintOrder();
			}

			// Force an immediate refresh rather than waiting up to 30s for the
			// next scheduled poll, so the amber glow moves right away. Guarded
			// because the poll's setup promise may not have resolved yet (e.g.
			// this effect's first run, racing the main effect's initial draw).
			vehicleTick?.();
		});
	});

	// Load only the exact selected trip shape for progress.
	$effect(() => {
		const provider = mapProvider;
		const routeId = promotedRouteId;
		const tripId = progressTripId;
		const serviceDate = progressServiceDate;

		if (!provider || !routeId || !tripId) {
			progressLoadToken++;
			progressRoutePoints = [];
			previousRouteProgress = null;
			provider?.removeRouteProgressPolyline?.();
			return;
		}

		const token = ++progressLoadToken;
		progressRoutePoints = [];
		previousRouteProgress = null;
		provider.removeRouteProgressPolyline?.();

		fetchTripShape({ id: tripId, serviceDate })
			.then((shape) => {
				if (!isMounted || token !== progressLoadToken) return;

				// Never highlight a trip belonging to a different promoted route.
				if (shape.routeId !== routeId) {
					console.warn('StopRoutesLayer: selected trip does not match promoted route', {
						tripId,
						tripRouteId: shape.routeId,
						promotedRouteId: routeId
					});
					return;
				}

				progressRoutePoints = decodeRoutePolyline(shape.points);
			})
			.catch((error) => {
				if (!isMounted || token !== progressLoadToken) return;
				console.error('StopRoutesLayer: could not load selected trip progress shape', error);
			});

		return () => {
			if (token === progressLoadToken) progressLoadToken++;
		};
	});

	// Update only the progress overlay; leave route drawing and vehicle polling alone.
	$effect(() => {
		const provider = mapProvider;
		const location = trackingLocation;
		const status = trackingStatus;
		const session = trackingSession;
		const points = progressRoutePoints;

		if (!provider) return;

		if (session !== previousTrackingSession) {
			previousTrackingSession = session;
			previousRouteProgress = null;
			provider.removeRouteProgressPolyline?.();
		}

		if (status === 'idle' || status === 'stopped') {
			provider.removeRouteProgressPolyline?.();
			return;
		}

		// Keep the current progress visible when the user pauses tracking.
		if (status !== 'tracking' || !location || points.length < 2) return;

		const progress = calculateRouteProgress(points, location, previousRouteProgress);
		if (!progress) return;

		previousRouteProgress = progress.progress;
		provider.updateRouteProgressPolyline?.(progress.points);
	});

	onDestroy(() => {
		loadToken++;
		progressLoadToken++;
		isMounted = false;
		mapProvider?.removeRouteProgressPolyline?.();
		teardown();
		tripShapeCache.clear();
		routeShapeCache.clear();
	});
</script>
