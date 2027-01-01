<script lang="ts">
	import { Button } from '$components/ui/button';
	import ListRow from '$components/ListRow.svelte';
	import SheetHandle from '$components/navigation/SheetHandle.svelte';
	import DataCredits from '$components/DataCredits.svelte';
	import PanelHeading from '$components/PanelHeading.svelte';
	import PanelNote from '$components/PanelNote.svelte';
	import RouteItem from '$components/RouteItem.svelte';
	import NearbyStops from '$components/search/NearbyStops.svelte';
	import SavedPlaces from '$components/search/SavedPlaces.svelte';
	import SearchField from '$components/search/SearchField.svelte';
	import { onMount, onDestroy, tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { ChevronLeft, List, MapPin, Route, Signpost } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import {
		clearVehicleMarkersMap,
		fetchAndUpdateVehiclesForRoutes,
		removePolledVehicleMarkers
	} from '$lib/vehicleUtils';
	import { clearOfPanel, clearOfPanelPadding } from '$lib/clearOfPanel';
	import { calculateMidpoint } from '$lib/mathUtils';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import { tripPlannerEnabled } from '$lib/pocket/mode';
	import { isMapLoaded } from '$src/stores/mapStore';
	import { answeredSurveys, surveyStore } from '$stores/surveyStore';
	import { attachRoutesToStops, stopSubtitle } from '$lib/utils';
	import { colorsForRoute } from '$lib/activeRoutes';
	import {
		HALF_FRACTION,
		HOME_HALF_CSS,
		HOME_HALF_HEIGHT,
		SheetDrag,
		type SheetSnap
	} from '$lib/sheetDrag.svelte';
	import { keepHomeMemory } from '$lib/homeMemory';
	import { reportSheetInset } from '$lib/sheetInset';
	import { milliseconds, panelContent, sheetContent } from '$lib/panelTransition';
	import { cn } from '$lib/utils/shadcn.js';
	import { favorites } from '$stores/favoritesStore';
	import { useHydrated } from '$lib/hydrated.svelte';
	import { browser } from '$app/environment';
	import { page } from '$app/stores';
	import { parseTripParams, hasTripParams, clearTripUrl } from '$lib/urlState';
	import { notifyRouteLoadFailed, notifyPartialRouteShape } from '$lib/routeNotifications';
	import { notifications } from '$stores/notificationStore';
	import type { Component, Snippet } from 'svelte';
	import type { Unsubscriber } from 'svelte/store';
	import type {
		Favorite,
		GeocodingResult,
		MapProvider,
		RouteDirection,
		RouteFavorite,
		SearchResults,
		Stop,
		StopFavorite
	} from '$lib/types';
	import type { RoutesForLocationListResponse } from 'onebusaway-sdk/resources/routes-for-location';
	import type { References } from 'onebusaway-sdk/resources/shared';
	import type { StopsForRouteListResponse } from 'onebusaway-sdk/resources/stops-for-route';

	type RouteResult = RoutesForLocationListResponse.Data.List;

	// The SDK types each stop grouping as holding `stopIds` directly, but the API
	// nests them under `stopGroups`.
	interface StopGrouping {
		stopGroups?: ({ name?: { name?: string }; stopIds: string[] } | null)[];
	}

	interface StopsForRouteResponse {
		data: Omit<StopsForRouteListResponse.Data, 'entry'> & {
			entry: Omit<StopsForRouteListResponse.Data.Entry, 'stopGroupings'> & {
				stopGroupings?: (StopGrouping | null)[];
			};
		};
	}

	interface RouteData {
		currentIntervalId: number | null;
		polylines: Polyline[];
		route: RouteResult;
		stops: References.Stop[];
		directions: RouteDirection[];
		/** Redraws it in its color for the theme, which its panel follows too. */
		recolor: (dark: boolean) => void;
	}

	type Polyline = NonNullable<Awaited<ReturnType<MapProvider['createPolyline']>>>;

	/** As close as an open stop is seen. */
	const STOP_ZOOM = 16;
	/** Close enough to pick out the street, with the names around it still in view. */
	const ADDRESS_ZOOM = 17;

	interface Props {
		childContent: Snippet;
		clearTripItineraries: () => void;
		/**
		 * Everything the rider can open, with nothing open; just the search field,
		 * beside an open stop; or out of the way of another panel.
		 */
		mode?: 'home' | 'beside' | 'hidden';
		/** Filling a phone's screen, for searching. Wider screens ignore it. */
		isExpanded?: boolean;
		/** Results are listed, or the news that there are none. */
		isShowingResults?: boolean;
		/** The route that is to open once it has loaded. */
		loadingRouteId?: string | null;
		handleMapStopMarkerSelect?: ((stop: Stop) => void) | null;
		handleRouteSelected: (routeData: RouteData) => void;
		handleStopMarkerSelect: (stop: Stop) => void;
		handleViewAllRoutes: () => void;
		handleViewFavorites: () => void;
		handleFavoriteStopClick: (favorite: StopFavorite) => void;
		handleFavoriteRouteClick: (favorite: RouteFavorite) => void;
		/** Where the map is, unless it's zoomed out too far to tell. */
		mapCenter?: { lat: number; lng: number } | null;
		/** It isn't known yet where the map is. */
		isFindingPlace?: boolean;
		/** Called with whether the stops nearby are those around the middle of the map. */
		onNearbyFromMapChange?: (isFromMap: boolean) => void;
		/** The stop open beside the search, which a trip planned from here starts at. */
		openStop?: Stop | null;
		mapProvider: MapProvider;
		isStopInteractive?: (stop: Stop) => boolean;
	}

	let {
		handleRouteSelected,
		handleViewAllRoutes,
		handleViewFavorites,
		handleFavoriteStopClick,
		handleFavoriteRouteClick,
		mapCenter = null,
		isFindingPlace = false,
		onNearbyFromMapChange,
		openStop = null,
		handleStopMarkerSelect,
		// For taps on the marker this pane drops on the map. Unlike picking a search
		// result, a map tap must not replace an already-open stop.
		handleMapStopMarkerSelect = null,
		clearTripItineraries,
		mapProvider,
		isStopInteractive,
		mode = 'home',
		isExpanded = $bindable(false),
		isShowingResults = $bindable(false),
		loadingRouteId = $bindable(null),
		childContent
	}: Props = $props();

	keepHomeMemory();

	const region = useCurrentRegion();
	const canPlanTrips = tripPlannerEnabled();
	const hydrated = useHydrated();

	const MAX_SAVED = 3;
	const savedItems = $derived(
		hydrated.current ? ($favorites as Favorite[]).slice(0, MAX_SAVED) : []
	);
	// A route can have the same id as a stop.
	const savedStopIds = $derived(
		savedItems.filter(({ type }) => type === 'stop').map(({ id }) => id)
	);

	// On a phone the home panel is a sheet: just the search field, some of the lists
	// with most of the map still in view, or all of it.
	const PEEK_HEIGHT = 88;
	let snap = $state<SheetSnap>('half');
	// Not known on the server, where the sheet is at its usual height.
	let containerHeight = $state(0);
	const drag = new SheetDrag({
		heights: () => ({
			peek: PEEK_HEIGHT,
			half: Math.min(HOME_HALF_HEIGHT, Math.round(containerHeight * HALF_FRACTION)),
			full: containerHeight
		}),
		getSnap: () => snap,
		setSnap: (next) => (snap = next),
		minHeight: PEEK_HEIGHT,
		canSwipe: () => isSheet
	});
	const isSheet = $derived(mode === 'home' && !isExpanded);
	const isWideScreen = new MediaQuery('min-width: 768px');

	// On a wide screen, whether the open panel starts below the search field. Back
	// home it stays as it was, so that the panel leaves from where it is.
	let wasBeside = true;
	const isAbovePanel = $derived.by(() => {
		if (mode !== 'home') wasBeside = mode === 'beside';
		return wasBeside;
	});

	// Where the search field is coming from: gliding is only for one still in view.
	let lastModes = { from: untrack(() => mode), to: untrack(() => mode), at: 0, isEarly: false };
	const change = $derived.by(() => {
		if (mode !== lastModes.to) {
			const at = performance.now();
			lastModes = {
				from: lastModes.to,
				to: mode,
				at,
				// Turned around before it was gone.
				isEarly: at - lastModes.at < milliseconds('--motion-exit')
			};
		}
		return lastModes;
	});
	const cameFrom = $derived(change.from);
	const isReturning = $derived(mode !== 'hidden' && cameFrom === 'hidden' && !change.isEarly);
	// Out of view, it stays where it left from.
	const isInCard = $derived(mode === 'home' || (mode === 'hidden' && cameFrom !== 'beside'));
	$effect(() => {
		// A route can open mid-drag. That takes away the handle, which then never
		// hears the finger lift.
		if (!isSheet) drag.cancel();
	});

	let routes = $state<RouteResult[] | null>(null);
	let stops = $state<Stop[] | null>(null);
	let location = $state<GeocodingResult | null>(null);
	let query = $state<string | null>(null);
	let hasNoResults = $derived(!!query && !location && !routes?.length && !stops?.length);
	let polylines: Polyline[] = [];
	let currentIntervalId: number | null = null;
	// Bumped on every route click so a slower, superseded load can detect a newer
	// click took over (after one of its awaits) and bail instead of fighting the
	// newer route for the camera, stop markers, and vehicle polling.
	let routeLoadToken = 0;
	// Aborts the route load in flight so a superseded request stops at the
	// network rather than running on to touch the map after the user moved on.
	let routeAbortController: AbortController | null = null;
	// Id of the toast the current route load raised, so we only ever clear our
	// own and never one owned by another component.
	let notificationId: number | null = null;
	let mapLoaded = $state(false);
	let isSurveyAnswered = $state(false);
	const isOfferingSurvey = $derived(
		!query && mode !== 'hidden' && !isSurveyAnswered && Boolean($surveyStore)
	);
	let isPlanningTrip = false;
	let searchField: SearchField | null = $state(null);
	let paneElement: HTMLElement | null = $state(null);
	let isOpeningWithEnd = false;

	$effect(() => {
		// A hidden pane shows none on a wide screen, so the panel it's hidden for stays.
		isShowingResults = !!query && mode !== 'hidden';
	});

	/** Asked for from the map: opens the field and puts the cursor in it. */
	export async function startSearch() {
		isExpanded = true;
		await tick();
		searchField?.focus();
	}

	/**
	 * Ends the search, along with a route it was loading. Anything opened from
	 * elsewhere calls this too, or a wide screen would keep it behind the results.
	 */
	export function collapse() {
		handleClearResults();
		searchField?.reset();
		isExpanded = false;
	}

	// The results are the frontmost thing on screen, so Escape is for them first.
	function handleKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || event.defaultPrevented || !(isExpanded || query)) return;
		event.preventDefault();
		collapse();
		if (
			document.activeElement instanceof HTMLElement &&
			paneElement?.contains(document.activeElement)
		) {
			document.activeElement.blur();
		}
	}

	function leaveFor(open: () => void) {
		cancelRouteLoad();
		collapse();
		open();
	}

	function openTripPlanner() {
		// Opening the planner closes the stop.
		const stop = openStop;
		leaveFor(() =>
			stop
				? planTripWith({ type: 'from', lat: stop.lat, lng: stop.lon, name: stop.name })
				: enterTripPlanner()
		);
	}

	function pickRoute(route: RouteResult) {
		collapse();
		handleRouteClick(route);
	}

	/** For what is shown on the map alone, which the whole sheet would hide on a phone. */
	function uncoverMap() {
		if (snap === 'full') snap = 'half';
	}

	function handleLocationClick(location: GeocodingResult) {
		collapse();
		uncoverMap();
		const lat = location.geometry.location.lat;
		const lng = location.geometry.location.lng;
		mapProvider.flyTo(lat, lng, ADDRESS_ZOOM, clearOfPanel());
	}

	function handleStopClick(stop: Stop) {
		const markerOptions = {
			stop: stop,
			position: { lat: stop.lat, lng: stop.lon },
			onClick: () => (handleMapStopMarkerSelect ?? handleStopMarkerSelect)(stop),
			isInteractive: () => isStopInteractive?.(stop) ?? true
		};
		mapProvider.addMarker(markerOptions);
		// For a stop that is open already. Opening any other goes there too.
		mapProvider.flyTo(stop.lat, stop.lon, STOP_ZOOM, clearOfPanel());
		// Before the results go, or what they cover would be seen in between.
		handleStopMarkerSelect(stop);
		collapse();
	}

	/**
	 * Extracts and deduplicates stops from the OBA API stopGroupings structure.
	 * Iterates through the nested stopGroupings to build a flat, ordered list of unique stops.
	 * Maintains the order of stops as they appear in the groupings while preventing duplicates.
	 *
	 * @param stopGroupings - Array of stop grouping objects from the OBA API, where each grouping
	 * 						  contains stopGroups with arrays of stopIds
	 * @param stopsMap - Map of stop IDs to stop objects for quick lookups
	 * @returns Ordered array of unique stop objects
	 */
	function extractOrderedStops(
		stopGroupings: (StopGrouping | null)[] | undefined,
		stopsMap: Map<string, References.Stop>
	): References.Stop[] {
		if (!stopGroupings) return [];
		if (stopGroupings.length === 0) return [];

		let orderedStops: References.Stop[] = [];
		// local to this function
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		let seenStopIds = new Set<string>();

		stopGroupings.forEach((grouping) => {
			if (!grouping?.stopGroups || grouping.stopGroups.length === 0) return;

			grouping.stopGroups.forEach((group) => {
				if (!group || group.stopIds.length === 0) return;

				group.stopIds.forEach((stopId) => {
					if (!seenStopIds.has(stopId)) {
						const stop = stopsMap.get(stopId);
						if (stop) {
							orderedStops.push(stop);
							seenStopIds.add(stopId);
						}
					}
				});
			});
		});

		return orderedStops;
	}

	/** The route's stops one way at a time, when it has ways to tell apart. */
	function directionsFrom(
		stopGroupings: (StopGrouping | null)[] | undefined,
		stopsMap: Map<string, References.Stop>
	): RouteDirection[] {
		return (stopGroupings?.[0]?.stopGroups ?? []).flatMap((group) => {
			const stops = extractOrderedStops([{ stopGroups: [group] }], stopsMap);
			const name = group?.name?.name?.trim();
			return name && stops.length > 0 ? [{ name, stops }] : [];
		});
	}

	/** Resolves once the map can be drawn on, or has failed to start. */
	function mapToLoad(): Promise<void> {
		return new Promise((resolve) => {
			const unsubscribe = isMapLoaded.subscribe((isLoaded) => {
				if (!isLoaded) return;
				resolve();
				// Not yet assigned when the store answers right away.
				queueMicrotask(() => unsubscribe());
			});
		});
	}

	async function handleRouteClick(route: RouteResult) {
		// Supersede whatever load was already running: the token bump stops its
		// awaits from touching the map, and the abort stops the request itself.
		cancelRouteLoad();
		const loadToken = routeLoadToken;
		uncoverMap();
		const abortController = new AbortController();
		routeAbortController = abortController;
		loadingRouteId = route.id;
		// Drop our prior retriable toast so a stale Retry for a previous route
		// can't wipe markers/polylines after the user has moved on.
		notifications.dismiss(notificationId);
		notificationId = null;
		mapProvider.clearAllPolylines();
		mapProvider.removeStopMarkers();
		mapProvider.clearVehicleMarkers();
		clearVehicleMarkersMap();
		clearResults();
		try {
			const response = await fetch(`/api/oba/stops-for-route/${route.id}`, {
				signal: abortController.signal
			});
			if (loadToken !== routeLoadToken) return;

			if (!response.ok) {
				console.error(`Failed to fetch route data: ${response.status}`);
				notificationId = notifyRouteLoadFailed(() => handleRouteClick(route));
				return;
			}

			const stopsForRoute: StopsForRouteResponse = await response.json();
			// A route can be picked before there is a map to draw it on.
			await mapToLoad();
			if (loadToken !== routeLoadToken) return;

			attachRoutesToStops(
				stopsForRoute.data.references.stops,
				stopsForRoute.data.references.routes
			);

			const stopsMap = new Map(stopsForRoute.data.references.stops.map((stop) => [stop.id, stop]));
			const polylinesData = stopsForRoute.data.entry.polylines;

			const stopGroupings = stopsForRoute.data.entry.stopGroupings;
			let orderedStops = extractOrderedStops(stopGroupings, stopsMap);

			if (orderedStops.length === 0) {
				orderedStops = stopsForRoute.data.references.stops;
			}

			// Draw the route shapes first so the view can fit their full extent.
			// Reset the collection so each route click rebuilds it from scratch
			// rather than accumulating stale references from previous selections.
			polylines = [];
			const colors = colorsForRoute(route, {
				dark: document.documentElement.classList.contains('dark')
			});
			const color = colors.line;
			// local to this function
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			const colorsByRouteId = new Map([[route.id, colors]]);
			const segmentCount = polylinesData?.length ?? 0;
			if (polylinesData != null) {
				for (const polylineData of polylinesData) {
					const polyline = await mapProvider.createPolyline(polylineData.points, {
						color,
						withArrow: false
					});
					if (loadToken !== routeLoadToken) {
						// Whatever superseded this load has already cleared the rest.
						if (polyline) mapProvider.removePolyline(polyline);
						return;
					}
					// createPolyline returns null for an undecodable shape (on either
					// provider); skip it so one bad segment degrades the route instead
					// of leaving a null hole in the polylines array.
					if (polyline) polylines.push(polyline);
				}
			}

			if (loadToken !== routeLoadToken) return;

			if (segmentCount > 0 && polylines.length < segmentCount) {
				notificationId = notifyPartialRouteShape();
			}

			// Fit the view to the full route so it's always centered and visible
			// regardless of route length. Fall back to the stops' midpoint when no
			// polyline could be drawn. Awaiting the fit lets the stop markers appear
			// in sync with the route reveal instead of popping in beforehand.
			const fitted = await mapProvider.fitToPolylines?.({ padding: clearOfPanelPadding() });
			// A newer route click took over while the camera was settling; leave the
			// map to that newer load instead of yanking it back to this route.
			if (loadToken !== routeLoadToken) return;
			if (!fitted) {
				const midpoint = calculateMidpoint(orderedStops);
				if (midpoint) {
					mapProvider.flyTo(midpoint.lat, midpoint.lon, 12, clearOfPanel());
				}
			}

			await showStopsOnRoute(orderedStops, color);
			if (loadToken !== routeLoadToken) return;
			// Clear any existing interval first to prevent memory leaks
			if (currentIntervalId) {
				clearInterval(currentIntervalId);
				currentIntervalId = null;
			}
			const { intervalId, refresh: refreshVehicles } = await fetchAndUpdateVehiclesForRoutes(
				[{ id: route.id, type: route.type }],
				mapProvider,
				{ colorsByRouteId }
			);
			if (loadToken !== routeLoadToken) {
				// Superseded while polling was starting; tear down this stale
				// interval rather than overwriting the newer load's id.
				clearInterval(intervalId);
				return;
			}
			currentIntervalId = intervalId;

			const lines = polylines;
			const recolor = (dark: boolean) => {
				const newColors = colorsForRoute(route, { dark });
				if (newColors.line === colorsByRouteId.get(route.id)?.line) return;
				// Loading another route over this one has already cleared it.
				if (!lines.every((line) => mapProvider.hasPolyline(line))) return;
				colorsByRouteId.set(route.id, newColors);
				for (const line of lines) mapProvider.setPolylineColor(line, newColors.line);
				mapProvider.removeStopMarkers();
				showStopsOnRoute(orderedStops, newColors.line);
				refreshVehicles();
			};

			const routeData = {
				route,
				stops: orderedStops,
				directions: directionsFrom(stopGroupings, stopsMap),
				polylines,
				currentIntervalId,
				recolor
			};

			handleRouteSelected(routeData);
		} catch (error) {
			// An aborted load was replaced on purpose, so the action that replaced
			// it owns the map and there is nothing to report or retry.
			if (abortController.signal.aborted) return;
			console.error('Error fetching route data:', error);
			if (loadToken === routeLoadToken) {
				notificationId = notifyRouteLoadFailed(() => handleRouteClick(route));
			}
		} finally {
			if (routeAbortController === abortController) {
				routeAbortController = null;
				loadingRouteId = null;
			}
		}
	}

	async function showStopsOnRoute(stops: References.Stop[], color: string) {
		for (const stop of stops) {
			mapProvider.addStopRouteMarker(stop, null, color);
		}
	}

	function handleSearchResults(results: SearchResults) {
		routes = results.routes;
		stops = results.stops;
		location = results.location;
		query = results.query;
	}

	/**
	 * Stops the route load in flight, if any. The token bump makes every await
	 * in that load bail, and the abort stops the response from arriving at all.
	 */
	function abortRouteLoad() {
		routeLoadToken += 1;
		routeAbortController?.abort();
		routeAbortController = null;
		loadingRouteId = null;
	}

	/**
	 * Cancels the route load in flight, if any, and takes what it had drawn so far
	 * off the map: no panel knows about that route yet, so nothing else would.
	 * Anything that takes the map over from a route calls this: a stop or
	 * location pick, opening or leaving another panel, clearing the results, and
	 * a region pick.
	 */
	export function cancelRouteLoad() {
		const wasLoading = routeAbortController !== null;
		abortRouteLoad();
		if (!wasLoading) return;
		clearDrawnRoute();
		mapProvider.removeStopMarkers();
	}

	// Only what this pane drew: a stop open beside it keeps its lines and vehicles.
	function clearDrawnRoute() {
		for (const polyline of polylines) mapProvider.removePolyline(polyline);
		polylines = [];
		removePolledVehicleMarkers(mapProvider);
		clearInterval(currentIntervalId ?? undefined);
		currentIntervalId = null;
	}

	function clearResults() {
		clearDrawnRoute();
		emptyResults();
	}

	function emptyResults() {
		routes = null;
		stops = null;
		location = null;
		query = null;
	}

	/**
	 * Clearing takes the map back from a route being loaded, so the load is
	 * cancelled first. This stays out of clearResults: handleRouteClick calls
	 * that right after starting its own load.
	 */
	function handleClearResults() {
		cancelRouteLoad();
		// On a phone, a rider can search over an open route and go back to it. What's
		// drawn is then that panel's.
		if (mode !== 'hidden') clearDrawnRoute();
		emptyResults();
	}

	/**
	 * A route still loading when the rider picks a region would open once it's
	 * ready, and take them back to the region it's in. MapExperience closes an
	 * open route, but doesn't know about this one yet. The same goes for a shared
	 * trip that is waiting for the map.
	 */
	function handleRegionChosen() {
		if (!hasRestoredSharedTrip && hasTripParams($page.url.searchParams)) {
			hasRestoredSharedTrip = true;
			clearTripUrl();
		}
		if (!routeAbortController) return;
		cancelRouteLoad();
		clearResults();
	}

	// Results are for the region they were searched in, so they go when it changes.
	let resultsRegionId = region.id;
	$effect(() => {
		if (region.id === resultsRegionId) return;
		resultsRegionId = region.id;
		emptyResults();
	});

	function enterTripPlanner() {
		isPlanningTrip = true;
		window.dispatchEvent(new CustomEvent('planTripTabClicked'));
	}

	function leaveTripPlanner() {
		// Leaving takes the map away from any route being loaded.
		cancelRouteLoad();
		isPlanningTrip = false;
		window.dispatchEvent(new CustomEvent('tripPlanModalClosed'));
		clearTripItineraries();
		clearTripUrl();
		window.dispatchEvent(new CustomEvent('tabSwitched'));
	}

	$effect(() => {
		if ($surveyStore && $surveyStore.id) {
			isSurveyAnswered = $answeredSurveys[$surveyStore.id] === true;
		} else {
			isSurveyAnswered = false;
		}
	});

	let unsubscribeMapLoaded: Unsubscriber | undefined;

	function handleRouteSelectedFromModal(event: CustomEvent<{ route: RouteResult }>) {
		handleRouteClick(event.detail.route);
	}

	interface TripEnd {
		type: 'from' | 'to';
		lat: number;
		lng: number;
		/** Its coordinates stand in for one it doesn't have. */
		name?: string;
	}

	async function handleContextMenuTripPlan(e: CustomEvent<TripEnd>) {
		cancelRouteLoad();
		await planTripWith(e.detail);
	}

	/** Opens the trip planner with one end of the trip filled in. */
	async function planTripWith(end: TripEnd) {
		isOpeningWithEnd = true;
		try {
			enterTripPlanner();
			// The form opens in answer to that: wait for it to be listening.
			await tick();
			window.dispatchEvent(new CustomEvent('setTripPlanLocation', { detail: end }));
		} finally {
			isOpeningWithEnd = false;
		}
	}

	function handleOpenStopsTab() {
		if (isOpeningWithEnd || !isPlanningTrip) return;
		leaveTripPlanner();
	}

	let hasRestoredSharedTrip = false;

	// Restore a trip shared via the URL. Waits for the map so TripPlan can drop
	// pins, then opens the trip planner and hands the parsed trip to TripPlan. The
	// parsed trip is captured up front because planTripTabClicked resets the URL
	// to "/" (the planned trip rewrites it once the itinerary loads). Wrapped in
	// try/catch since this runs from an isMapLoaded subscription callback with no
	// caller to report failures to.
	async function maybeRestoreSharedTrip() {
		if (hasRestoredSharedTrip || !canPlanTrips) return;

		const searchParams = $page.url.searchParams;
		const trip = parseTripParams(searchParams);

		// "from"/"to" present but unparsable (truncated, corrupted, out of range):
		// tell the recipient the link didn't work instead of silently falling
		// back to the default map with no explanation.
		if (!trip && !hasTripParams(searchParams)) return;

		hasRestoredSharedTrip = true;
		try {
			// MapView has to be listening before this, and the form it opens before
			// the trip is handed over.
			await tick();
			enterTripPlanner();
			await tick();
			if (trip) {
				window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: trip }));
			} else {
				window.dispatchEvent(new CustomEvent('invalidSharedTrip'));
			}
		} catch (error) {
			console.error('Failed to restore shared trip from URL:', error);
		}
	}

	onMount(() => {
		unsubscribeMapLoaded = isMapLoaded.subscribe((value) => {
			mapLoaded = value;
			if (value && mapProvider) {
				maybeRestoreSharedTrip();
			}
		});

		window.addEventListener('routeSelectedFromModal', handleRouteSelectedFromModal);
		window.addEventListener('contextMenuTripPlan', handleContextMenuTripPlan);
		window.addEventListener('openStopsTab', handleOpenStopsTab);
		window.addEventListener('regionChosen', handleRegionChosen);
	});

	onDestroy(() => {
		abortRouteLoad();
		notifications.dismiss(notificationId);
		if (unsubscribeMapLoaded) {
			unsubscribeMapLoaded();
		}
		if (browser) {
			window.removeEventListener('routeSelectedFromModal', handleRouteSelectedFromModal);
			window.removeEventListener('contextMenuTripPlan', handleContextMenuTripPlan);
			window.removeEventListener('openStopsTab', handleOpenStopsTab);
			window.removeEventListener('regionChosen', handleRegionChosen);
		}
		if (currentIntervalId) {
			clearInterval(currentIntervalId);
			currentIntervalId = null;
		}
	});
