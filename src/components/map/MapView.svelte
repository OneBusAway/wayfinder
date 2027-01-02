<!-- eslint-disable svelte/block-lang -->
<script>
	// @ts-check
	import { browser } from '$app/environment';
	import { onMount, onDestroy, untrack } from 'svelte';
	import { PUBLIC_OBA_MAP_PROVIDER } from '$env/static/public';

	import { MapSource } from '$config/mapSource.js';
	import { debounce } from '$lib/utils';
	import {
		confirmRegionAt,
		followMap,
		stopFollowing,
		useCurrentRegion
	} from '$lib/pocket/currentRegion.svelte';
	import { tripPlannerEnabled } from '$lib/pocket/mode';
	import { cn } from '$lib/utils/shadcn';
	import { longitudeSpan, nearView, normalizeLongitude } from '$lib/MapHelpers/nearView';
	import LocationButton from '$lib/LocationButton/LocationButton.svelte';
	import { placeAtOffset } from '$lib/MapHelpers/pixelOffset';
	import MapCenterMark from './MapCenterMark.svelte';
	import RouteMap from './RouteMap.svelte';
	import StopRoutesLayer from './StopRoutesLayer.svelte';
	import NetworkLayer from './NetworkLayer.svelte';
	import OnDemandZonesLayer from './OnDemandZonesLayer.svelte';
	import { Button } from '$components/ui/button';
	import { ZoomIn } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import { notifications } from '$stores/notificationStore';

	import { isMapLoaded } from '$src/stores/mapStore';
	import { userLocation } from '$src/stores/userLocationStore';
	/**
	 * @typedef {import('onebusaway-sdk/resources/arrival-and-departure').ArrivalAndDepartureListResponse.Data.Entry.ArrivalsAndDeparture} ArrivalAndDeparture
	 * @typedef {import('$lib/activeRoutes.js').ActiveRoute} ActiveRoute
	 * @typedef {import('$lib/activeRoutes.js').RouteColors} RouteColors
	 * @typedef {{ id: string, shortName?: string }} SelectedRoute
	 *
	 * @typedef {Object} Props
	 * @property {(stop: import('$lib/types').Stop) => void} handleStopMarkerSelect
	 * @property {ArrivalAndDeparture | null} [selectedTrip]
	 * @property {SelectedRoute | null} [selectedRoute]
	 * @property {boolean} [isRouteSelected]
	 * @property {boolean} [showRouteMap]
	 * @property {import('$lib/types').MapProvider | null} [mapProvider]
	 * @property {import('$lib/types').Stop | null} [stop] - Currently selected stop to preserve visual context
	 * @property {{ lat: number, lng: number } | null} [initialCoords] - Optional initial coordinates from URL params
	 * @property {ActiveRoute[]} [activeRoutes]
	 * @property {Map<string, RouteColors>} [routeColors]
	 * @property {import('$lib/stopVehicles').StopVehicle[]} [stopVehicles]
	 * @property {string | null} [pointedVehicleKey] - The vehicle whose arrival the rider is pointing at
	 * @property {string | null} [pointedRouteId] - The route the rider is pointing at, on the map or in the list
	 * @property {string | null} [cardVehicleKey] - The vehicle whose card is open
	 * @property {(vehicle: import('$lib/stopVehicles').StopVehicle) => void} [onVehicleSelect]
	 * @property {(key: string | null) => void} [onVehiclePoint]
	 * @property {(routeId: string | null) => void} [onRoutePoint]
	 * @property {() => void} [onCardClose]
	 * @property {() => Object} [getCardPadding] - The part of the map covered by panels
	 * @property {boolean} [startInTripPlanMode] - Seeds the map's starting mode as trip-plan (not just the initial
	 *   stop load skip below) so a shared trip link never briefly renders in NORMAL mode before switching.
	 * @property {boolean} [followRegion] - Whether moving the map can change the current region. False while a
	 *   stop, route or trip is open, which belongs to its own region wherever the map is.
	 * @property {() => void} [onMapReady] - Called once the map can be moved.
	 * @property {() => void} [onMapShown] - Called once there are streets to look at.
	 * @property {(reloadStreets?: () => void) => void} [onMapFailed] - Called if the map can't start, or if it did
	 *   but has no streets to show. Those can be asked for again, and what's drawn over them stays.
	 * @property {boolean} [isShown] - False while something else stands in for the map.
	 * @property {(center: { lat: number, lng: number } | null) => void} [onViewSettled] - Called with the middle of
	 *   what panels leave of the map once its stops have loaded there, or null when zoomed out too far for that to be a place of interest.
	 * @property {boolean} [isHome] - Whether the home panel is open, which lists what's around that point.
	 * @property {boolean} [isCenterMarked] - Marks that point on the map.
	 * @property {boolean} [isBelowSearchButton] - Shifts the location button down to make room, on a phone.
	 * @property {import('$lib/network/types').NetworkView | null} [network] - Set while every route of the region
	 *   is to be drawn, with its vehicles, in place of the stops.
	 */
	/**
	 * @type {Props}
	 */
	let {
		handleStopMarkerSelect,
		selectedTrip = null,
		selectedRoute = null,
		isRouteSelected = false,
		showRouteMap = false,
		mapProvider = null,
		stop = null,
		initialCoords = null,
		activeRoutes = [],
		routeColors = new Map(),
		stopVehicles = [],
		pointedVehicleKey = null,
		pointedRouteId = null,
		cardVehicleKey = null,
		onVehicleSelect = undefined,
		onVehiclePoint = undefined,
		onRoutePoint = undefined,
		onCardClose = undefined,
		getCardPadding = undefined,
		startInTripPlanMode = false,
		followRegion = true,
		onMapReady = () => {},
		onMapShown = () => {},
		onMapFailed = () => {},
		isShown = true,
		onViewSettled = () => {},
		isHome = true,
		isCenterMarked = false,
		isBelowSearchButton = false,
		network = null
	} = $props();

	const region = useCurrentRegion();

	// A headway row with no vehicle highlights nothing: the buses on its trip are
	// other runs.
	let highlightedTripId = $derived(
		selectedTrip?.frequency && !selectedTrip.vehicleId ? null : (selectedTrip?.tripId ?? null)
	);

	// Only headway runs share a trip, so only they need the vehicle to tell them
	// apart. Any other trip's vehicle can change while its arrival is open, and the
	// one making the trip now is the one to highlight.
	let highlightedVehicleId = $derived(
		selectedTrip?.frequency ? (selectedTrip.vehicleId ?? null) : null
	);

	let routeStopIds = $state(new Map());

	// The layer only draws once the arrivals belong to this stop, so gate everything
	// on there actually being routes. A stop with no arrivals in-window keeps
	// today's map exactly — there's no catchable bus to point at, so dots on a
	// washed-out basemap would be noise.
	let routeLayerActive = $derived(!!stop && activeRoutes.length > 0);

	// Ring-dot tier for every stop the drawn routes serve. Without the layer, the ids
	// are left over from the last stop that had one.
	let emphasisByStopId = $derived(
		new Map(
			[...(routeLayerActive ? routeStopIds : [])].map(([stopId, color]) => [
				stopId,
				{ emphasis: 'routeDot', dotColor: color }
			])
		)
	);

	$effect(() => {
		if (!mapInstance) return;
		const selectedStop = stop;
		if (selectedStop) {
			// Other stops can't be picked while one is open, so only those along the
			// drawn routes stay, as beads on the line.
			mapInstance.setStopEmphasis(emphasisByStopId, 'hidden', selectedStop.id);
			mapInstance.setBasemapDimmed(routeLayerActive);
		} else {
			mapInstance.resetStopEmphasis();
			mapInstance.setBasemapDimmed(false);
		}
	});

	let isTripPlanModeActive = $state(startInTripPlanMode);
	/** @type {import('$lib/types').MapProvider | null} */
	let mapInstance = $state(null);
	let mapElement = $state();
	// Every stop loaded so far. Raw: only ever replaced whole, and gone through each
	// time the map moves.
	/** @type {import('$lib/types').Stop[]} */
	let allStops = $state.raw([]);
	// O(1) lookup for existing stops
	/** @type {Map<string, import('$lib/types').Stop>} */
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	let allStopsMap = new Map();
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	let stopsCache = new Map();

	const Modes = {
		NORMAL: 'normal',
		TRIP_PLAN: 'tripPlan',
		ROUTE: 'route'
	};

	// Bumped each time the map settles, so the on-demand zones layer refetches.
	let viewportTick = $state(0);
	let mapMode = $state(startInTripPlanMode ? Modes.TRIP_PLAN : Modes.NORMAL);
	/** @type {ReturnType<typeof setTimeout> | null} */
	let modeChangeTimeout = null;
	/** @type {number | null} */
	let pendingMarkerSync = null;
	/** @type {ReturnType<typeof debounce> | null} */
	let debouncedLoadMarkers = null;
	let isDestroyed = false;
	/** @type {Set<string>} Stops opened, and pinned, before their routes were known */
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	let pinsWithoutRoutes = new Set();

	// Every route of the region is drawn, and stops would be lost among them.
	let isNetworkShown = $state(false);
	let showsStops = $derived(mapMode === Modes.NORMAL && !isNetworkShown);

	// Whether the server left stops out of the latest answer because there were too many.
	let stopsLimited = $state(false);
	// Failed stop loads since the last one that worked, so each failure is reported.
	let failedStopLoads = $state(0);
	// Only the newest load may change the two above.
	let latestStopLoad = 0;

	// False while an open stop, route or trip, or the whole network, has the rider's attention.
	let isBrowsingMap = $derived(followRegion && showsStops);

	$effect(() => {
		// A map that isn't there has a note of its own.
		if (failedStopLoads === 0 || !isBrowsingMap || !isShown) return;
		const id = untrack(() => {
			// Any toast still up here is someone else's: ours is dismissed before this
			// runs again. Don't take away the only way to retry a failed route or search.
			// Moving the map reloads the stops anyway.
			if ($notifications?.onRetry) return null;
			return notifications.show({
				message: $t('notifications.stops_load_failed'),
				variant: 'error',
				onRetry: refreshStops
			});
		});
		return () => {
			if (id !== null) notifications.dismiss(id);
		};
	});

	$effect(() => {
		let newMode;
		if (isTripPlanModeActive && !stop) {
			// A favorite can be opened from the Plan tab, and its pin is only drawn in
			// NORMAL mode. Closing it goes back to the trip plan.
			newMode = Modes.TRIP_PLAN;
			// A selected stop owns the map: expanding one of its arrival rows sets
			// selectedTrip/isRouteSelected/showRouteMap, and without this guard that
			// would flip us to ROUTE — whose effect clears every stop marker, exactly
			// when the stop-selection layer needs them tiered and on screen.
		} else if (!stop && (selectedRoute || isRouteSelected || showRouteMap || selectedTrip)) {
			newMode = Modes.ROUTE;
		} else {
			newMode = Modes.NORMAL;
		}
		if (modeChangeTimeout) {
			clearTimeout(modeChangeTimeout);
		}
		if (mapMode === Modes.ROUTE && newMode === Modes.NORMAL) {
			modeChangeTimeout = setTimeout(() => {
				mapMode = newMode;
			}, 100);
		} else if (mapMode !== newMode) {
			mapMode = newMode;
		}
	});

	let previousMapMode = startInTripPlanMode ? Modes.TRIP_PLAN : Modes.NORMAL;

	$effect(() => {
		if (!mapInstance) return;
		const mode = mapMode;
		// What syncMarkers draws by, which it reads too late to be tracked: the list
		// grows as the map is panned.
		void allStops;
		if (showsStops) {
			// Only here: search pins a stop just before it opens, and leaving a route takes
			// a moment, in which that pin would be cleared.
			void stop;
			// Returning from route/trip mode: the map may have moved far from
			// where stops were last loaded (e.g. opening a shared trip link
			// recenters the map), and stop loading is skipped while off NORMAL.
			// Refresh stops for the current viewport so the area isn't empty.
			if (previousMapMode !== Modes.NORMAL) {
				// Re-add whatever stops are already cached immediately (a no-op when
				// empty, e.g. a shared trip link that skipped the initial load) so
				// the map isn't left blank for the duration of the refresh below.
				// The refresh corrects this once the current viewport's stops land.
				syncMarkers();

				// The refresh replaces any load that failed before the rider left.
				failedStopLoads = 0;
				refreshStops().then(() => {
					if (!isDestroyed) reportView();
				});
			} else {
				syncMarkers();
			}
		} else {
			clearAllMarkers();
		}
		previousMapMode = mode;
	});

	// Zoomed out past a metro area, the middle of the map says little about where
	// the rider is looking, and panning across the country would load every region
	// on the way.
	const MIN_FOLLOW_ZOOM = 9;

	// The routes the rider narrowed the network down to are this region's, wherever
	// else they reach.
	let isRegionHeld = $derived(!followRegion || Boolean(network?.shown));

	// Fitting those routes can leave the middle of the map, which is partly under the
	// panel, over a neighboring region. That isn't the rider going there: the region
	// follows the map again once they move it themselves.
	let isFittingNetwork = false;
	/** @typedef {{ lat: number, lng: number, zoom: number }} View */
	/** @type {View | null} */
	let fittedView = null;

	/** Where the map is, to tell whether it has moved since. */
	function currentView() {
		const center = mapInstance?.getCenter();
		if (!mapInstance || !center) return null;
		return { lat: center.lat, lng: center.lng, zoom: mapInstance.getScaleZoom() };
	}

	/** A resize can shift the middle of OpenStreetMap's map by half a pixel. */
	const MOVED_PX = 2;

	function isAtFittedView() {
		const view = currentView();
		if (!view || !fittedView || Math.abs(view.zoom - fittedView.zoom) > 0.01) return false;
		const tolerance = (MOVED_PX * 360) / (256 * 2 ** view.zoom);
		return (
			Math.abs(view.lat - fittedView.lat) < tolerance &&
			Math.abs(view.lng - fittedView.lng) < tolerance
		);
	}

	let latestNetworkFit = 0;

	/**
	 * @param {Promise<boolean> | void} moved - From the providers that say when they are done:
	 *   false if something else moved the map before it got there.
	 */
	async function handleNetworkFit(moved) {
		const fit = ++latestNetworkFit;
		isFittingNetwork = true;
		// Queued by an earlier move, it would take the map for settled partway there.
		debouncedLoadMarkers?.cancel();
		const hasArrived = await moved;
		if (isDestroyed || fit !== latestNetworkFit) return;
		if (hasArrived !== undefined) {
			// Noted at once: by the time the map settles, the rider may have moved it on.
			fittedView = hasArrived ? currentView() : null;
			isFittingNetwork = false;
			// On its way to a region they picked, the map hasn't settled anywhere yet.
			if (!hasArrived && isHeadingToRegion) return;
		}
		// Queued here too, as a map that was already there reports no move.
		debouncedLoadMarkers?.();
	}

	function noteFittedView() {
		if (isFittingNetwork) fittedView = currentView();
		// Moved by the rider, who may come back to the very same place.
		else if (!isAtFittedView()) fittedView = null;
		isFittingNetwork = false;
	}

	function followRegionUnderMap() {
		if (!region.pocketMode || isRegionHeld || !mapInstance) return;
		const center = mapInstance.getCenter();
		if (!center || mapInstance.getZoom() < MIN_FOLLOW_ZOOM) return;
		if (isFittingNetwork || isAtFittedView()) return;
		followMap(center.lat, center.lng);
	}

	// Set while the map is on its way to a region picked from the list: until it
	// settles there it is still over the last one, which must not undo the pick.
	let isHeadingToRegion = false;

	// Runs when the map is ready, and again when closing a stop, route or trip lets
	// the region follow the map once more.
	$effect(() => {
		if (!mapInstance) return;
		if (isRegionHeld) stopFollowing();
		else if (!isHeadingToRegion) untrack(followRegionUnderMap);
	});

	/**
	 * @param {number} zoomLevel
	 * @param {{ north: number, south: number, east: number, west: number }} boundingBox
	 */
	function cacheKey(zoomLevel, boundingBox) {
		// 5 decimal places, about a meter: an answer covers only the area asked for, so a
		// coarser key would reuse it after a short pan and leave out the stops there.
		const multiplier = 100000;
		const north = Math.round(boundingBox.north * multiplier);
		const south = Math.round(boundingBox.south * multiplier);
		const east = Math.round(boundingBox.east * multiplier);
		const west = Math.round(boundingBox.west * multiplier);

		return `${north}_${south}_${east}_${west}_${zoomLevel}`;
	}

	/**
	 * @returns {{ north: number, south: number, east: number, west: number } | null}
	 */
	function getBoundingBox() {
		if (!mapProvider) {
			throw new Error('Map provider is not initialized');
		}
		return mapProvider.getBoundingBox();
	}

	/**
	 * @param {number} lat
	 * @param {number} lng
	 * @param {number} zoomLevel
	 * @param {boolean} [firstCall] - Ask for the stops around the point if the map has no extent yet
	 * @returns {Promise<import('onebusaway-sdk/resources/stops-for-location').StopsForLocationListResponse | null>}
	 */
	async function loadStopsForLocation(lat, lng, zoomLevel, firstCall = false) {
		const normalizedLng = normalizeLongitude(lng);
		const boundingBox = getBoundingBox();
		if (!boundingBox && firstCall) {
			const response = await fetch(
				`/api/oba/stops-for-location?lat=${lat}&lng=${normalizedLng}&radius=2500`
			);
			if (!response.ok) {
				throw new Error('Failed to fetch locations');
			}
			return await response.json();
		}

		if (!boundingBox) {
			// A provider can briefly have no valid extent while initializing or
			// tearing down. Never turn that into a Null Island stop request.
			return null;
		}
		const latSpan = boundingBox.north - boundingBox.south;
		const lngSpan = longitudeSpan(boundingBox);
		const key = cacheKey(zoomLevel, boundingBox);

		if (stopsCache.has(key)) {
			console.debug('Stop cache hit: ', key);
			return stopsCache.get(key);
		} else {
			console.debug('Stop cache miss: ', key);
		}

		// No radius: OBA servers use it instead of the spans, so zooming in would keep
		// returning the same crowded circle and never the stops left out of it.
		const response = await fetch(
			`/api/oba/stops-for-location?lat=${lat}&lng=${normalizedLng}&latSpan=${latSpan}&lngSpan=${lngSpan}`
		);

		if (!response.ok) {
			throw new Error('Failed to fetch locations');
		}

		const stopsForLocation = await response.json();
		if (!isDestroyed) stopsCache.set(key, stopsForLocation);

		return stopsForLocation;
	}

	async function initMap() {
		if (!mapProvider) return;
		try {
			// Use URL-provided coordinates if available, otherwise where the region opens
			let { lat: mapCenterLat, lng: mapCenterLng } = initialCoords ?? region.start;

			await mapProvider.initMap(mapElement, {
				lat: mapCenterLat,
				lng: mapCenterLng
			});
			if (isDestroyed) return;

			// A region picked while the map was being made: there was no map to fly.
			if (isHeadingToRegion) {
				isHeadingToRegion = false;
				({ lat: mapCenterLat, lng: mapCenterLng } = region.center);
				mapProvider.setCenter({ lat: mapCenterLat, lng: mapCenterLng });
			}

			mapInstance = mapProvider;
			onMapReady();
			reportWhenDrawn(mapProvider);

			// `initialCoords` only says where to center the map — it's a deep-linked
			// stop or ?lat/?lng, never a geolocation fix. Don't drop a "you are here"
			// dot on it or seed the userLocation store (which feeds the analytics
			// distance-to-stop bucket) with coordinates that aren't the user's.

			debouncedLoadMarkers = debounce(async () => {
				isHeadingToRegion = false;
				noteFittedView();
				if (!isDestroyed) followRegionUnderMap();
				if (isDestroyed || mapMode !== Modes.NORMAL || !mapInstance) {
					return;
				}

				if (!mapInstance.getCenter()) return;
				viewportTick += 1;
				await refreshStops();
				if (!isDestroyed) reportView();
			}, 300);

			// Before the first stops load, which can take a while: a move made meanwhile,
			// to a shared stop or another region, must not be missed.
			mapProvider.eventListeners(mapInstance, () => {
				// Stops already loaded needn't wait for the map to settle.
				syncMarkers();
				debouncedLoadMarkers?.();
			});

			// Shared trip links enter trip-plan mode immediately; loading region-center
			// stops here would race with the itinerary and leave stray markers on the map.
			if (!startInTripPlanMode) {
				await loadStopsAndAddMarkers(mapCenterLat, mapCenterLng, true, mapInstance.getZoom());
				viewportTick += 1;
			}

			if (isDestroyed) return;
			reportView();

			if (tripPlannerEnabled()) {
				mapProvider.enableContextMenu();
			}

			if (browser) {
				window.addEventListener('themeChange', handleThemeChange);
			}
		} catch (error) {
			console.error('Error initializing map:', error);
			if (!isDestroyed && !mapInstance) onMapFailed();
		}
	}

	// Set while the map works but has no streets to show.
	let isBasemapMissing = $state(false);

	/** @param {import('$lib/types').MapProvider} provider */
	async function reportWhenDrawn(provider) {
		try {
			await provider.whenDrawn();
			if (isDestroyed) return;
			isBasemapMissing = false;
			onMapShown();
		} catch (error) {
			if (isDestroyed) return;
			console.error('Error loading the basemap:', error);
			// Only OpenStreetMap's provider can tell that its streets are missing.
			if (!('reloadBasemap' in provider)) return onMapFailed();
			isBasemapMissing = true;
			onMapFailed(() => {
				provider.reloadBasemap();
				reportWhenDrawn(provider);
			});
		}
	}

	const MIN_NEARBY_ZOOM = 13;
	/**
	 * With less of the map than this in view, a sheet is all but covering it. A phone on
	 * its side can have under 100 above a half-open sheet, where the map can still be panned.
	 */
	const MIN_OPEN_HEIGHT_PX = 60;

	/** What panels and sheets leave of the map. @type {HTMLElement | undefined} */
	let openArea = $state();
	let isMapOpen = $state(true);
	/** Whether the last place reported still stands: not once another region is picked. */
	let hasReportedView = false;
	/** Until then, the first stops are still loading, and a report follows them. */
	let hasFirstReport = false;

	/**
	 * How far the middle of the open area is from the middle of the whole map, in pixels.
	 * None under a sheet that covers the map: the sliver left is at its very edge.
	 */
	function openAreaOffset() {
		if (!openArea || !mapElement || !isMapOpen) return { x: 0, y: 0 };
		const open = openArea.getBoundingClientRect();
		const whole = mapElement.getBoundingClientRect();
		return {
			x: open.left + open.width / 2 - (whole.left + whole.width / 2),
			y: open.top + open.height / 2 - (whole.top + whole.height / 2)
		};
	}

	/** Whether the open area was resized, or changed sides, while another panel was open. */
	let hasMissedResize = false;
	const reportSoon = debounce(() => {
		// Not hasReportedView: a region picked again, with the map there already, may never
		// be followed by the map settling. If it's on its way, settling corrects this.
		if (isDestroyed || !hasFirstReport) return;
		hasMissedResize = !isHome;
		// A sheet that has just covered the map leaves the list as it is, even while
		// hasReportedView is false. Uncovering it is another resize.
		if (isHome && isMapOpen) reportView();
	}, 300);

	// Resizing a phone's sheet moves the middle of what's left of the map. Other panels'
	// sheets differ in height, but the home panel should come back to what it had.
	$effect(() => {
		if (!openArea) return;
		const observer = new ResizeObserver(([{ contentRect }]) => {
			isMapOpen = contentRect.height >= MIN_OPEN_HEIGHT_PX;
			reportSoon();
		});
		observer.observe(openArea);
		// Another language can put the panel on the other side, with as much map left.
		const directionObserver = new MutationObserver(reportSoon);
		directionObserver.observe(document.documentElement, { attributeFilter: ['dir'] });
		return () => {
			observer.disconnect();
			directionObserver.disconnect();
			reportSoon.cancel();
		};
	});

	// The home sheet can be just as high as the one it replaces, which resizes nothing,
	// while the last place reported is from when that one had another height.
	$effect(() => {
		if (isHome && hasMissedResize) reportSoon();
	});

	function reportView() {
		if (!mapInstance) return;
		// Under a sheet at its full height, the list stays that of the last place in view.
		if (hasReportedView && !isMapOpen) return;
		// Not getZoom: a custom ArcGIS basemap can number its levels any way, or not at all.
		// The bit extra is for whole levels that ArcGIS works out as a hair less.
		const scaleZoom = mapInstance.getScaleZoom();
		const mapCenter = scaleZoom + 0.1 >= MIN_NEARBY_ZOOM ? mapInstance.getCenter() : null;
		const center = mapCenter && placeAtOffset(mapCenter, openAreaOffset(), scaleZoom);
		// A load that ends while the map is still on its way there is of some other place.
		hasReportedView = !isHeadingToRegion;
		hasFirstReport = true;
		onViewSettled(center ? { lat: center.lat, lng: normalizeLongitude(center.lng) } : null);
	}

	/** Loads the stops in the current view. */
	async function refreshStops() {
		const center = mapInstance?.getCenter();
		if (!center) return;
		await loadStopsAndAddMarkers(center.lat, center.lng, false, mapInstance?.getZoom());
	}

	/**
	 * Never rejects: a failed load is reported to the rider, and must not stop the
	 * rest of the map from being set up.
	 * @param {number} lat
	 * @param {number} lng
	 * @param {boolean} [firstCall]
	 * @param {number} [zoomLevel]
	 * @returns {Promise<void>}
	 */
	async function loadStopsAndAddMarkers(lat, lng, firstCall = false, zoomLevel = 15) {
		const thisLoad = ++latestStopLoad;
		let stopsData;
		try {
			stopsData = await loadStopsForLocation(lat, lng, zoomLevel, firstCall);
		} catch (error) {
			console.error('Error loading stops:', error);
			if (!isDestroyed && thisLoad === latestStopLoad) failedStopLoads += 1;
			return;
		}
		if (isDestroyed || !stopsData) return;
		if (thisLoad === latestStopLoad) {
			failedStopLoads = 0;
			stopsLimited = !!stopsData.data.limitExceeded;
		}
		const newStops = stopsData.data.list;
		const routeReference = stopsData.data.references.routes || [];

		const routeLookup = new Map(routeReference.map((route) => [route.id, route]));

		// merge the stops routeIds with the route data and deduplicate efficiently
		newStops.forEach((stop) => {
			/** @type {import('$lib/types').Stop} */
			const stopWithRoutes = stop;
			if (!allStopsMap.has(stopWithRoutes.id)) {
				stopWithRoutes.routes =
					stopWithRoutes.routeIds
						?.map((routeId) => routeLookup.get(routeId))
						.filter((route) => route !== undefined) || [];
				allStopsMap.set(stopWithRoutes.id, stopWithRoutes);
			}
		});

		allStops = Array.from(allStopsMap.values());
	}

	function clearAllMarkers() {
		if (pendingMarkerSync !== null) {
			cancelAnimationFrame(pendingMarkerSync);
			pendingMarkerSync = null;
		}
		if (mapInstance && mapInstance.clearAllStopMarkers) {
			mapInstance.clearAllStopMarkers();
		}
	}

	/**
	 * Draws the stops in or near the view, and takes away the rest. Opening or closing a
	 * stop redraws every marker there is, so those left behind everywhere the rider has
	 * been would hold up the answer to a click: in Safari, a thousand of them for over
	 * a second.
	 *
	 * Done once, before the next paint, however often it's asked for: Google's map does
	 * all the way through a pan.
	 */
	function syncMarkers() {
		pendingMarkerSync ??= requestAnimationFrame(() => {
			pendingMarkerSync = null;
			// Something else may have taken the stops' place since.
			if (isDestroyed || !mapInstance || !showsStops) return;
			const activeMap = mapInstance;

			// A saved favorite opens before its routes are known. Redraw its pin once they
			// are, since they pick its icon. The stop may have been closed by then.
			for (const id of pinsWithoutRoutes) {
				const known = allStopsMap.get(id) ?? (stop?.id === id ? stop : null);
				if (known?.routes?.length) {
					activeMap.removeMarker(activeMap.getMarker(id));
					pinsWithoutRoutes.delete(id);
				}
			}

			// The open stop always gets a pin, even when the server left it out of a
			// crowded area's stops or a shared link opened it before they loaded.
			const candidates = stop && !allStopsMap.has(stop.id) ? [...allStops, stop] : allStops;
			const isNear = nearView(activeMap.getBoundingBox());
			for (const s of candidates) {
				if (s.id === stop?.id || isNear(s)) addMarker(s);
				else if (activeMap.hasMarker(s.id)) activeMap.removeMarker(activeMap.getMarker(s.id));
			}
		});
	}

	/** @param {import('$lib/types').Stop} s */
	function addMarker(s) {
		if (isDestroyed || !mapInstance || !showsStops) {
			return;
		}

		if (mapInstance.hasMarker(s.id)) {
			return;
		}

		// Check if this marker should be highlighted (if it's the currently selected stop)
		const shouldHighlight = stop && s.id === stop.id;
		const isInteractive = () => !stop || stop.id === s.id;

		// Seeded here rather than patched after syncMarkers, which defers creation
		// into a rAF — a later setStopEmphasis() would iterate a markersMap that doesn't
		// hold these markers yet, and stops panned in mid-selection would stay full pins.
		const tier = stop
			? (emphasisByStopId.get(s.id) ?? { emphasis: 'hidden', dotColor: null })
			: null;

		if (shouldHighlight && !s.routes?.length) pinsWithoutRoutes.add(s.id);

		const markerObj = mapInstance.addMarker({
			position: { lat: s.lat, lng: s.lon },
			stop: s,
			isHighlighted: shouldHighlight,
			isInteractive,
			emphasis: shouldHighlight ? 'full' : (tier?.emphasis ?? 'full'),
			// Gated the same way as emphasis: a selected stop always renders as a full
			// pin, so a leftover ring color here would be dead data — but leaving it
			// non-null was an easy trap for a future reader to assume it's live.
			dotColor: shouldHighlight ? null : (tier?.dotColor ?? null),
			onClick: () => {
				handleStopMarkerSelect(s);
			}
		});

		return markerObj;
	}

	// Zooms at least this far, so one tap is useful from a wide view.
	const STOPS_ZOOM = 14;

	function zoomToShowStops() {
		if (!mapInstance) return;
		mapInstance.zoomBy(Math.max(1, STOPS_ZOOM - mapInstance.getZoom()));
	}

	/** @param {Event} event */
	function handleThemeChange(event) {
		if (!(event instanceof CustomEvent) || !mapInstance) return;
		const { darkMode } = /** @type {CustomEvent<{ darkMode: boolean }>} */ (event).detail;
		const isReloading = mapInstance.setTheme(darkMode ? 'dark' : 'light');
		// The other theme's streets may arrive where these didn't, or the other way around.
		if (isReloading) reportWhenDrawn(mapInstance);
	}

	/**
	 * @param {number} latitude
	 * @param {number} longitude
	 */
	function handleLocationObtained(latitude, longitude) {
		if (!mapInstance) return;
		// Where the map settles now is the rider's place, and not the routes'.
		isFittingNetwork = false;
		mapInstance.setCenter({ lat: latitude, lng: longitude });
		mapInstance.addUserLocationMarker({ lat: latitude, lng: longitude });
		userLocation.set({ lat: latitude, lng: longitude });
		confirmRegionAt(latitude, longitude);
	}

	// Store event handlers for proper cleanup
	/** @type {(() => void) | null} */
	let planTripHandler = null;
	/** @type {(() => void) | null} */
	let tabSwitchHandler = null;
	/** @type {(() => void) | null} */
	let regionChosenHandler = null;

	onMount(async () => {
		isDestroyed = false;
		// Before the map is ready: a region can be picked while it still loads.
		regionChosenHandler = () => {
			isHeadingToRegion = true;
			hasReportedView = false;
			// A shared trip that was still to open doesn't: see SearchPane.
			isTripPlanModeActive = false;
		};
		window.addEventListener('regionChosen', regionChosenHandler);
		await initMap();
		if (isDestroyed) return;
		isMapLoaded.set(true);
		if (browser) {
			const darkMode = document.documentElement.classList.contains('dark');

			// Store handlers for cleanup
			planTripHandler = () => {
				isTripPlanModeActive = true;
			};
			tabSwitchHandler = () => {
				isTripPlanModeActive = false;
			};
			window.addEventListener('planTripTabClicked', planTripHandler);
			window.addEventListener('tabSwitched', tabSwitchHandler);

			const event = new CustomEvent('themeChange', { detail: { darkMode } });
			window.dispatchEvent(event);
		}
	});

	onDestroy(() => {
		isDestroyed = true;
		isMapLoaded.set(false);
		debouncedLoadMarkers?.cancel?.();
		debouncedLoadMarkers = null;

		if (browser) {
			window.removeEventListener('themeChange', handleThemeChange);

			if (planTripHandler) window.removeEventListener('planTripTabClicked', planTripHandler);
			if (tabSwitchHandler) window.removeEventListener('tabSwitched', tabSwitchHandler);
			if (regionChosenHandler) window.removeEventListener('regionChosen', regionChosenHandler);
		}

		if (modeChangeTimeout) {
			clearTimeout(modeChangeTimeout);
		}

		if (pendingMarkerSync !== null) {
			cancelAnimationFrame(pendingMarkerSync);
			pendingMarkerSync = null;
		}

		clearAllMarkers();
		mapProvider?.destroy?.();

		allStopsMap.clear();
		stopsCache.clear();
	});
