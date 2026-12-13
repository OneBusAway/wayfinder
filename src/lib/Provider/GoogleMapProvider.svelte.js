/* eslint-disable no-restricted-syntax */
import { loadGoogleMapsLibrary, createMap, nightModeStyles } from '$lib/googleMaps';
import './../../assets/styles/google-map.css';
import StopMarker from '$components/map/StopMarker.svelte';
import { faBus } from '@fortawesome/free-solid-svg-icons';
import {
	RouteType,
	routePriorities,
	prioritizedRouteTypeForDisplay,
	SHOW_ROUTE_LABELS_AT_ZOOM
} from '$config/routeConfig';
import { COLORS } from '$lib/colors';
import { polylineArrowColor } from '$lib/colorUtils';
import PopupContent from '$components/map/PopupContent.svelte';
import ContextMenuPopup from '$components/map/ContextMenuPopup.svelte';
import VehiclePopupContent from '$components/map/VehiclePopupContent.svelte';
import { createVehicleIconSvg, iconHeight, iconWidth } from '$lib/MapHelpers/generateVehicleIcon';
import { animateMarkerTo, cancelMarkerAnimation } from '$lib/MapHelpers/animateMarker';
import TripPlanPinMarker from '$components/trip-planner/tripPlanPinMarker.svelte';
import { mount, unmount } from 'svelte';
import { buildVehiclePopupData } from '$lib/vehicleUtils';
import { ROUTE_PANE } from '$lib/mapPanes.js';
import { polygonsOf, orientRing } from '$lib/MapHelpers/zoneGeometry.js';

// Google orders polylines by zIndex rather than by pane. Same contract as the
// OSM panes: every casing below every colored stroke, promoted above its peers.
const ROUTE_LAYER_Z_INDEX = {
	[ROUTE_PANE.CASING]: 10,
	[ROUTE_PANE.LINE]: 20,
	[ROUTE_PANE.PROMOTED]: 30,
	[ROUTE_PANE.PROGRESS]: 40
};

// Zones draw under every route casing (10) so routes stay legible over them.
const ZONE_Z_INDEX = 5;

export default class GoogleMapProvider {
	constructor(apiKey, handleStopMarkerSelect) {
		this.apiKey = apiKey;
		this.map = null;
		this.globalInfoWindow = null;
		this.popupContentComponent = null;
		// bookkeeping, not read reactively
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.stopsMap = new Map();
		this.stopMarkers = [];
		// Route-drawn stop markers (addStopRouteMarker), keyed by stop id. Kept
		// separate from markersMap so drawing a route never clobbers the reactive
		// props handle addMarker put there for the same stop — see openStopMarker
		// for the anchor-resolution fallback this implies.
		// bookkeeping, not read reactively
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.routeStopMarkers = new Map();
		this.vehicleMarkers = [];
		// bookkeeping, not read reactively
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.markersMap = new Map();
		this.handleStopMarkerSelect = handleStopMarkerSelect;
		this.polylines = []; // Track all polylines for easy cleanup
		this.polygons = []; // On-demand zones, kept apart from polylines
		this.showStopsRoutesAtZoom = SHOW_ROUTE_LABELS_AT_ZOOM;
		this.routeLabelsVisible = false;
		this.contextMenuInfoWindow = null;
		this.contextMenuComponent = null;
		this.userLocationMarker = null;
		this._darkTheme = false;
		this._dimmed = false;
		this.userTrackingPolyline = null;
		this.routeProgressPolyline = null;
	}

	async initMap(element, options) {
		// Load the Google Maps library
		loadGoogleMapsLibrary(this.apiKey);

		// Wait for the Google Maps API to be fully loaded
		await new Promise((resolve) => {
			const checkGoogleMaps = () => {
				if (window.google && window.google.maps) {
					resolve();
				} else {
					setTimeout(checkGoogleMaps, 100);
				}
			};
			checkGoogleMaps();
		});

		// Use the createMap function from googleMaps.js
		this.map = await createMap({
			element,
			lat: options.lat,
			lng: options.lng
		});
		// Keep createPolyline synchronous across providers. The geometry library is
		// the only Google constructor it needs after map initialization.
		await window.google.maps.importLibrary('geometry');

		// Update route labels (on stops) visibility on zoom changes
		this.map.addListener('zoom_changed', () => {
			this.updateMarkersRouteLabelVisibility();
		});
	}

	eventListeners(mapInstance, debouncedLoadMarkers) {
		mapInstance.addListener('dragend', debouncedLoadMarkers);
		mapInstance.addListener('zoom_changed', debouncedLoadMarkers);
		mapInstance.addListener('center_changed', debouncedLoadMarkers);
	}

