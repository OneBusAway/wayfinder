<!-- eslint-disable svelte/block-lang -->
<script>
	import { pushState, replaceState, afterNavigate, preloadData } from '$app/navigation';
	import { page } from '$app/stores';
	import { get } from 'svelte/store';
	import SearchPane from '$components/search/SearchPane.svelte';
	import MapContainer from '$components/MapContainer.svelte';
	import RouteModal from '$components/routes/RouteModal.svelte';
	import ViewAllRoutesModal from '$components/routes/ViewAllRoutesModal.svelte';
	import FavoritesSheet from '$components/favorites/FavoritesSheet.svelte';
	import { Button } from '$components/ui/button';
	import { Search } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import AlertsModal from '$components/navigation/AlertsModal.svelte';
	import { onMount, onDestroy, tick, untrack } from 'svelte';
	import { openOnDemandService } from '$lib/onDemand/navigation.js';
	import FarVehicleNote from '$components/map/FarVehicleNote.svelte';
	import StopBottomSheet from '$components/stops/StopBottomSheet.svelte';
	import OnDemandServiceSheet from '$components/ondemand/OnDemandServiceSheet.svelte';
	import TripPlanModal from '$components/trip-planner/TripPlanModal.svelte';
	import { PHONE_QUERY } from '$lib/viewport';
	import { browser } from '$app/environment';
	import SurveyModal from '$components/surveys/SurveyModal.svelte';
	import { loadSurveys } from '$lib/Surveys/surveyUtils';
	import { showSurveyModal } from '$stores/surveyStore';
	import { getUserId } from '$lib/utils/user';
	import analytics from '$lib/Insights';
	import { userLocation } from '$src/stores/userLocationStore';
	import { analyticsDistanceToStop } from '$lib/Insights/insightsUtils';
	import SurveyLauncher from '$components/surveys/SurveyLauncher.svelte';
	import { HALF_CSS, HOME_HALF_CSS } from '$lib/sheetDrag.svelte';
	import { useHydrated } from '$lib/hydrated.svelte';
	import { clearOfPanel } from '$lib/clearOfPanel';
	import { focusPanel } from '$lib/panelFocus';
	import { RoutesList } from '$lib/routesList.svelte';
	import { enterPanel, panelSurface } from '$lib/panelTransition';
	import { parseCoordinates, parseInitialCoordinates, cleanUrlParams } from '$lib/urlParams';
	import { hasTripParams } from '$lib/urlState';
	import { notifications } from '$stores/notificationStore';
	import {
		switchToRegionAt,
		switchToRegionOf,
		useCurrentRegion,
		withRegion
	} from '$lib/pocket/currentRegion.svelte';
	import { tripPlannerEnabled } from '$lib/pocket/mode';
	import { calcDistanceBetweenTwoPoints } from '$lib/mathUtils';
	import { mapStopPath } from '$lib/mapStopUrl.js';
	import { removeAgencyPrefix } from '$lib/utils';
	import { clearVehicleMarkersMap } from '$lib/vehicleUtils';
	import {
		activeRoutesFromArrivals,
		assignRouteColors,
		colorsForRoute,
		MAX_DRAWN_ROUTES
	} from '$lib/activeRoutes.js';
	import { arrivalVehicleKey, stopVehiclesFromArrivals } from '$lib/stopVehicles';
	import { frameWithVehicle } from '$lib/vehicleFraming';
	import { sheetFitPadding } from '$lib/mapFitPadding';
	import { msToPlainTime } from '$lib/dateTimeFormat';

	const region = useCurrentRegion();
	const hydrated = useHydrated();

	// One-time snapshot at mount: on a cold /map/stops/{id} load, `data.stopData` is
	// present, so boot the map centered on the stop (the selection effect then applies
	// the mobile offset with animate:false — no visible pan). Otherwise fall back to the
	// existing ?lat/?lng query params / region center.
	const initialPage = get(page);
	let initialCoords = $state.raw(
		initialPage.data?.stopData
			? { lat: initialPage.data.stopData.lat, lng: initialPage.data.stopData.lon }
			: region.pocketMode
				? // With many regions these can be anywhere: the region follows the map there.
					parseCoordinates(initialPage.url.searchParams)
				: parseInitialCoordinates(
						initialPage.url.searchParams,
						region.center.lat,
						region.center.lng
					)
	);

	// Any shared-trip URL (valid or broken) should enter trip-plan mode before the
	// map loads stops, so region-center markers are never painted and then stuck.
	let startInTripPlanMode = $state(
		browser && tripPlannerEnabled() && hasTripParams(initialPage.url.searchParams)
	);

	const regionTz = $derived(region.timezone);

	let currentModal = $state(null);
	let selectedTrip = $state(null);
	// Bound up from StopBottomSheet -> StopPane, so the map draws the routes behind
	// the arrivals the rider is actually looking at, with no second fetch.
	// Raw: only ever replaced whole, and large enough that proxying it costs.
	let stopArrivals = $state.raw(null);
	let isDarkMode = $state(false);
	let isRouteSelected = $state(false);
	let selectedRoute = $state(null);
	let showRouteMap = $state(false);
	let mapProvider = $state(null);
	let isMapShown = $state(false);
	// The provider exists before its map does, and ignores flyTo until then.
	let mapReady = $state(false);
	let currentIntervalId = null;
	let alert = $state(null);
	let showAlertModal = $state(false);
	let stops = $state([]);
	/** @type {import('$lib/types').RouteDirection[]} */
	let routeDirections = $state([]);
	let polylines = [];
	// Redraws the open route for a theme.
	let recolorRoute = $state.raw(null);
	let themeChangeHandler = null;

	let tripItineraries = $state([]);
	let tripPlanError = $state(null);
	let tripPlanAttempted = $state(false);
	let currentHighlightedStopId = null;

	// Last stop id the effect acted on, and whether the map was already interactive
	// on a prior run — used to decide animate (cold load snaps; in-app taps animate).
	let appliedStopId = null;
	let mapWasReady = false;
	// Whether the open stop was selected before the map could move to it.
	let needsFraming = false;

	const Modal = {
		ROUTE: 'route',
		ALL_ROUTES: 'allRoutes',
		FAVORITES: 'favorites',
		TRIP_PLANNER: 'tripPlanner'
	};

	// The open stop is driven by page.state.stopData. A marker tap sets it via shallow
	// pushState; a cold load / share seeds it from the server load's page.data in
	// afterNavigate (below). IMPORTANT: shallow pushState updates page.state and the browser
	// URL bar, but NOT the reactive $page.url — so page.state, not the URL, is the
	// signal. Because page.state is cleared on close, gating on its presence is safe
	// (unlike page.data, which lingers after a real navigation).
	//
	// Until then the page's own data stands in, so that the server and the first frame
	// already have the stop's panel.
	let coldLoad = $state.raw({
		stopData: initialPage.data?.stopData ?? null,
		onDemandServiceId: initialPage.data?.onDemandServiceId ?? null
	});
	$effect(() => {
		if ($page.state?.stopData || $page.state?.onDemandServiceId) coldLoad = null;
	});
	let selectedStopData = $derived($page.state?.stopData ?? coldLoad?.stopData ?? null);
	let selectedStopId = $derived(selectedStopData?.id ?? null);

	// Gate on the stop id, not on truthiness: tapping stop A -> stop B keeps the
	// sheet mounted, so `stopArrivals` still holds A's response until B's fetch
	// lands. Without this the map would briefly draw A's routes around B's marker.
	let arrivalsMatchSelection = $derived(
		stopArrivals?.data?.entry?.stopId != null && stopArrivals.data.entry.stopId === selectedStopId
	);
	// Use the same non-departed arrival set the sheet renders. Keeping the raw
	// response as the bound value is still useful to StopPane; the map derives a
	// boardable subset whenever that response refreshes.
	let boardableRoutes = $derived(activeRoutesFromArrivals(stopArrivals, { now: Date.now() }));
	// Set only when the rider opens an arrival on a route past the limit, so opening
	// any other leaves everything derived below as it was.
	let openedHiddenRouteId = $derived(
		boardableRoutes.slice(MAX_DRAWN_ROUTES).find((route) => route.id === selectedRoute?.id)?.id
	);
	// The soonest few, plus that one.
	let drawnRoutes = $derived(
		boardableRoutes.filter(
			(route, index) => index < MAX_DRAWN_ROUTES || route.id === openedHiddenRouteId
		)
	);
	// Goes by the rows on screen, like routeColors below.
	let drawnRouteIds = $derived(new Set(drawnRoutes.map((route) => route.id)));
	let activeRoutes = $derived(arrivalsMatchSelection ? drawnRoutes : []);
	let stopVehicles = $derived(
		stopVehiclesFromArrivals(arrivalsMatchSelection ? stopArrivals : null, {
			routeIds: new Set(activeRoutes.map((route) => route.id)),
			now: Date.now()
		})
	);
	// For the sheet to say so when the map leaves routes out.
	let mapRouteCount = $derived(
		isMapShown && drawnRoutes.length < boardableRoutes.length
			? { shown: drawnRoutes.length, total: boardableRoutes.length }
			: null
	);
	// The colors on screen, for the next refresh to keep. Not reactive.
	let lastRouteColors = { shownFor: '', colors: new Map() };
	// Deliberately NOT gated on arrivalsMatchSelection (derived from stopArrivals
	// directly, not from the gated activeRoutes above). StopPane's rendered rows are
	// a one-time $state seed that doesn't react to stopArrivals going stale, so
	// during the A -> B transition the sheet is still showing A's rows — A's colors
	// are the correct colors for them. The map is separately held back from drawing
	// anything stale by activeRoutes being empty until B's arrivals land. Two
	// consumers of routeColors, two different staleness semantics, one source.
	//
	// Split at the limit rather than at drawnRoutes, so opening a hidden route
	// leaves every color as it was.
	let routeColors = $derived.by(() => {
		const shownFor = `${stopArrivals?.data?.entry?.stopId}|${isDarkMode}`;
		const colors = assignRouteColors(boardableRoutes.slice(0, MAX_DRAWN_ROUTES), {
			dark: isDarkMode,
			others: boardableRoutes.slice(MAX_DRAWN_ROUTES),
			previous: lastRouteColors.shownFor === shownFor ? lastRouteColors.colors : undefined,
			openedId: openedHiddenRouteId
		});
		lastRouteColors = { shownFor, colors };
		return colors;
	});

	let sheetSnap = $state('half');
	let stopSheetOpen = $derived(selectedStopId != null);

	// Like stops, the open on-demand service is driven by page.state (shallow
	// routing); a cold load copies it across in afterNavigate below.
	let selectedOnDemandServiceId = $derived(
		$page.state?.onDemandServiceId ?? coldLoad?.onDemandServiceId ?? null
	);
	let onDemandSheetOpen = $derived(!stopSheetOpen && selectedOnDemandServiceId != null);

	// Whether the trip planner is open, behind anything opened over it since.
	let planTabActive = $state(false);

	// What the search pane shows: see its `mode`.
	let searchMode = $derived.by(() => {
		if (stopSheetOpen || onDemandSheetOpen) return 'beside';
		return currentModal === null && !planTabActive ? 'home' : 'hidden';
	});
	const openPanelId = $derived.by(() => {
		if (stopSheetOpen) return `stop:${selectedStopId}`;
		if (onDemandSheetOpen) return `service:${selectedOnDemandServiceId}`;
		if (currentModal === Modal.ROUTE) return `route:${selectedRoute?.id}`;
		return currentModal ?? (planTabActive ? Modal.TRIP_PLANNER : 'home');
	});
	$effect.pre(() => enterPanel(openPanelId));
	let focusedPanelId = untrack(() => openPanelId);
	$effect(() => {
		if (openPanelId === focusedPanelId) return;
		const closedId = focusedPanelId;
		focusedPanelId = openPanelId;
		untrack(() => focusPanel(closedId));
	});
	/** @type {ReturnType<typeof SearchPane> | null} */
	let searchPane = $state(null);
	let isSearchExpanded = $state(false);
	let isShowingSearchResults = $state(false);
	let loadingRouteId = $state(null);
	let routesList = $state.raw(new RoutesList());

	// In Pocket mode the map draws every route behind the list of them all.
	/** @type {Set<string> | null} */
	let networkMatched = $state.raw(null);
	/** @type {string | null} */
	let networkPointed = $state(null);
	/** @type {HTMLElement | null} */
	let allRoutesSheetElement = $state(null);
	/** @type {number | null} */
	let networkVehicleCount = $state(null);
	/** @type {import('$lib/network/types').NetworkView | null} */
	let networkView = $derived(
		region.pocketMode && currentModal === Modal.ALL_ROUTES
			? {
					matched: networkMatched,
					pointed: networkPointed,
					shown: routesList.filteredIds,
					getFitPadding: () => sheetFitPadding(allRoutesSheetElement),
					dark: isDarkMode,
					onRouteSelect: handleNetworkRouteSelect,
					onVehicleCount: (count) => (networkVehicleCount = count)
				}
			: null
	);

	/** A line tapped on the map opens its route, as its row in the list does. */
	function handleNetworkRouteSelect(routeId) {
		const route = routesList.routes.find((listed) => listed.id === routeId);
		if (route) handleModalRouteClick(route);
	}
	// Null when zoomed out too far for it to be where the rider is looking.
	let mapCenter = $state.raw(null);
	// Whether the stops nearby are those around that point, and not around the rider.
	let isNearbyFromMap = $state(false);
	let hasMapSettled = $state(false);

	// The list a route was picked from, for going back to.
	let listBehindRoute = null;
	// And the stop that a trip is planned from.
	let stopBehindPlanner = null;
	$effect(() => {
		// One opened since is where the rider is now, and closing it means it's done with.
		if (stopSheetOpen) stopBehindPlanner = null;
	});

	let isNarrowViewport = $state(browser ? window.matchMedia(PHONE_QUERY).matches : false);
	let mediaQueryList = null;
	function syncNarrowViewport(event) {
		isNarrowViewport = event.matches;
	}

	// Whether a planned trip is what the sheet shows. Itineraries alone don't say:
	// they outlast a stop or route opened over them, which can close without them
	// coming back.
	let isTripOpen = $derived(
		tripItineraries.length > 0 &&
			!stopSheetOpen &&
			!onDemandSheetOpen &&
			(currentModal === Modal.TRIP_PLANNER || (currentModal === null && planTabActive))
	);

	// An open stop, route or trip stays in its own region wherever the map goes.
	// A route is open while its sheet is: isRouteSelected is set before it loads,
	// and selectedRoute can outlast it.
	let followRegion = $derived(
		!stopSheetOpen && !onDemandSheetOpen && currentModal !== Modal.ROUTE && !isTripOpen
	);

	function handleStopMarkerSelect(stopData) {
		// Instant: the marker already carries the stop, so push it into history state
		// (no fetch). The selection effect reacts to the URL change and frames the map.
		// $state.snapshot: the marker's stopData is a reactive proxy, and pushState
		// structured-clones its state argument (DataCloneError on a proxy). Snapshot
		// yields a plain, clone-safe copy.
		// FIXME: navigation path not built with resolve()
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		pushState(mapStopPath(stopData.id), { stopData: $state.snapshot(stopData) });
	}

	// Map taps (markers and their popups) can't swap out an open stop — only the
	// sheet's close button or the Plan a Trip tab dismisses it. Search results and
	// favorites still go through handleStopMarkerSelect: those are deliberate picks,
	// but the markers they drop on the map use this guarded handler.
	function handleMapStopMarkerSelect(stopData) {
		if (stopSheetOpen) return;
		handleStopMarkerSelect(stopData);
	}

	/**
	 * Open a favorited stop.
	 * @param {Object} favorite
	 */
	async function handleFavoriteStopClick(favorite) {
		if (!mapProvider) return;
		// MapView pins the open stop, and the selection effect frames it.
		handleStopMarkerSelect(favorite);

		// A saved favorite only carries what was kept at star time: older ones have no
		// routeIds, none have onDemandServiceIds, and the routes may have changed since.
		// That leaves the sheet without its route list, route alerts, auto-extend or
		// on-demand card. Always load the full stop the way a /map/stops/{id} link
		// does, and swap it in if that stop is still the one open.
		const path = mapStopPath(favorite.id);
		try {
			const result = await preloadData(path);
			const stopData = result.type === 'loaded' ? result.data?.stopData : null;
			// Or have it ready for when the planner opened from it closes.
			if (stopData && stopBehindPlanner?.id === stopData.id) stopBehindPlanner = stopData;
			if (stopData?.id === favorite.id && get(page).state?.stopData?.id === favorite.id) {
				// FIXME: navigation path not built with resolve()
				// eslint-disable-next-line svelte/no-navigation-without-resolve
				replaceState(path, { stopData });
			}
		} catch (err) {
			console.warn(`Could not load stop ${favorite.id} for a saved favorite:`, err);
		}
	}

	/**
	 * Open a favorited route via the same event ViewAllRoutesModal uses, so
	 * SearchPane's existing handleRouteClick path loads shapes and vehicles.
	 * @param {Object} favorite
	 */
	function handleFavoriteRouteClick(favorite) {
		// The listener drives the map straight away (clearAllPolylines et al), so
		// don't fire before MapContainer has handed us a provider.
		if (!mapProvider) return;
		window.dispatchEvent(
			new CustomEvent('routeSelectedFromModal', {
				detail: {
					route: {
						id: favorite.id,
						shortName: favorite.shortName,
						longName: favorite.longName,
						nullSafeShortName: favorite.shortName ?? removeAgencyPrefix(favorite.id),
						description: favorite.description,
						type: favorite.routeType,
						color: favorite.color,
						textColor: favorite.textColor
					}
				}
			})
		);
	}

	$effect(() => {
		const id = selectedStopId; // track
		const provider = mapProvider; // track — null until MapContainer mounts

		const canFrame = mapReady; // track — a stop opened earlier is framed then

		// Everything but framing runs without waiting for the map: a stop closed
		// before it is ready still needs its selection torn down below.
		if (!provider) return;

		if (id === appliedStopId) {
			if (needsFraming && canFrame && selectedStopData) {
				needsFraming = false;
				frameStop(provider, selectedStopData, false);
			}
			// On a cold /map/stops/{id} load this branch runs first with both ids null
			// (page.state isn't seeded until afterNavigate). Don't flip mapWasReady then,
			// or the deferred stop selection would animate instead of snapping. A normal
			// load (no cold stopData) can mark the map ready so later in-app taps animate.
			if (!initialPage.data?.stopData) mapWasReady = true;
			return;
		}

		if (id) {
			const data = selectedStopData;
			if (!data) return; // wait for state/load data; re-runs when it arrives

			// A stop supersedes any other selection. Tear down the map overlays a route
			// or trip left behind only when one was active, but always clear currentModal
			// (including ALL_ROUTES / TRIP_PLANNER, which draw no map overlays) and its
			// selection state so no modal reappears when the stop sheet closes.
			supersedeRouteAndTripSelection(provider);

			sheetSnap = 'half';

			// Reopened while its panel was still leaving, a stop comes back as it was. The
			// trip it had open is no longer on the map.
			untrack(() => stopSheet?.collapseArrival?.());

			// A favorite or a shared link can be for a stop in another region. A link
			// opens once its page has loaded, so a region picked meanwhile is newer.
			switchToRegionOf(id, { keepPick: get(page).data?.stopData?.id === id });

			// mapWasReady is false only on the very first framing (cold load) → snap
			// instantly; later in-app selections animate.
			needsFraming = !canFrame;
			if (canFrame) frameStop(provider, data, mapWasReady);

			if (currentHighlightedStopId !== null) provider.unHighlightMarker(currentHighlightedStopId);
			provider.highlightMarker(id);
			currentHighlightedStopId = id;

			loadSurveys(data, getUserId());
			analytics.reportStopViewed(
				id,
				analyticsDistanceToStop($userLocation.lat, $userLocation.lng, data.lat, data.lon)
			);
		} else {
			// Closed (back button or close): tear down the stop overlay.
			needsFraming = false;
			if (currentHighlightedStopId !== null) {
				provider.unHighlightMarker(currentHighlightedStopId);
				currentHighlightedStopId = null;
			}
			provider.resetStopEmphasis();
			provider.setBasemapDimmed(false);
			provider.cleanupInfoWindow();
			// No vehicle cleanup here: StopRoutesLayer removes its own. Any others belong
			// to a route still loading from search, and clearing them would discard its
			// first poll and leave it without buses until the next one.
			//
			// Don't wipe the route-selection flags a route is drawing:
			// when a route is selected from an open stop sheet, handleRouteSelected has
			// already set currentModal = Modal.ROUTE, isRouteSelected = true, and
			// selectedRoute before this teardown flushes (both run in the same effect
			// flush). Resetting these unconditionally would stomp that selection back to
			// null/false while currentModal stays ROUTE, leaving RouteModal rendering with
			// a null route. A normal stop close leaves currentModal null.
			if (currentModal !== Modal.ROUTE) {
				// closePane() short-circuits for the stop case (pushState + return), and the
				// accordion never fires its collapse callback because StopPane is destroyed
				// rather than collapsed. So if the rider had a row expanded, these three are
				// still truthy — which pins mapMode at ROUTE forever and permanently stops
				// markers from loading. Reset them here, where every close path converges.
				showRouteMap = false;
				isRouteSelected = false;
				selectedRoute = null;
			}
			selectedTrip = null;
			pointedVehicleKey = null;
			pointedRouteId = null;
			pointedArrival = null;
			cardVehicleKey = null;
			farVehicle = null;
			// Restore the map-context survey now that no stop is open; closing uses
			// shallow pushState so onMount does not re-run.
			loadSurveys(null, getUserId());
		}

		appliedStopId = id;
		mapWasReady = true;
	});

	// Of two stops' panels, one leaving as the other arrives, only the one that is open
	// can have or change them.
	const isOfAnotherStop = (response) => {
		const id = response?.data?.entry?.stopId;
		return id != null && selectedStopId != null && id !== selectedStopId;
	};
	const getStopArrivals = () => (isOfAnotherStop(stopArrivals) ? null : stopArrivals);
	function setStopArrivals(response) {
		if (isOfAnotherStop(response) || (response === null && arrivalsMatchSelection)) return;
		stopArrivals = response;
	}

	function frameStop(provider, stopData, animate) {
		provider.flyTo(stopData.lat, stopData.lon, 16, { ...clearOfPanel(), animate });
	}

	/**
	 * Detach vehicle markers from the map and reset the module-level tracking map
	 * so subsequent selections add fresh markers instead of updating detached ones
	 * (RouteMap's onDestroy already pairs these two calls).
	 * @param {Object} provider
	 */
	function clearVehicleOverlays(provider) {
		provider.clearVehicleMarkers();
		clearVehicleMarkersMap();
	}

	// Tear down the map overlays a route or trip left behind only when one was
	// active, but always clear currentModal (including ALL_ROUTES / TRIP_PLANNER,
	// which draw no overlays) so no modal reappears when the sheet that superseded
	// it closes. Shared by the stop and on-demand sheets.
	function supersedeRouteAndTripSelection(provider) {
		// Search results would cover the sheet, and a route still loading would
		// replace it once it's ready. Untracked: an effect calls this, and the pane
		// reads state of its own.
		untrack(() => searchPane?.collapse?.());
		if (
			currentModal === Modal.ROUTE ||
			currentModal === Modal.TRIP_PLANNER ||
			selectedRoute ||
			isRouteSelected
		) {
			provider.clearAllPolylines();
			provider.removeStopMarkers();
			clearVehicleOverlays(provider);
			if (currentIntervalId) {
				clearInterval(currentIntervalId);
				currentIntervalId = null;
			}
			selectedRoute = null;
			isRouteSelected = false;
			selectedTrip = null;
			tripItineraries = [];
			tripPlanError = null;
			// Or the planner would come back saying that it found no trips.
			tripPlanAttempted = false;
		}
		currentModal = null;
		// The sheet now owns the map, so any route/trip toast still on screen is
		// stale — and tapping its Retry would tear down the sheet's own markers
		// and polylines. Unscoped: this supersedes whichever component raised it.
		notifications.dismiss();
	}

	// Keyed on the service id only (the rest is untracked), so a route picked while
	// the sheet is open isn't torn down again; handleRouteSelected closes the sheet.
	$effect(() => {
		const serviceId = selectedOnDemandServiceId; // track
		const provider = mapProvider; // track
		if (serviceId == null || !provider) return;
		untrack(() => {
			supersedeRouteAndTripSelection(provider);
			sheetSnap = 'half';
		});
	});

	// The open route's line, stops and vehicles keep the color its panel shows.
	$effect(() => {
		const recolor = recolorRoute; // track
		const dark = isDarkMode; // track
		if (currentModal === Modal.ROUTE) untrack(() => recolor?.(dark));
	});

	function handleViewAllRoutes() {
		routesList = new RoutesList();
		currentModal = Modal.ALL_ROUTES;
		sheetSnap = allRoutesSnap();
	}

	/** Where the map draws every route behind the list, a phone's sheet leaves it in view. */
	function allRoutesSnap() {
		return region.pocketMode ? 'half' : 'full';
	}

	function handleViewFavorites() {
		currentModal = Modal.FAVORITES;
		sheetSnap = 'full';
	}

	// The list stays up until the route has loaded: handleRouteSelected replaces it.
	function handleModalRouteClick(route) {
		window.dispatchEvent(new CustomEvent('routeSelectedFromModal', { detail: { route } }));
		isRouteSelected = true;
	}

	// A route that didn't load leaves the list open, and the map goes back to what it
	// showed behind it, until the rider tries again. One that did has replaced the list by now.
	$effect(() => {
		const isLoading = loadingRouteId !== null;
		untrack(() => {
			if (currentModal === Modal.ALL_ROUTES) isRouteSelected = isLoading;
		});
	});

	function closePane() {
		// A route still loading would open once whatever this closes is gone.
		searchPane?.cancelRouteLoad?.();
		if (stopSheetOpen || onDemandSheetOpen) {
			// FIXME: navigation path not built with resolve()
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			pushState('/', {}); // selection effect runs the map/stop teardown
			return;
		}
		// route / all-routes / trip-planner modals are local state
		if (polylines) {
			mapProvider.clearAllPolylines();
			mapProvider.removeStopMarkers();
			mapProvider.cleanupInfoWindow();
			clearVehicleOverlays(mapProvider);
			clearInterval(currentIntervalId);
			currentIntervalId = null;
		}
		selectedTrip = null;
		selectedRoute = null;
		isRouteSelected = false;
		showRouteMap = false;
		currentModal = null;
	}

	/** Back from a route: to the list it was picked from, if it was. */
	function closeRoute() {
		const list = listBehindRoute;
		closePane();
		if (!list) return;
		currentModal = list;
		sheetSnap = list === Modal.ALL_ROUTES ? allRoutesSnap() : 'full';
	}

	function openSearch() {
		isSearchExpanded = true;
		searchPane?.startSearch?.();
	}

	/** @type {ReturnType<typeof StopBottomSheet> | null} */
	let stopSheet = $state(null);
	/** @type {HTMLElement | null} */
	let stopSheetElement = $state(null);
	// Vehicles are known by key (see stopVehicles.ts), which their arrivals share.
	// What the rider is pointing at on the map, which marks its arrivals in the list.
	let pointedVehicleKey = $state(null);
	let pointedRouteId = $state(null);
	// And in the list, which marks its vehicle and line on the map, but no other arrival.
	let pointedArrival = $state.raw(null);
	let cardVehicleKey = $state(null);
	// The opened arrival's vehicle, when it's too far from the stop to show both.
	let farVehicle = $state.raw(null);
	let isFarVehicleShown = $state(false);
	let isHoldingMap = false;

	function getStopSheetPadding() {
		return sheetFitPadding(stopSheetElement);
	}

	// The rider is looking right at the vehicle, so the map mustn't move under it.
	async function handleVehicleSelect(vehicle) {
		if (isShowingSearchResults) {
			// They cover the stop's panel, which the card has to measure to stay clear of.
			searchPane?.collapse?.();
			await tick();
		}
		isHoldingMap = true;
		stopSheet?.openArrivalOf(vehicle.key);
		isHoldingMap = false;
		// On a phone the opened arrival says all a card would, in the same space.
		if (!isNarrowViewport) cardVehicleKey = vehicle.key;
		else if (sheetSnap === 'peek') sheetSnap = 'half';
	}

	// A search covers whatever is open, so Escape ends it first, wherever the focus is.
	// Heard before the panels below, which are mounted later and listen on the window too.
	function handleKeydown(event) {
		if (event.key !== 'Escape' || event.defaultPrevented || searchMode === 'home') return;
		if (!isShowingSearchResults && !(isNarrowViewport && isSearchExpanded)) return;
		event.preventDefault();
		searchPane?.collapse?.();
	}

	function handleViewSettled(center) {
		mapCenter = center;
		hasMapSettled = true;
	}

	function closeVehicleCard() {
		if (!cardVehicleKey) return false;
		cardVehicleKey = null;
		return true;
	}

	/** Shows an opened arrival's vehicle along with the stop, or offers to if it's far. */
	function frameArrival(arrival) {
		farVehicle = null;
		isFarVehicleShown = false;
		if (!arrival || isHoldingMap) return;
		const vehicle = stopVehicles.find(({ key }) => key === arrivalVehicleKey(arrival));
		const frame = frameWithVehicle(selectedStopData, vehicle?.status.position);
		if (!frame) return;
		if (frame.isFar) farVehicle = vehicle;
		else mapProvider?.fitToBounds(frame.bounds, { padding: getStopSheetPadding() });
	}

	// Follows the vehicle as it comes, and says nothing once it's near.
	let farVehicleFrame = $derived.by(() => {
		if (!farVehicle || !selectedStopData) return null;
		const vehicle = stopVehicles.find(({ key }) => key === farVehicle.key) ?? farVehicle;
		const frame = frameWithVehicle(selectedStopData, vehicle.status.position);
		return frame?.isFar || isFarVehicleShown ? frame : null;
	});

	function showFarVehicle() {
		isFarVehicleShown = true;
		mapProvider?.fitToBounds(farVehicleFrame.bounds, { padding: getStopSheetPadding() });
	}

	function backToStop() {
		isFarVehicleShown = false;
		if (mapProvider && selectedStopData) frameStop(mapProvider, selectedStopData, true);
	}

	function tripSelected(event) {
		if (cardVehicleKey && (!event.detail || arrivalVehicleKey(event.detail) !== cardVehicleKey)) {
			cardVehicleKey = null;
		}
		if (event.detail) {
			selectedTrip = event.detail;
			isRouteSelected = true;
			selectedRoute = {
				id: event.detail.routeId,
				shortName: event.detail.routeShortName
			};

			if (selectedStopData && mapProvider && mapProvider.updatePopupContent) {
				// PopupContent takes seconds since midnight, not an epoch time.
				const arrival = event.detail.predictedArrivalTime || event.detail.scheduledArrivalTime;
				const time = arrival ? msToPlainTime(arrival, regionTz) : null;
				const arrivalTime = time ? time.hour * 3600 + time.minute * 60 + time.second : null;
				mapProvider.updatePopupContent(selectedStopData, arrivalTime);
			}
		} else {
			selectedTrip = null;
			isRouteSelected = false;
			selectedRoute = null;

			if (selectedStopData && mapProvider && mapProvider.updatePopupContent) {
				mapProvider.updatePopupContent(selectedStopData, null);
			}
		}
		frameArrival(event.detail);
	}

	function handleUpdateRouteMap(event) {
		showRouteMap = event.detail.show;
	}

	/**
	 *
	 * @param {Object} routeData - The data related to the selected route.
	 * @param {Object} routeData.route - The selected route object.
	 * @param {Array} routeData.polylines - An array of polylines for the route.
	 * @param {Array} routeData.stops - An array of stops for the route.
	 * @param {import('$lib/types').RouteDirection[]} [routeData.directions] - The stops by direction.
	 * @param {number} routeData.currentIntervalId - The current interval ID.
	 * @param {(dark: boolean) => void} [routeData.recolor] - Redraws the route for a theme.
	 */
	function handleRouteSelected(routeData) {
		// FIXME: navigation path not built with resolve()
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		if (stopSheetOpen || onDemandSheetOpen) pushState('/', {});
		selectedRoute = routeData.route;
		switchToRegionOf(selectedRoute.id, { keepPick: true });
		polylines = routeData.polylines;
		stops = routeData.stops;
		routeDirections = routeData.directions ?? [];
		recolorRoute = routeData.recolor ?? null;
		// The planner's form goes when the route takes its place, so its trips must too.
		tripItineraries = [];
		tripPlanError = null;
		tripPlanAttempted = false;
		currentIntervalId = routeData.currentIntervalId;
		listBehindRoute = [Modal.ALL_ROUTES, Modal.FAVORITES].includes(currentModal)
			? currentModal
			: null;
		currentModal = Modal.ROUTE;
		isRouteSelected = true;
		sheetSnap = 'half';
		analytics.reportRouteClicked(selectedRoute.id);
	}

	/** True while itinerary results, a plan error, or the planner modal are on screen. */
	function hasTripPlanResults() {
		return (
			tripItineraries.length > 0 || tripPlanError != null || currentModal === Modal.TRIP_PLANNER
		);
	}

	function clearTripItineraries() {
		const hadTripUi = hasTripPlanResults();
		tripItineraries = [];
		tripPlanError = null;
		tripPlanAttempted = false;
		currentModal = null;
		mapProvider.clearAllPolylines();
		// Back to edit height when the rider clears results but stays in the planner.
		if (hadTripUi && planTabActive) {
			sheetSnap = 'half';
		}
	}

	/** Leave the trip planner, results and all, for the stop it was opened from, if any. */
	function closeTripPlanner() {
		const stop = stopBehindPlanner;
		stopBehindPlanner = null;
		planTabActive = false;
		// SearchPane opened the planner, and tidies up after it.
		window.dispatchEvent(new CustomEvent('openStopsTab'));
		clearTripItineraries();
		if (stop) handleStopMarkerSelect(stop);
	}

	// Regions whose alert has been loaded, so that panning back to one doesn't
	// show its alert again.
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const alertedRegionIds = new Set();

	$effect(() => {
		const regionId = region.id;
		untrack(() => {
			alert = null;
			showAlertModal = false;
			if (alertedRegionIds.has(regionId)) return;
			alertedRegionIds.add(regionId);
			loadAlerts(regionId);
		});
	});

	async function loadAlerts(regionId) {
		// The rider left the region before its alert arrived: it wasn't shown, so
		// it is loaded again when they come back.
		const leftRegion = () => {
			if (region.id === regionId) return false;
			alertedRegionIds.delete(regionId);
			return true;
		};
		try {
			const response = await fetch(withRegion('/api/oba/alerts'));
			if (leftRegion()) return;

			if (!response.ok || response.status === 204) {
				showAlertModal = false;
				return;
			}

			const data = await response.json();
			if (leftRegion()) return;

			alert = data;
			showAlertModal = true;
		} catch (error) {
			console.error('Error loading alerts:', error);
		}
	}

	/**
	 * @param {Object} tripPlanData - The data returned from the trip planning API.
	 * @param {Object} tripPlanData.data - The trip planning data.
	 */
	function handleTripPlan(tripPlanData) {
		// Whatever was opened while the trip was being planned has the map now, and the
		// form that asked for the trip is gone.
		if (stopSheetOpen || onDemandSheetOpen || currentModal === Modal.ROUTE) return;
		const tripData = tripPlanData.data;
		tripItineraries = tripData.plan?.itineraries || [];
		tripPlanError = tripData.error || null;
		tripPlanAttempted = true;
		currentModal = Modal.TRIP_PLANNER;
		// The map stays visible on a phone when results land; riders can drag the
		// sheet to full or scroll inside it.
		if (tripItineraries.length > 0) sheetSnap = 'half';
	}

	// The trip's times and credits are those of the region it was planned in, which
	// its rides name. Where regions overlap that needn't be the one nearest its start,
	// which is all that a trip on foot has to go by. A stop or route opened on top of
	// it is in its own region until closed.
	let tripOrigin = $derived(isTripOpen ? tripItineraries[0]?.legs?.[0]?.from : null);
	let tripRouteId = $derived(
		tripItineraries.flatMap(({ legs }) => legs ?? []).find(({ routeId }) => routeId)?.routeId
	);
	$effect(() => {
		const origin = tripOrigin;
		const routeId = tripRouteId;
		if (!origin) return;
		untrack(() =>
			routeId
				? switchToRegionOf(routeId, { keepPick: true })
				: switchToRegionAt(origin.lat, origin.lon)
		);
	});

	function handleTabSwitched() {
		// SearchPane owns trip-plan teardown when leaving the planner (it dispatches tripPlanModalClosed and calls clearTripItineraries). Here we just close any open modal.
		planTabActive = false;
		currentModal = null;
	}

	function handlePlanTripTabClicked() {
		stopBehindPlanner = selectedStopData;
		planTabActive = true;
		sheetSnap = 'half';
		closePane();
	}

	const REGION_ZOOM = 13;
	const MAX_ANIMATED_FLIGHT_KM = 150;

	/**
	 * The rider picked a region from the list: close whatever belongs to the last
	 * one and go there.
	 * @param {CustomEvent<{ region: import('$lib/pocket/types').PocketRegion }>} event
	 */
	function handleRegionChosen(event) {
		if (!mapProvider) {
			// No map yet: it opens in the region, not where the address pointed.
			initialCoords = null;
			startInTripPlanMode = false;
			return;
		}
		event.preventDefault();
		window.dispatchEvent(new CustomEvent('openStopsTab'));
		closePane();

		const { center } = event.detail.region;
		const from = mapProvider.getCenter();
		const distance = calcDistanceBetweenTwoPoints(from?.lat, from?.lng, center.lat, center.lng);
		mapProvider.flyTo(center.lat, center.lng, REGION_ZOOM, {
			animate: distance !== null && distance < MAX_ANIMATED_FLIGHT_KM
		});
	}

	onMount(() => {
		const userId = getUserId();

		// A stop's page asks for the stop's survey instead.
		if (!selectedStopId) loadSurveys(null, userId);

		if (browser) {
			window.addEventListener('tabSwitched', handleTabSwitched);
			window.addEventListener('planTripTabClicked', handlePlanTripTabClicked);
			window.addEventListener('regionChosen', handleRegionChosen);

			mediaQueryList = window.matchMedia(PHONE_QUERY);
			isNarrowViewport = mediaQueryList.matches;
			mediaQueryList.addEventListener('change', syncNarrowViewport);

			// Clean URL params after coordinates have been captured
			if (initialCoords || region.pocketMode) {
				cleanUrlParams();
			}

			isDarkMode = document.documentElement.classList.contains('dark');
			const onThemeChange = (event) => {
				isDarkMode = event.detail.darkMode;
			};
			window.addEventListener('themeChange', onThemeChange);
			themeChangeHandler = onThemeChange;
		}
	});

	// Cold load / share: the server load placed the stop in page.data, but the sheet
	// and framing effect are driven by page.state (shallow routing never populates
	// page.state on first load). Copy it across once so a shared link behaves exactly
	// like an in-app tap. afterNavigate (not onMount) because replaceState can't run
	// before the client router is initialized, and it fires on the cold-load mount.
	// page.data.stopData is already a plain SSR object, so no snapshot is needed.
	afterNavigate(() => {
		// Defer one macrotask: on the initial cold-load hydration, afterNavigate runs
		// before SvelteKit marks the client router initialized, and replaceState throws
		// until then. A 0ms timeout lets hydration finish first. Harmless on '/' (there
		// is no page.data.stopData) and idempotent (guarded on !page.state.stopData).
		setTimeout(() => {
			if ($page.data?.stopData && !$page.state?.stopData) {
				replaceState('', { stopData: $page.data.stopData });
			}
			if ($page.data?.onDemandServiceId && !$page.state?.onDemandServiceId) {
				replaceState('', { onDemandServiceId: $page.data.onDemandServiceId });
			}
		}, 0);
	});

	onDestroy(() => {
		if (browser) {
			window.removeEventListener('tabSwitched', handleTabSwitched);
			window.removeEventListener('planTripTabClicked', handlePlanTripTabClicked);
			window.removeEventListener('regionChosen', handleRegionChosen);
			if (mediaQueryList) {
				mediaQueryList.removeEventListener('change', syncNarrowViewport);
			}
			if (themeChangeHandler) {
				window.removeEventListener('themeChange', themeChangeHandler);
			}
		}
		if (currentIntervalId) {
			clearInterval(currentIntervalId);
			currentIntervalId = null;
		}
	});