</script>

<div class="map-container">
	<div id="map" bind:this={mapElement}></div>

	{#if mapInstance}
		<OnDemandZonesLayer
			mapProvider={mapInstance}
			active={mapMode === Modes.NORMAL}
			{viewportTick}
		/>
		<!-- OpenStreetMap's provider draws the routes as part of the streets. Without those,
		     the stops stay. -->
		<NetworkLayer
			mapProvider={mapInstance}
			regionId={region.id}
			view={mapMode === Modes.NORMAL && !isBasemapMissing ? network : null}
			onShown={(isShown) => (isNetworkShown = isShown)}
			onFit={handleNetworkFit}
		/>
	{/if}

	{#if mapInstance && stop && activeRoutes.length > 0}
		<StopRoutesLayer
			mapProvider={mapInstance}
			{activeRoutes}
			{routeColors}
			vehicles={stopVehicles}
			promotedRouteId={selectedRoute?.id ?? null}
			{highlightedTripId}
			{highlightedVehicleId}
			{pointedVehicleKey}
			{pointedRouteId}
			{cardVehicleKey}
			{onVehicleSelect}
			{onVehiclePoint}
			{onRoutePoint}
			{onCardClose}
			{getCardPadding}
			bind:routeStopIds
		/>
	{/if}

	<!-- RouteMap opens with clearAllPolylines() + removeStopMarkers(), which would
	     wipe the stop-selection layer. While a stop is selected, StopRoutesLayer
	     owns the map instead and expansion just promotes a route. -->
	{#if selectedTrip && showRouteMap && !stop}
		<RouteMap mapProvider={mapInstance} tripId={selectedTrip?.tripId} currentSelectedStop={stop} />
	{/if}
</div>

<div
	bind:this={openArea}
	class="pointer-events-none absolute inset-x-0 top-0 bottom-[var(--sheet-inset,var(--first-sheet-height,0px))] z-4 flex items-center justify-center md:start-(--panel-width) md:bottom-0"
>
	<div
		class="transition-opacity duration-200 data-[shown=false]:opacity-0 motion-reduce:transition-none"
		data-testid="map-center-mark"
		data-shown={isCenterMarked && isMapOpen}
	>
		<MapCenterMark class="size-9" isOnMap />
	</div>
</div>

<div class="controls">
	{#if stopsLimited && isBrowsingMap}
		<!-- Centered on what the panel leaves of the map. Long translations wrap. -->
		<div
			class="absolute bottom-[calc(var(--sheet-inset,0px)+1.75rem)] left-1/2 z-5 w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 rounded-lg glass md:bottom-6 md:left-[calc(50%+var(--panel-width)/2)] md:max-w-[calc(100%-var(--panel-width)-8rem)] md:rtl:left-[calc(50%-var(--panel-width)/2)]"
		>
			<Button
				class="h-auto min-h-8 py-1 whitespace-normal"
				onclick={zoomToShowStops}
				size="sm"
				variant="outline"
			>
				<ZoomIn />
				{$t('map.zoom_in_for_all_stops')}
			</Button>
		</div>
	{/if}

	<!-- Google and ArcGIS place the zoom buttons higher, above their attribution bars. -->
	<LocationButton
		class={cn(
			(PUBLIC_OBA_MAP_PROVIDER === MapSource.ArcGIS ||
				PUBLIC_OBA_MAP_PROVIDER === MapSource.Google) &&
				'md:bottom-32',
			isBelowSearchButton && 'max-md:top-14 max-md:[&_button]:rounded-t-none'
		)}
		{handleLocationObtained}
	/>
</div>

<style>
	.map-container {
		position: relative;
		height: 100%;
		width: 100%;
		z-index: 1;
	}
	#map {
		height: 100%;
		width: 100%;
	}
</style>