	addMarker(options) {
		try {
			if (this.markersMap.has(options.stop.id)) {
				return this.markersMap.get(options.stop.id);
			}

			let icon = options.icon || faBus;

			if (!options.icon && options.stop.routes && options.stop.routes.length > 0) {
				const routeTypes = options.stop.routes.map((r) => r.type);
				let prioritizedType = RouteType.UNKNOWN;

				for (const priority of routePriorities) {
					if (routeTypes.includes(priority)) {
						prioritizedType = priority;
						break;
					}
				}

				icon = prioritizedRouteTypeForDisplay(prioritizedType);
			}

			const container = document.createElement('div');
			document.body.appendChild(container);

			const props = $state({
				stop: options.stop,
				icon: icon,
				onClick: options.onClick,
				isHighlighted: options.isHighlighted ?? false,
				isInteractive: options.isInteractive,
				showRoutesLabel: this.map.getZoom() >= this.showStopsRoutesAtZoom,
				emphasis: options.emphasis ?? 'full',
				dotColor: options.dotColor ?? null
			});

			const marker = mount(StopMarker, {
				target: container,
				props
			});

			this.markersMap.set(options.stop.id, marker);

			const overlay = new google.maps.OverlayView();
			overlay.onAdd = function () {
				this.getPanes().overlayMouseTarget.appendChild(container);
			};
			overlay.draw = function () {
				const projection = this.getProjection();
				const position = projection.fromLatLngToDivPixel(options.position);
				container.style.left = position.x - 20 + 'px';
				container.style.top = position.y - 20 + 'px';
				container.style.position = 'absolute';
				container.style.zIndex = '1000';
			};
			overlay.onRemove = function () {
				container.parentNode.removeChild(container);
			};
			overlay.setMap(this.map);

			const markerObj = { overlay, element: container, props };
			this.markersMap.set(options.stop.id, markerObj);

			return markerObj;
		} catch (error) {
			console.error('Error adding marker:', error);
			return null;
		}
	}

	removeMarker(markerObj) {
		if (!markerObj) return;

		if (markerObj.marker) {
			markerObj.marker.setMap(null);
		}
		if (markerObj.overlay) {
			markerObj.overlay.setMap(null);
		}
		if (markerObj.element && markerObj.element.parentNode) {
			markerObj.element.parentNode.removeChild(markerObj.element);
		}

		for (const [stopId, storedMarker] of this.markersMap.entries()) {
			if (storedMarker === markerObj) {
				this.markersMap.delete(stopId);
				break;
			}
		}
	}

	hasMarker(stopId) {
		return this.markersMap.has(stopId);
	}

	getMarker(stopId) {
		return this.markersMap.get(stopId);
	}

	clearAllStopMarkers() {
		if (!this.map) return;

		// Clear the main stop markers
		for (const marker of this.markersMap.values()) {
			this.removeMarker(marker);
		}
		this.markersMap.clear();
	}

	updateMarkersRouteLabelVisibility() {
		if (!this.map) return;

		const shouldShow = this.map.getZoom() >= this.showStopsRoutesAtZoom;

		if (this.routeLabelsVisible === shouldShow) return;

		this.routeLabelsVisible = shouldShow;

		// Batch update all markers
		for (const marker of this.markersMap.values()) {
			if (marker?.props) {
				marker.props.showRoutesLabel = shouldShow;
			}
		}
	}

	addStopRouteMarker(stop, stopTime = null) {
		const marker = new google.maps.Marker({
			position: { lat: stop.lat, lng: stop.lon },
			map: this.map,
			title: stop.name,
			icon: {
				path: google.maps.SymbolPath.CIRCLE,
				scale: 5,
				fillColor: '#FFFFFF',
				fillOpacity: 1,
				strokeWeight: 1,
				strokeColor: '#000000'
			}
		});

		this.stopsMap.set(stop.id, stop);

		marker.addListener('click', () => this.openStopMarker(stop, stopTime));

		// Deliberately not markersMap: a stop drawn as part of a route can already
		// have a StopMarker entry there (with a reactive `props` handle used by
		// setStopEmphasis/highlightMarker/etc.); overwriting it with this bare
		// google.maps.Marker would silently break emphasis for that stop.
		this.routeStopMarkers.set(stop.id, marker);
		this.stopMarkers.push(marker);
	}

	openStopMarker(stop, stopTime = null) {
		this.closeContextMenu();

		if (this.globalInfoWindow) {
			this.globalInfoWindow.close();
		}

		if (this.popupContentComponent) {
			unmount(this.popupContentComponent);
		}

		const popupContainer = document.createElement('div');

		this.popupContentComponent = mount(PopupContent, {
			target: popupContainer,
			props: {
				stop,
				arrivalTime: stopTime ? stopTime.arrivalTime : null,
				handleStopMarkerSelect: () => this.handleStopMarkerSelect(stop)
			}
		});

		this.globalInfoWindow = new google.maps.InfoWindow({
			content: popupContainer
		});

		// Route-drawn stops anchor to their routeStopMarkers entry; fall back to
		// markersMap for stops opened via their own StopMarker overlay.
		const anchor = this.routeStopMarkers.get(stop.id) ?? this.markersMap.get(stop.id);
		this.globalInfoWindow.open(this.map, anchor);
	}