</script>

<svelte:window onkeydown={handleKeydown} />

<svelte:head>
	<title>{region.name}</title>
	<link rel="manifest" href="/api/manifest?start=/&name={encodeURIComponent(region.name)}" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="default" />
	<meta name="apple-mobile-web-app-title" content={region.name} />
</svelte:head>

{#if alert}
	<AlertsModal bind:open={showAlertModal} {alert} />
{/if}

<h1 class="sr-only">{region.name}</h1>
<div class="pointer-events-none absolute top-0 right-0 bottom-0 left-0 z-40">
	<!-- On desktop everything opens in this one column along the map's edge. On a
		     phone it opens in sheets over the bottom of the map. -->
	<div class="relative flex h-full flex-col md:w-(--panel-width)">
		<SearchPane
			bind:this={searchPane}
			bind:isExpanded={isSearchExpanded}
			bind:isShowingResults={isShowingSearchResults}
			bind:loadingRouteId
			mode={searchMode}
			{mapProvider}
			isStopInteractive={(stop) => !selectedStopId || stop.id === selectedStopId}
			{handleRouteSelected}
			{handleViewAllRoutes}
			{handleViewFavorites}
			{handleFavoriteStopClick}
			{handleFavoriteRouteClick}
			{mapCenter}
			isFindingPlace={!hasMapSettled}
			onNearbyFromMapChange={(isFromMap) => (isNearbyFromMap = isFromMap)}
			openStop={selectedStopData}
			{handleStopMarkerSelect}
			{handleMapStopMarkerSelect}
			{clearTripItineraries}
		>
			{#snippet childContent()}
				<SurveyLauncher />
			{/snippet}
		</SearchPane>

		{#if searchMode !== 'home'}
			<!-- MapView keeps the location button's place under this one. -->
			<div
				class="pointer-events-auto absolute end-3 top-3 flex glass md:hidden {isMapShown
					? 'rounded-t-lg'
					: 'rounded-lg'}"
			>
				<Button
					aria-label={$t('search.search')}
					class="size-11 rounded-[inherit] {isMapShown ? 'border-b-0' : ''}"
					disabled={!hydrated.current}
					onclick={openSearch}
					size="icon"
					variant="outline"
				>
					<Search class="size-5" />
				</Button>
			</div>

			<!-- Behind the search field as well as the panel under it. -->
			<div
				class="pointer-events-auto absolute inset-0 z-1 bg-background max-md:hidden"
				data-testid="panel-background"
				transition:panelSurface
			></div>

			<!-- Results take the place of the stop they were searched for beside. -->
			<div
				class="panel-layer relative min-h-0 flex-1 md:z-2"
				data-away={isShowingSearchResults ? '' : undefined}
				transition:panelSurface
			>
				{#if stopSheetOpen}
					{#key selectedStopId}
						<StopBottomSheet
							bind:this={stopSheet}
							bind:element={stopSheetElement}
							{pointedVehicleKey}
							{pointedRouteId}
							onArrivalPoint={(arrival) => (pointedArrival = arrival)}
							onEscape={closeVehicleCard}
							stop={selectedStopData}
							{closePane}
							{tripSelected}
							{handleUpdateRouteMap}
							{routeColors}
							{drawnRouteIds}
							{mapRouteCount}
							onOnDemandServiceSelect={openOnDemandService}
							bind:arrivalsAndDeparturesResponse={getStopArrivals, setStopArrivals}
							bind:snap={sheetSnap}
						/>
					{/key}
				{:else if onDemandSheetOpen}
					<OnDemandServiceSheet
						serviceId={selectedOnDemandServiceId}
						{closePane}
						{mapProvider}
						bind:snap={sheetSnap}
					/>
				{:else if currentModal === Modal.ROUTE}
					<RouteModal
						closePane={closeRoute}
						{mapProvider}
						{stops}
						directions={routeDirections}
						colors={selectedRoute && colorsForRoute(selectedRoute, { dark: isDarkMode })}
						{selectedRoute}
						onStopSelect={handleStopMarkerSelect}
						bind:snap={sheetSnap}
					/>
				{:else if currentModal === Modal.ALL_ROUTES}
					<ViewAllRoutesModal
						{closePane}
						{handleModalRouteClick}
						list={routesList}
						{loadingRouteId}
						onMatch={(routeIds) => (networkMatched = routeIds)}
						onRoutePoint={(routeId) => (networkPointed = routeId)}
						vehicleCount={networkView ? networkVehicleCount : null}
						bind:element={allRoutesSheetElement}
						bind:snap={sheetSnap}
					/>
				{:else if currentModal === Modal.FAVORITES}
					<FavoritesSheet
						{closePane}
						onStopClick={handleFavoriteStopClick}
						onRouteClick={handleFavoriteRouteClick}
						{loadingRouteId}
						bind:snap={sheetSnap}
					/>
				{:else if planTabActive || currentModal === Modal.TRIP_PLANNER}
					<TripPlanModal
						{mapProvider}
						{tripPlanAttempted}
						{handleTripPlan}
						{clearTripItineraries}
						itineraries={tripItineraries}
						error={tripPlanError}
						isDark={isDarkMode}
						closePane={closeTripPlanner}
						bind:snap={sheetSnap}
					/>
				{/if}
			</div>
		{/if}
	</div>
</div>

<!-- On a phone, a search or a full-height sheet covers the map it's about. -->
{#if isMapShown && farVehicleFrame && !(isNarrowViewport && (isSearchExpanded || sheetSnap === 'full'))}
	<div
		class="pointer-events-none absolute inset-x-3 top-3 z-40 flex justify-center max-md:pe-14 md:top-4 md:ms-(--panel-width)"
	>
		<FarVehicleNote
			meters={farVehicleFrame.meters}
			routeType={farVehicle.routeType}
			vehicleId={farVehicle.status.vehicleId}
			isShown={isFarVehicleShown}
			onShow={showFarVehicle}
			onBack={backToStop}
		/>
	</div>
{/if}

<SurveyModal bind:open={$showSurveyModal} />

<MapContainer
	{selectedTrip}
	{selectedRoute}
	stop={selectedStopData}
	handleStopMarkerSelect={handleMapStopMarkerSelect}
	{isRouteSelected}
	{showRouteMap}
	{initialCoords}
	{startInTripPlanMode}
	{followRegion}
	network={networkView}
	{activeRoutes}
	{routeColors}
	{stopVehicles}
	pointedVehicleKey={pointedArrival?.vehicleKey ?? pointedVehicleKey}
	pointedRouteId={pointedArrival?.routeId ?? pointedRouteId}
	{cardVehicleKey}
	onVehicleSelect={handleVehicleSelect}
	onVehiclePoint={(key) => (pointedVehicleKey = key)}
	onRoutePoint={(routeId) => (pointedRouteId = routeId)}
	onCardClose={closeVehicleCard}
	getCardPadding={getStopSheetPadding}
	{stopSheetOpen}
	isBelowSearchButton={searchMode !== 'home'}
	onMapReady={() => (mapReady = true)}
	onMapFailed={() => (hasMapSettled = true)}
	onViewSettled={handleViewSettled}
	isHome={searchMode === 'home'}
	isCenterMarked={searchMode === 'home' && isNearbyFromMap}
	firstSheetHeight={stopSheetOpen || onDemandSheetOpen ? HALF_CSS : HOME_HALF_CSS}
	bind:mapProvider
	bind:isMapShown
/>