</script>

<!-- Only for its height: how tall the sheet can be. -->
<div
	aria-hidden="true"
	bind:clientHeight={containerHeight}
	class="pointer-events-none absolute inset-0 md:hidden"
></div>

<div
	bind:this={paneElement}
	use:reportSheetInset
	use:drag.swipe
	data-testid="search-pane"
	role="presentation"
	onkeydown={handleKeydown}
	class={cn(
		'pointer-events-auto flex flex-col overflow-hidden bg-background text-foreground md:pointer-events-none md:overflow-visible md:bg-transparent',
		isExpanded
			? 'max-md:absolute max-md:inset-0 max-md:z-20'
			: mode === 'home'
				? 'max-md:absolute max-md:inset-x-0 max-md:bottom-0 max-md:h-[calc(var(--sheet-height)+env(safe-area-inset-bottom))] max-md:max-h-full max-md:rounded-t-2xl max-md:shadow-[0_-8px_24px_rgba(0,0,0,.18)]'
				: 'max-md:hidden',
		!isAbovePanel && 'md:absolute md:inset-0',
		mode === 'beside' && query ? 'md:min-h-0 md:flex-1' : 'md:flex-none'
	)}
	style:--sheet-height={containerHeight ? `${drag.height}px` : HOME_HALF_CSS}
	style:transition={isSheet && !drag.isDragging ? 'height .28s cubic-bezier(0,0,.2,1)' : 'none'}