	updatePopupContent(stop, arrivalTime = null) {
		if (this.popupContentComponent && this.globalInfoWindow) {
			// Unmount and remount the component with new props
			unmount(this.popupContentComponent);

			const popupContainer = this.globalInfoWindow.getContent();

			this.popupContentComponent = mount(PopupContent, {
				target: popupContainer,
				props: {
					stop,
					arrivalTime: arrivalTime,
					handleStopMarkerSelect: () => this.handleStopMarkerSelect(stop)
				}
			});
		}
	}

	highlightMarker(stopId) {
		const marker = this.markersMap.get(stopId);
		if (!marker) return;

		marker.props.isHighlighted = true;
	}

	unHighlightMarker(stopId) {
		const marker = this.markersMap.get(stopId);
		if (!marker) return;

		marker.props.isHighlighted = false;
	}

	/**
	 * Applies marker prominence across the map. Called by the map layer whenever the
	 * selection or the drawn route set changes.
	 *
	 * @param {Map<string, {emphasis: string, dotColor: string|null}>} byStopId
	 * @param {'full'|'muted'} defaultEmphasis - for stops not in byStopId
	 * @param {string|null} selectedStopId - always rendered as the full pin
	 */
	setStopEmphasis(byStopId, defaultEmphasis = 'full', selectedStopId = null) {
		for (const [stopId, marker] of this.markersMap) {
			// Defensive: every markersMap entry should be a StopMarker handle with a
			// reactive props object (addStopRouteMarker keeps its bare markers in
			// routeStopMarkers instead), but skip gracefully if that ever changes.
			if (!marker?.props) continue;

			if (stopId === selectedStopId) {
				marker.props.emphasis = 'full';
				marker.props.dotColor = null;
				continue;
			}

			const tier = byStopId.get(stopId);
			marker.props.emphasis = tier?.emphasis ?? defaultEmphasis;
			marker.props.dotColor = tier?.dotColor ?? null;
		}
	}

	resetStopEmphasis() {
		for (const marker of this.markersMap.values()) {
			if (!marker?.props) continue;
			marker.props.emphasis = 'full';
			marker.props.dotColor = null;
		}
	}

	removeStopMarkers() {
		this.stopMarkers.forEach((marker) => {
			marker.setMap(null);
		});
		this.stopMarkers = [];
		this.routeStopMarkers.clear();
	}

	addPinMarker(position, text) {
		const container = document.createElement('div');
		document.body.appendChild(container);

		mount(TripPlanPinMarker, {
			target: container,
			props: {
				text: text
			}
		});

		const overlay = new google.maps.OverlayView();

		overlay.onAdd = function () {
			this.getPanes().overlayMouseTarget.appendChild(container);
		};

		overlay.draw = function () {
			const projection = this.getProjection();
			const pos = projection.fromLatLngToDivPixel(
				new google.maps.LatLng(position.lat, position.lng)
			);
			container.style.left = `${pos.x - 16}px`;
			container.style.top = `${pos.y - 50}px`;
			container.style.position = 'absolute';
			container.style.zIndex = '1000';
		};

		overlay.onRemove = function () {
			container.parentNode.removeChild(container);
		};

		overlay.setMap(this.map);

		return { overlay, element: container };
	}

	removePinMarker(marker) {
		if (!marker) {
			return;
		}

		if (marker.overlay) {
			marker.overlay.setMap(null);
		}

		if (marker.element && marker.element.parentNode) {
			marker.element.parentNode.removeChild(marker.element);
		}
	}

	addVehicleMarker(vehicle, activeTrip, routeType, isHighlighted = false, routeColor = undefined) {
		if (!this.map) return null;

		let color = routeColor || undefined; // null/'' → createVehicleIconSvg blue default
		if (!vehicle.predicted) {
			color = COLORS.VEHICLE_REAL_TIME_OFF;
		}

		const vehicleIconSvg = createVehicleIconSvg(
			vehicle?.orientation,
			color,
			routeType,
			isHighlighted,
			this._darkTheme
		);
		const icon = {
			url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(vehicleIconSvg)}`,
			scaledSize: new google.maps.Size(iconWidth, iconHeight),
			anchor: new google.maps.Point(iconWidth / 2, iconHeight / 2)
		};

		const marker = new google.maps.Marker({
			position: { lat: vehicle.position.lat, lng: vehicle.position.lon },
			map: this.map,
			icon: icon,
			zIndex: isHighlighted ? 2000 : 1000
		});

		this.vehicleMarkers.push(marker);
		marker.vehicleIconOptions = {
			orientation: vehicle?.orientation,
			color,
			routeType,
			isHighlighted
		};

		const vehicleData = $state(buildVehiclePopupData(vehicle, activeTrip, this.stopsMap));

		marker.vehicleData = vehicleData;

		marker.popupComponent = null;
		marker.infoWindow = new google.maps.InfoWindow();

		// Mount on open and unmount on close, as the Leaflet provider does. The
		// popup runs a timer while mounted, so an instance per marker would keep
		// ticking for every vehicle ever drawn.
		marker.addListener('click', () => this._openVehiclePopup(marker));
		for (const event of ['closeclick', 'close']) {
			marker.infoWindow.addListener?.(event, () => this._unmountVehiclePopup(marker));
		}

		return marker;
	}

	_openVehiclePopup(marker) {
		this._unmountVehiclePopup(marker);

		const popupContainer = document.createElement('div');
		marker.popupComponent = mount(VehiclePopupContent, {
			target: popupContainer,
			props: marker.vehicleData
		});

		marker.infoWindow.setContent(popupContainer);
		marker.infoWindow.open(this.map, marker);
	}

	_unmountVehiclePopup(marker) {
		if (!marker) return;

		if (marker.popupComponent) unmount(marker.popupComponent);
		marker.popupComponent = null;
	}

	updateVehicleMarker(
		marker,
		vehicleStatus,
		activeTrip,
		routeType,
		isHighlighted = false,
		routeColor = undefined
	) {
		if (!this.map || !marker) return;

		const current = marker.getPosition();
		animateMarkerTo(
			marker,
			{ lat: current.lat(), lng: current.lng() },
			{ lat: vehicleStatus.position.lat, lng: vehicleStatus.position.lon },
			(lat, lng) => marker.setPosition({ lat, lng }),
			{ routePaths: this._getRoutePaths() }
		);

		let color = routeColor || undefined; // null/'' → createVehicleIconSvg blue default
		if (!vehicleStatus.predicted) {
			color = COLORS.VEHICLE_REAL_TIME_OFF;
		}

		marker.vehicleIconOptions = {
			orientation: vehicleStatus.orientation,
			color,
			routeType,
			isHighlighted
		};
		this._setVehicleMarkerIcon(marker);
		marker.setZIndex(isHighlighted ? 2000 : 1000);

		Object.assign(
			marker.vehicleData,
			buildVehiclePopupData(vehicleStatus, activeTrip, this.stopsMap)
		);
	}

	_setVehicleMarkerIcon(marker) {
		const { orientation, color, routeType, isHighlighted } = marker.vehicleIconOptions;
		const vehicleIconSvg = createVehicleIconSvg(
			orientation,
			color,
			routeType,
			isHighlighted,
			this._darkTheme
		);
		marker.setIcon({
			url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(vehicleIconSvg)}`,
			scaledSize: new google.maps.Size(iconWidth, iconHeight),
			anchor: new google.maps.Point(iconWidth / 2, iconHeight / 2)
		});
	}

	_refreshVehicleMarkerIcons() {
		for (const marker of this.vehicleMarkers) {
			if (marker.vehicleIconOptions) {
				this._setVehicleMarkerIcon(marker);
			}
		}
	}

	removeVehicleMarker(marker) {
		if (!marker) return;

		cancelMarkerAnimation(marker);
		marker.infoWindow?.close();
		this._unmountVehiclePopup(marker);
		marker.setMap(null);

		const index = this.vehicleMarkers.indexOf(marker);
		if (index > -1) {
			this.vehicleMarkers.splice(index, 1);
		}
	}

	clearVehicleMarkers() {
		if (!this.map) return;

		for (const marker of this.vehicleMarkers) {
			cancelMarkerAnimation(marker);
			marker.infoWindow?.close();
			this._unmountVehiclePopup(marker);
			marker.setMap(null);
		}
		this.vehicleMarkers = [];
	}

	/**
	 * Returns the currently drawn route shapes as plain coordinate arrays, used
	 * to animate vehicles along the route instead of in a straight line.
	 * @returns {Array<Array<{lat:number,lng:number}>>}
	 */
	_getRoutePaths() {
		return this.polylines
			.map((polyline) => polyline.getPath()?.getArray() ?? [])
			.filter((points) => points.length >= 2)
			.map((points) => points.map((ll) => ({ lat: ll.lat(), lng: ll.lng() })));
	}

	cleanupInfoWindow() {
		if (this.globalInfoWindow) {
			this.globalInfoWindow.close();
		}
	}

	setCenter(latLng) {
		this.map.setCenter(latLng);
	}

	getCenter() {
		const center = this.map.getCenter();
		return { lat: center.lat(), lng: center.lng() };
	}

	getZoom() {
		return this.map.getZoom();
	}

	addListener(event, callback) {
		this.map.addListener(event, callback);
	}

	/**
	 * Google replaces the whole `styles` array on setOptions, so theme and dim have
	 * to be composed in one place — otherwise a theme toggle silently drops the dim.
	 *
	 * Caveat (needs manual verification, not testable in jsdom): the dim styler
	 * below uses `saturation`/`lightness`, which Google's style reference defines
	 * as *relative* to the base map style. nightModeStyles() sets *absolute*
	 * `color` on nearly every element instead. Whether a trailing relative styler
	 * visibly dims already-absolute-colored elements is not guaranteed by the
	 * API — add this to the manual dark-mode verification list for a
	 * Google-configured deployment.
	 */
	_applyStyles() {
		// Guard here, at the single choke point both setTheme and setBasemapDimmed
		// pass through: the provider is constructed with this.map = null, and
		// MapView.initMap swallows init failures, so a themeChange -> setTheme ->
		// _applyStyles after a failed Google init must no-op rather than throw on
		// this.map.setOptions. Mirrors OSM's `if (!browser || !this.map) return;`.
		if (!this.map) return;

		const base = this._darkTheme ? nightModeStyles() : [];
		const dim = this._dimmed
			? [
					{
						featureType: 'all',
						elementType: 'all',
						stylers: [{ saturation: -45 }, { lightness: 25 }]
					}
				]
			: [];
		const styles = [...base, ...dim];
		this.map.setOptions({ styles: styles.length ? styles : null });
	}

	setTheme(theme) {
		this._darkTheme = theme === 'dark';
		this._applyStyles();
		this._refreshVehicleMarkerIcons();
		const trackingColor = this._darkTheme ? '#60A5FA' : '#007BFF';
		this.userTrackingPolylines?.forEach((polyline) => {
			polyline.setOptions({ strokeColor: trackingColor });
		});
		this.routeProgressPolyline?.setOptions({ strokeColor: trackingColor });
	}

	setBasemapDimmed(dimmed) {
		// Null-map guard lives in _applyStyles, which both callers pass through.
		this._dimmed = dimmed;
		this._applyStyles();
	}

	/**
	 * Shows the user's location. There is only ever one such marker: repeat calls
	 * move the existing one, so successive location fixes can't leave a trail of
	 * stale blue dots behind.
	 */

	addUserLocationMarker(latLng) {
		if (!this.map) return null;

		if (this.userLocationMarker) {
			this.userLocationMarker.setPosition(latLng);
			return this.userLocationMarker;
		}

		this.userLocationMarker = new google.maps.Marker({
			map: this.map,
			position: latLng,
			title: 'Your Location',
			icon: {
				path: google.maps.SymbolPath.CIRCLE,
				scale: 8,
				fillColor: '#007BFF',
				fillOpacity: 1,
				strokeWeight: 2,
				strokeColor: '#FFFFFF'
			}
		});

		return this.userLocationMarker;
	}

	removeUserLocationMarker() {
		if (!this.userLocationMarker) return;

		this.userLocationMarker.setMap(null);
		this.userLocationMarker = null;
	}

	createRouteProgressPolyline(points) {
		if (typeof window === 'undefined' || !this.map || !window.google?.maps?.Polyline) {
			this.removeRouteProgressPolyline();
			return null;
		}

		const validPoints = Array.isArray(points)
			? points.filter((point) => point && Number.isFinite(point.lat) && Number.isFinite(point.lng))
			: [];

		if (validPoints.length < 2) {
			this.removeRouteProgressPolyline();
			return null;
		}

		const polylineOptions = {
			map: this.map,
			path: validPoints,
			geodesic: true,
			strokeColor: this._darkTheme ? '#60A5FA' : '#007BFF',
			strokeOpacity: 1,
			strokeWeight: 7,
			zIndex: ROUTE_LAYER_Z_INDEX[ROUTE_PANE.PROGRESS]
		};

		if (this.routeProgressPolyline) {
			this.routeProgressPolyline.setPath(validPoints);
			this.routeProgressPolyline.setOptions({
				strokeColor: polylineOptions.strokeColor,
				strokeOpacity: polylineOptions.strokeOpacity,
				strokeWeight: polylineOptions.strokeWeight,
				zIndex: polylineOptions.zIndex
			});
		} else {
			this.routeProgressPolyline = new window.google.maps.Polyline(polylineOptions);
		}

		return this.routeProgressPolyline;
	}

	updateRouteProgressPolyline(points) {
		return this.createRouteProgressPolyline(points);
	}

	removeRouteProgressPolyline() {
		if (!this.routeProgressPolyline) return;
		this.routeProgressPolyline.setMap(null);
		this.routeProgressPolyline = null;
	}

	createUserTrackingPolyline(points) {
		if (typeof window === 'undefined' || !this.map || !window.google?.maps?.Polyline) {
			return null;
		}

		if (!Array.isArray(points) || points.length === 0) return null;

		// Support both the legacy flat array and multiple independent segments.
		const segments = Array.isArray(points[0]) ? points : [points];
		const validSegments = segments.filter(
			(segment) => Array.isArray(segment) && segment.length >= 2
		);

		if (validSegments.length === 0) return null;

		this.userTrackingPolylines ??= [];

		validSegments.forEach((segment, index) => {
			if (this.userTrackingPolylines[index]) {
				this.userTrackingPolylines[index].setPath(segment);
			} else {
				this.userTrackingPolylines[index] = new google.maps.Polyline({
					map: this.map,
					path: segment,
					geodesic: true,
					strokeColor: this._darkTheme ? '#60A5FA' : '#007BFF',
					strokeOpacity: 0.9,
					strokeWeight: 5
				});
			}
		});

		// Remove any obsolete segments.
		while (this.userTrackingPolylines.length > validSegments.length) {
			const obsoletePolyline = this.userTrackingPolylines.pop();
			obsoletePolyline.setMap(null);
		}

		// Preserve the original property for backward compatibility.
		this.userTrackingPolyline = this.userTrackingPolylines[0] ?? null;

		return this.userTrackingPolyline;
	}

	updateUserTrackingPolyline(points) {
		this.createUserTrackingPolyline(points);
	}

	removeUserTrackingPolyline() {
		if (!this.userTrackingPolylines) {
			this.userTrackingPolyline = null;
			return;
		}

		this.userTrackingPolylines.forEach((polyline) => {
			polyline.setMap(null);
		});

		this.userTrackingPolylines = [];
		this.userTrackingPolyline = null;
	}
	/**
	 * Creates a polyline from an encoded shape, returning `null` when the shape
	 * can't be decoded (uniform with the OSM provider).
	 *
	 * The geometry library is loaded in initMap(), so this returns a synchronous
	 * `Polyline|null` handle like the other providers.
	 */
	createPolyline(shape, options = {}) {
		// Backward compat: old callers pass a boolean as the second arg
		if (typeof options === 'boolean') {
			options = { withArrow: options };
		}

		const withArrow = options.withArrow !== undefined ? options.withArrow : true;

		let decodedPath;
		try {
			decodedPath = google.maps.geometry.encoding.decodePath(shape);
		} catch (error) {
			console.error('Failed to decode polyline:', error?.message);
			return null;
		}
		if (!decodedPath || decodedPath.length === 0) {
			console.error('Failed to decode polyline:', shape);
			return null;
		}
		const path = decodedPath.map((point) => ({ lat: point.lat(), lng: point.lng() }));
		const weight = options.weight || 5;

		const polylineOptions = {
			path,
			geodesic: true,
			strokeColor: options.color || COLORS.POLYLINE,
			strokeOpacity: options.dashArray ? 0 : (options.opacity ?? 1.0),
			strokeWeight: weight
		};

		const zIndex = ROUTE_LAYER_Z_INDEX[options.pane];
		if (zIndex !== undefined) {
			polylineOptions.zIndex = zIndex;
		} else if (options.casing) {
			// The casing below always gets an explicit zIndex (its own default or
			// ROUTE_LAYER_Z_INDEX[ROUTE_PANE.CASING]). Google documents no default
			// for PolylineOptions.zIndex, so an explicit casing zIndex beats an
			// unset line zIndex — without this, an unpaned casing:true call would
			// paint the white casing over its own colored line.
			polylineOptions.zIndex = ROUTE_LAYER_Z_INDEX[ROUTE_PANE.LINE];
		}

		const icons = [];

		// Dashed line for walking legs
		if (options.dashArray) {
			icons.push({
				icon: {
					path: 'M 0,-1 0,1',
					strokeOpacity: options.opacity ?? 1.0,
					strokeColor: options.color || COLORS.POLYLINE,
					scale: options.weight || 5
				},
				offset: '0',
				repeat: '20px'
			});
		}

		if (withArrow) {
			const arrowColor = polylineArrowColor(options.color);
			const arrowSymbol = {
				path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
				scale: 2,
				strokeColor: arrowColor,
				strokeWeight: 3,
				fillColor: arrowColor,
				fillOpacity: 1
			};

			icons.push({
				icon: arrowSymbol,
				offset: '100%',
				repeat: '50px'
			});
		}

		if (icons.length > 0) {
			polylineOptions.icons = icons;
		}

		const polyline = new window.google.maps.Polyline(polylineOptions);

		polyline.setMap(this.map);

		// White casing underneath, so the route reads on any basemap tile without a
		// halo hack. Kept off this.polylines (same shape as OSM) so
		// fitToPolylines/getPolylinesCount/_getRoutePaths don't double-count it,
		// and torn down alongside its polyline.
		if (options.casing) {
			polyline._casing = new window.google.maps.Polyline({
				path,
				geodesic: true,
				strokeColor: '#ffffff',
				strokeOpacity: 0.95,
				strokeWeight: weight + 5,
				zIndex: ROUTE_LAYER_Z_INDEX[options.casingPane] ?? ROUTE_LAYER_Z_INDEX[ROUTE_PANE.CASING],
				map: this.map
			});
		}

		this.polylines.push(polyline);

		return polyline;
	}

	// Recolor in place so a theme switch preserves the camera, casing and reveal.
	setPolylineColor(polyline, color) {
		if (!polyline) return;
		const icons = (polyline.get('icons') || []).map((entry) => {
			const isArrow = entry.icon.path === google.maps.SymbolPath.FORWARD_CLOSED_ARROW;
			const iconColor = isArrow ? polylineArrowColor(color) : color || COLORS.POLYLINE;
			return { ...entry, icon: { ...entry.icon, strokeColor: iconColor, fillColor: iconColor } };
		});
		polyline.setOptions({ strokeColor: color || COLORS.POLYLINE, icons });
	}

	/**
	 * Moves an already-drawn polyline to a different stacking layer — used to
	 * promote the expanded arrival's route above its peers. Uniform in intent
	 * with OpenStreetMapProvider.setPolylineLayer, but Google's Polyline
	 * orders purely by `zIndex`, so re-paning is a single option update rather
	 * than a detach/reattach.
	 */
	setPolylineLayer(polyline, pane) {
		if (!this.map || !polyline) return;
		polyline.setOptions({ zIndex: ROUTE_LAYER_Z_INDEX[pane] });
	}

	async removePolyline(polyline) {
		if (polyline && polyline.setMap) {
			polyline.setMap(null);
		}

		if (polyline?._casing) {
			polyline._casing.setMap(null);
			polyline._casing = null;
		}

		// Remove from tracking array
		const index = this.polylines.indexOf(polyline);
		if (index > -1) {
			this.polylines.splice(index, 1);
		}

		return null;
	}

	/**
	 * Clears all polylines from the map and resets the tracking array.
	 * This provides a centralized way to manage polyline cleanup for better state management.
	 */
	clearAllPolylines() {
		// Remove all polylines from the map
		this.polylines.forEach((polyline) => {
			if (polyline && polyline.setMap) {
				polyline.setMap(null);
			}
			if (polyline?._casing) {
				polyline._casing.setMap(null);
				polyline._casing = null;
			}
		});

		this.polylines = [];
	}

	/**
	 * Draws an on-demand zone. Google fills by winding, so exteriors are made
	 * counter-clockwise and holes clockwise.
	 * @param {any} geometry - GeoJSON Polygon or MultiPolygon
	 * @param {{ color?: string, fillOpacity?: number, weight?: number, opacity?: number, halo?: { weight: number, opacity: number } | null, interactive?: boolean, onClick?: () => void }} style
	 */
	createPolygon(geometry, style = {}) {
		if (!this.map || !window.google?.maps) return null;
		const paths = polygonsOf(geometry).flatMap((rings) =>
			rings.map((ring, index) => orientRing(ring, index !== 0).map(([lng, lat]) => ({ lat, lng })))
		);
		if (!paths.length) return null;

		const halo = style.halo
			? new google.maps.Polygon({
					paths,
					...this._zoneHaloOptions(style),
					clickable: false,
					zIndex: ZONE_Z_INDEX - 1,
					map: this.map
				})
			: null;
		const polygon = new google.maps.Polygon({
			paths,
			...this._zoneOptions(style),
			clickable: Boolean(style.interactive),
			zIndex: ZONE_Z_INDEX,
			map: this.map
		});
		polygon._halo = halo;
		if (style.interactive && style.onClick) polygon.addListener('click', () => style.onClick());
		this.polygons.push(polygon);
		return polygon;
	}

	_zoneOptions(style) {
		return {
			strokeColor: style.color,
			strokeOpacity: style.opacity ?? 1,
			strokeWeight: style.weight ?? 2,
			fillColor: style.color,
			fillOpacity: style.fillOpacity ?? 0.2
		};
	}

	_zoneHaloOptions(style) {
		return {
			strokeColor: style.color,
			strokeOpacity: style.halo.opacity,
			strokeWeight: style.halo.weight,
			fillOpacity: 0
		};
	}

	setPolygonStyle(polygon, style) {
		if (!polygon) return;
		polygon.setOptions(this._zoneOptions(style));
		if (polygon._halo && style.halo) polygon._halo.setOptions(this._zoneHaloOptions(style));
	}

	removePolygon(polygon) {
		if (!polygon) return;
		polygon._halo?.setMap(null);
		polygon.setMap(null);
		this.polygons = this.polygons.filter((item) => item !== polygon);
	}

	clearAllPolygons() {
		for (const polygon of [...this.polygons]) this.removePolygon(polygon);
	}

	/**
	 * @param {{ north: number, south: number, east: number, west: number }} bounds
	 * @param {{ padding?: number | { top?: number, right?: number, bottom?: number, left?: number } }} [options]
	 */
	fitToBounds(bounds, options = {}) {
		if (!this.map || !window.google?.maps) return;
		const latLngBounds = new google.maps.LatLngBounds(
			{ lat: bounds.south, lng: bounds.west },
			{ lat: bounds.north, lng: bounds.east }
		);
		this.map.fitBounds(latLngBounds, options.padding ?? 48);
	}

	/**
	 * Returns the number of currently active polylines on the map.
	 * Useful for debugging and state management.
	 */
	getPolylinesCount() {
		return this.polylines.length;
	}

	panTo(lat, lng) {
		this.map.panTo({ lat, lng });
	}

	// Google Maps repositions instantly here (no zoom animation), so its native
	// polylines never desync. `options.animate` is accepted to mirror the OSM
	// provider's signature but has no effect here.
	flyTo(lat, lng, zoom = 15, options = {}) {
		this.map.setZoom(zoom);
		this.map.setCenter({ lat, lng });
		// `offsetY` (fraction of the map height) pans the map south of the target
		// so the marker rises that far above center, clearing the mobile bottom
		// sheet.
		if (options.offsetY) {
			this.map.panBy(0, this.map.getDiv().offsetHeight * options.offsetY);
		}
	}
	setZoom(zoom) {
		this.map.setZoom(zoom);
	}

	/**
	 * Fits the map view to the bounds of all currently drawn polylines so the
	 * full route is centered and visible. Returns true when a fit was applied.
	 * @param {{ padding?: number | { top?: number, right?: number, bottom?: number, left?: number }, maxZoom?: number }} [options]
	 * @returns {Promise<boolean>} resolves once the view has settled
	 */
	async fitToPolylines(options = {}) {
		if (!this.map || this.polylines.length === 0) return false;

		const bounds = new window.google.maps.LatLngBounds();
		this.polylines.forEach((polyline) => {
			polyline.getPath().forEach((latLng) => bounds.extend(latLng));
		});

		if (bounds.isEmpty()) return false;

		const maxZoom = options.maxZoom ?? 16;

		return new Promise((resolve) => {
			let settled = false;
			let idleListener = null;
			// fitBounds has no maxZoom option on Google Maps, so clamp once the
			// view settles to avoid zooming in too far on short routes. Resolve
			// here so callers can reveal stop markers in sync with the fit.
			const finish = () => {
				if (settled) return;
				settled = true;
				// Drop the idle listener in case we resolved via the timeout
				// safety net below before `idle` ever fired.
				if (idleListener) window.google.maps.event.removeListener(idleListener);
				if (this.map.getZoom() > maxZoom) {
					this.map.setZoom(maxZoom);
				}
				resolve(true);
			};

			idleListener = window.google.maps.event.addListenerOnce(this.map, 'idle', finish);
			// Safety net: Google Maps does not guarantee an `idle` event when
			// fitBounds produces no viewport change, so resolve anyway after a
			// short delay to avoid hanging callers that await this.
			setTimeout(finish, 1000);

			this.map.fitBounds(bounds, options.padding ?? 50);
		});
	}

	/**
	 * Provider-parity no-op. Google's Polyline has no SVG path, so the
	 * stroke-dashoffset draw-in used by the OSM provider has no analogue; Google
	 * routes appear immediately. Kept so callers don't have to branch on provider.
	 */
	revealPolylines() {}

	enableContextMenu() {
		if (!this.map) return;
		this.map.addListener('rightclick', (e) => {
			this.showContextMenu(e.latLng);
		});
	}

	showContextMenu(latLng) {
		this.closeContextMenu();

		const lat = latLng.lat();
		const lng = latLng.lng();

		const popupContainer = document.createElement('div');

		const dispatchAndClose = (type) => {
			window.dispatchEvent(
				new CustomEvent('contextMenuTripPlan', {
					detail: { type, lat, lng }
				})
			);
			this.closeContextMenu();
		};

		this.contextMenuComponent = mount(ContextMenuPopup, {
			target: popupContainer,
			props: {
				onStartHere: () => dispatchAndClose('from'),
				onEndHere: () => dispatchAndClose('to')
			}
		});

		if (this.globalInfoWindow) {
			this.globalInfoWindow.close();
		}

		this.contextMenuInfoWindow = new google.maps.InfoWindow({
			content: popupContainer,
			position: { lat, lng }
		});

		this.contextMenuInfoWindow.addListener('closeclick', () => {
			if (this.contextMenuComponent) {
				unmount(this.contextMenuComponent);
				this.contextMenuComponent = null;
			}
		});

		this.contextMenuInfoWindow.open(this.map);
	}

	closeContextMenu() {
		if (this.contextMenuInfoWindow) {
			this.contextMenuInfoWindow.close();
			if (this.contextMenuComponent) {
				unmount(this.contextMenuComponent);
				this.contextMenuComponent = null;
			}
			this.contextMenuInfoWindow = null;
		}
	}

	getBoundingBox() {
		// Undefined until the map has rendered once; callers treat null as "no extent yet".
		const bounds = this.map?.getBounds();
		if (!bounds) return null;
		const ne = bounds.getNorthEast();
		const sw = bounds.getSouthWest();
		return {
			north: ne.lat(),
			east: ne.lng(),
			south: sw.lat(),
			west: sw.lng()
		};
	}

	destroy() {
		if (!this.map) return;
		this.clearAllStopMarkers();
		this.removeStopMarkers();
		this.clearVehicleMarkers();
		this.clearAllPolylines();
		this.clearAllPolygons();
		this.removeUserTrackingPolyline();
		this.removeRouteProgressPolyline();
		this.removeUserLocationMarker();
		this.cleanupInfoWindow();
		this.closeContextMenu();
		if (this.contextMenuComponent) unmount(this.contextMenuComponent);
		if (this.popupContentComponent) unmount(this.popupContentComponent);
		if (window.google?.maps?.event?.clearInstanceListeners) {
			window.google.maps.event.clearInstanceListeners(this.map);
		}
		this.map = null;
	}
}