>
	{#if mode === 'home'}
		<h2 data-panel-heading tabindex="-1" class="sr-only">{$t('search.title')}</h2>
	{/if}

	{#if isSheet}
		<!-- select-none: a mouse drag would select its way into the search field, and
		     focus on that opens the search. -->
		<div
			role="presentation"
			class="flex-none cursor-grab touch-none pt-2 select-none md:hidden"
			{...drag.pointerHandlers}
		>
			<SheetHandle {snap} onkeydown={drag.onkeydown} />
		</div>
	{/if}
	<!-- On a wide screen this is laid out where it goes beside a panel, and only moved
	     into the home card, so that it can glide between the two.
	     Inert, or it could still take the focus while it fades out. A phone can still
	     be searching with the pane hidden, so not there. -->
	<div
		data-testid="search-header"
		inert={mode === 'hidden' && isWideScreen.current}
		class={cn(
			'flex flex-none items-center gap-1 px-(--panel-padding) pb-3 md:pointer-events-auto md:relative md:z-3 md:pt-3 md:motion-reduce:transition-[opacity,visibility]',
			isSheet ? 'pt-1' : 'pt-3',
			isInCard &&
				'md:w-(--home-card-width) md:translate-x-(--home-card-inset) md:translate-y-[calc(var(--home-card-inset)+0.5rem)] md:rtl:-translate-x-(--home-card-inset)',
			// Coming back into view, it keeps time with the rest of what arrives.
			isReturning
				? 'md:delay-[calc(var(--motion-enter)*var(--motion-lead))] md:duration-[calc(var(--motion-enter)*(1-var(--motion-lead)))]'
				: 'md:duration-(--motion-enter)',
			mode === 'beside' && cameFrom === 'hidden'
				? 'md:transition-[opacity,visibility]'
				: 'md:transition-[translate,opacity,visibility]',
			mode === 'hidden' &&
				'md:pointer-events-none md:invisible md:opacity-0 md:duration-[calc(var(--motion-exit)*(1-var(--motion-lead)))] md:ease-(--motion-ease-exit)',
			mode !== 'hidden' && 'md:ease-(--motion-ease)',
			mode === 'hidden' &&
				isInCard &&
				'md:translate-x-[calc(var(--home-card-inset)-var(--motion-slide))] md:rtl:translate-x-[calc(var(--motion-slide)-var(--home-card-inset))]'
		)}
	>
		{#if isExpanded}
			<Button
				aria-label={$t('search.collapse')}
				class="-ms-3 md:hidden"
				onclick={collapse}
				size="icon-lg"
				variant="ghost"
			>
				<ChevronLeft class="rotate-rtl size-5" />
			</Button>
		{/if}
		<SearchField
			bind:this={searchField}
			value={query}
			{handleSearchResults}
			onfocus={() => (isExpanded = true)}
			onClear={handleClearResults}
		/>
		{#if mode === 'beside' && canPlanTrips}
			<div class="-me-2.5 flex" in:panelContent={{ slides: false }}>
				<Button
					data-opens="tripPlanner"
					aria-label={$t('tabs.plan_trip')}
					disabled={!mapLoaded}
					onclick={openTripPlanner}
					size="icon-lg"
					title={$t('tabs.plan_trip')}
					variant="ghost"
				>
					<Route class="size-5" />
				</Button>
			</div>
		{/if}
	</div>

	{#if mode === 'home'}
		<!-- On a wide screen, a card. Its top padding is the height of the search
		     field's row, and the 0.5rem that is moved down by. -->
		<div
			data-home-card
			data-testid="home-card"
			class="flex min-h-0 flex-1 flex-col md:pointer-events-auto md:absolute md:start-(--home-card-inset) md:top-(--home-card-inset) md:z-2 md:max-h-[calc(100%-2*var(--home-card-inset))] md:w-(--home-card-width) md:overflow-hidden md:rounded-xl md:glass md:pt-19 md:shadow-lg"
			transition:panelContent={{ slides: false }}
		>
			<div
				class="min-h-0 flex-1 overflow-y-auto overscroll-contain"
				transition:panelContent={{ fades: false }}
			>
				<div in:sheetContent>
					{@render results()}
					{#if !query}
						<div class="flex gap-2 px-(--panel-padding) pb-2">
							{#if canPlanTrips}
								{@render opener(
									'tripPlanner',
									$t('tabs.plan_trip'),
									Route,
									openTripPlanner,
									!mapLoaded
								)}
							{/if}
							{@render opener(
								'allRoutes',
								$t('search.all_routes'),
								List,
								() => leaveFor(handleViewAllRoutes),
								!hydrated.current
							)}
						</div>
						<SavedPlaces
							items={savedItems}
							isWaiting={!mapLoaded}
							onStopClick={(stop) => leaveFor(() => handleFavoriteStopClick(stop))}
							onRouteClick={(route) => leaveFor(() => handleFavoriteRouteClick(route))}
							onSeeAll={() => leaveFor(handleViewFavorites)}
							{loadingRouteId}
						/>
						<NearbyStops
							{mapCenter}
							{isFindingPlace}
							excludedIds={savedStopIds}
							onFromMapChange={onNearbyFromMapChange}
							onStopClick={(stop) => leaveFor(() => handleStopMarkerSelect(stop))}
						/>
						<DataCredits />
					{/if}
				</div>
			</div>
		</div>
	{:else}
		<div
			class={cn(
				'panel-layer min-h-0 flex-1 overflow-y-auto overscroll-contain md:pointer-events-auto md:relative md:z-2',
				mode === 'hidden' && 'md:hidden'
			)}
			data-ahead
			data-away={query || isOfferingSurvey ? undefined : ''}
			transition:panelContent
		>
			{@render results()}
		</div>
	{/if}
</div>

{#snippet results()}
	<!-- Always mounted, so a screen reader announces the message when it appears. -->
	<div aria-live="polite">
		{#if hasNoResults}
			<PanelNote
				title={$t('search.no_results', { values: { query } })}
				hint={$t('search.no_results_hint')}
			/>
		{/if}
	</div>

	{#if routes?.length}
		<PanelHeading text={$t('routes')} />
		{#each routes as route (route.id)}
			<RouteItem {route} onclick={pickRoute} />
		{/each}
	{/if}
	{#if stops?.length}
		<PanelHeading text={$t('search.stops')} />
		{#each stops as stop (stop.id)}
			<ListRow
				title={stop.name}
				subtitle={stopSubtitle(stop, $t)}
				onclick={() => handleStopClick(stop)}
			>
				{#snippet leading()}
					<Signpost class="size-5" />
				{/snippet}
			</ListRow>
		{/each}
	{/if}
	{#if location}
		{@const place = location}
		<PanelHeading text={$t('search.places')} />
		<ListRow title={place.formatted_address} onclick={() => handleLocationClick(place)}>
			{#snippet leading()}
				<MapPin class="size-5" />
			{/snippet}
		</ListRow>
	{/if}

	{#if isOfferingSurvey}
		<div class="px-(--panel-padding) pb-3">
			{@render childContent()}
		</div>
	{/if}
{/snippet}

{#snippet opener(
	opens: string,
	text: string,
	Icon: Component<{ class?: string }>,
	open: () => void,
	disabled = false
)}
	<Button
		class="h-auto min-h-11 min-w-0 flex-1 border-border px-2 py-1 text-[15px] font-semibold whitespace-normal"
		data-opens={opens}
		{disabled}
		onclick={open}
		size="lg"
		variant="outline"
	>
		<Icon class="size-[18px] text-muted-foreground" />
		{text}
	</Button>
{/snippet}
