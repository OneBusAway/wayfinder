/// <reference types="google.maps" />

/* eslint-disable no-restricted-syntax */
import { loadGoogleMapsLibrary, createMap, nightModeStyles } from '$lib/googleMaps';
import { drawnOrWaited } from '$lib/MapHelpers/basemapDrawn';
import './../../assets/styles/google-map.css';
import StopMarker from '$components/map/StopMarker.svelte';
import { SHOW_ROUTE_LABELS_AT_ZOOM } from '$config/routeConfig';
import { COLORS } from '$lib/colors';
import { polylineArrowColor } from '$lib/colorUtils';
import PopupContent from '$components/map/PopupContent.svelte';
import ContextMenuPopup from '$components/map/ContextMenuPopup.svelte';
import VehicleCard from '$components/map/VehicleCard.svelte';
import ZoomControl from '$components/map/ZoomControl.svelte';
import {
	vehicleHitRadius,
	vehicleIconOptions,
	vehicleIconSize,
	vehicleIconUrl
} from '$lib/MapHelpers/vehicleIcon';
import { SignLayout } from '$lib/MapHelpers/signLayout';
import { stopIcon } from '$lib/MapHelpers/stopSign';
import { animateMarkerTo, cancelMarkerAnimation } from '$lib/MapHelpers/animateMarker';
import TripPlanPinMarker from '$components/trip-planner/tripPlanPinMarker.svelte';
import { mount, unmount } from 'svelte';
import { get } from 'svelte/store';
import { t } from 'svelte-i18n';
import { buildVehiclePopupData } from '$lib/vehicleUtils';
import { vehicleIdentity, vehicleMarkerLabel } from '$lib/vehicleName';
import {
	CHEVRON,
	CHEVRON_SPACING,
	CHEVRON_STROKE,
	LANE_CASING_EXTRA,
	chevronColor,
	hasChevrons,
	laneCasingColor
} from '$lib/routeLanes';
import { ROUTE_PANE, vehicleZIndex } from '$lib/mapPanes.js';
import { polygonsOf, orientRing } from '$lib/MapHelpers/zoneGeometry.js';
import { isFadedStyle, restyledDots } from '$lib/network/style';

/** @typedef {google.maps.Polygon & { _halo?: google.maps.Polygon | null }} GooglePolygonHandle */

// Google orders polylines by zIndex rather than by pane. Same contract as the
// OSM panes: every casing below every colored stroke, promoted above its peers.
const ROUTE_LAYER_Z_INDEX = {
	// Far enough apart for stackPolylines to order the lines within a layer.
	[ROUTE_PANE.CASING]: 100,
	[ROUTE_PANE.LINE]: 200,
	[ROUTE_PANE.PROMOTED]: 300
};

// Zones draw under every route casing so routes stay legible over them.
const ZONE_Z_INDEX = 5;
// Every route of the region at once, under the zones and the routes of an open stop.
const NETWORK_Z_INDEX = 1;
// A click goes to the topmost line: a faded one mustn't take it from one searched for.
const networkZIndex = (style) => (isFadedStyle(style) ? NETWORK_Z_INDEX - 1 : NETWORK_Z_INDEX);

export default class GoogleMapProvider {
	/** The lines of every route of the region, by route, while they are all drawn. */
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	_networkLines = new Map();
	/** The vehicles as last drawn, each in the same place as its marker. */
	_networkDots = [];
	_networkDotMarkers = [];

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
		this._signLayout = new SignLayout(
			() => this.markersMap.values(),
			() => this.getScaleZoom()
		);
		this.routeLabelsVisible = false;
		this.contextMenuInfoWindow = null;
		this.contextMenuComponent = null;
		this.userLocationMarker = null;
		this.zoomControlComponent = null;
		this._destroyed = false;
		this._darkTheme = false;
		this._dimmed = false;
	}

	async initMap(element, options) {
		this._destroyed = false;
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
		const map = await createMap({
			element,
			lat: options.lat,
			lng: options.lng
		});
		if (this._destroyed) return;
		this.map = map;
		this._drawn = new Promise((resolve) => this.map.addListener('tilesloaded', resolve));
		// Before it draws, or a dark page would flash a light map.
		this.setTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light');
		this.addZoomControl();
		// Keep createPolyline synchronous across providers. The geometry library is
		// the only Google constructor it needs after map initialization.
		await window.google.maps.importLibrary('geometry');
		if (this._destroyed) return;

		// Update route labels (on stops) visibility on zoom changes
		this.map.addListener('zoom_changed', () => {
			this.updateMarkersRouteLabelVisibility();
			this._signLayout.zoomChanged();
		});
	}

	/** Resolves once the map can be seen. */
	whenDrawn() {
		return drawnOrWaited(this._drawn);
	}

	// Replaces Google's built-in zoom control (disabled in createMap) so the
	// buttons match the ones on the other map controls. Not one of the map's own
	// controls, whose places are fixed: the panel is over them in a right-to-left page.
	addZoomControl() {
		const container = document.createElement('div');
		container.className = 'absolute end-2.5 bottom-6 z-10';
		this.zoomControlComponent = mount(ZoomControl, {
			target: container,
			props: { mapProvider: this }
		});
		this.map.getDiv().appendChild(container);
	}

	removeZoomControl() {
		if (!this.zoomControlComponent) return;
		unmount(this.zoomControlComponent);
		this.zoomControlComponent = null;
	}

	eventListeners(mapInstance, debouncedLoadMarkers) {
		mapInstance.addListener('dragend', debouncedLoadMarkers);
		mapInstance.addListener('zoom_changed', debouncedLoadMarkers);
		mapInstance.addListener('center_changed', debouncedLoadMarkers);
		// A resized map shows more without its center moving.
		mapInstance.addListener('bounds_changed', debouncedLoadMarkers);
	}

	addMarker(options) {
		try {
			if (this.markersMap.has(options.stop.id)) {
				return this.markersMap.get(options.stop.id);
			}

			const container = document.createElement('div');
			document.body.appendChild(container);

			const props = $state({
				stop: options.stop,
				icon: options.icon ?? stopIcon(options.stop),
				onClick: options.onClick,
				isHighlighted: options.isHighlighted ?? false,
				isInteractive: options.isInteractive,
				showRoutesLabel: this.map.getZoom() >= this.showStopsRoutesAtZoom,
				emphasis: options.emphasis ?? 'full',
				dotColor: options.dotColor ?? null,
				placement: this._signLayout.initialPlacement
			});

			const component = mount(StopMarker, {
				target: container,
				props
			});

			const overlay = new google.maps.OverlayView();
			overlay.onAdd = function () {
				this.getPanes().overlayMouseTarget.appendChild(container);
			};
			overlay.draw = function () {
				const projection = this.getProjection();
				const position = projection.fromLatLngToDivPixel(options.position);
				// StopMarker draws around the stop's place on the map, whatever its size.
				container.style.left = position.x + 'px';
				container.style.top = position.y + 'px';
				container.style.position = 'absolute';
				// Signs further down the map stand in front.
				container.style.zIndex = String(1000 + Math.round(position.y));
			};
			overlay.onRemove = function () {
				container.remove();
			};
			overlay.setMap(this.map);

			const markerObj = { overlay, element: container, props, component };
			this.markersMap.set(options.stop.id, markerObj);
			this._signLayout.request();

			return markerObj;
		} catch (error) {
			console.error('Error adding marker:', error);
			return null;
		}
	}

	removeMarker(markerObj) {
		if (!markerObj) return;

		if (markerObj.component) unmount(markerObj.component);
		if (markerObj.marker) {
			markerObj.marker.setMap(null);
		}
		if (markerObj.overlay) {
			markerObj.overlay.setMap(null);
		}
		if (markerObj.element && markerObj.element.parentNode) {
			markerObj.element.parentNode.removeChild(markerObj.element);
		}

		const stopId = markerObj.props?.stop.id;
		if (this.markersMap.get(stopId) === markerObj) this.markersMap.delete(stopId);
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

	addStopRouteMarker(stop, stopTime = null, color = '#000000') {
		if (!this.map) return;

		const marker = new google.maps.Marker({
			position: { lat: stop.lat, lng: stop.lon },
			map: this.map,
			title: stop.name,
			icon: {
				path: google.maps.SymbolPath.CIRCLE,
				scale: 5,
				fillColor: '#FFFFFF',
				fillOpacity: 1,
				strokeWeight: 2,
				strokeColor: color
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
	 * @param {'full'|'hidden'} defaultEmphasis - for stops not in byStopId
	 * @param {string|null} selectedStopId - always drawn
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
		if (!this.map) return null;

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
			container.style.left = `${pos.x}px`;
			container.style.top = `${pos.y}px`;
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

	/**
	 * @param {Object} vehicle - its trip status
	 * @param {Object} activeTrip
	 * @param {number} routeType
	 * @param {import('$lib/MapHelpers/vehicleIcon').VehicleEmphasis} [emphasis]
	 * @param {string} [routeColor] - The color of its route's line
	 * @param {{ onSelect?: () => void, onPoint?: (isPointedAt: boolean) => void }} [handlers]
	 *   Without `onSelect`, picking the vehicle opens its card.
	 */
	addVehicleMarker(
		vehicle,
		activeTrip,
		routeType,
		emphasis = 'normal',
		routeColor = undefined,
		handlers = {}
	) {
		if (!this.map) return null;

		const vehicleData = $state(
			buildVehiclePopupData(vehicle, activeTrip, this.stopsMap, routeColor)
		);
		const iconOptions = vehicleIconOptions(vehicle, routeType, emphasis, routeColor);
		const marker = new google.maps.Marker({
			position: { lat: vehicle.position.lat, lng: vehicle.position.lon },
			map: this.map,
			title: this._vehicleTitle(vehicle, activeTrip, routeType, vehicleData),
			icon: this._vehicleIcon(iconOptions),
			shape: this._vehicleShape(iconOptions),
			// Its card points at the disc, not at the top of the much larger picture.
			anchorPoint: new google.maps.Point(0, -vehicleHitRadius('selected')),
			zIndex: vehicleZIndex(emphasis)
		});

		this.vehicleMarkers.push(marker);
		marker.vehicleIconOptions = iconOptions;
		marker.vehicleIconUrl = vehicleIconUrl(iconOptions, this._darkTheme);
		marker.vehicleData = vehicleData;
		marker.popupComponent = null;
		// The card has its own heading and Close button.
		marker.infoWindow = new google.maps.InfoWindow({ headerDisabled: true });

		marker.addListener('click', handlers.onSelect ?? (() => this.openVehiclePopup(marker)));
		if (handlers.onPoint) {
			marker.addListener('mouseover', () => handlers.onPoint(true));
			marker.addListener('mouseout', () => handlers.onPoint(false));
		}
		for (const event of ['closeclick', 'close']) {
			marker.infoWindow.addListener?.(event, () => this._vehiclePopupClosed(marker));
		}

		return marker;
	}

	/** Shown while the pointer rests on the marker, and read out by screen readers. */
	_vehicleTitle(vehicle, activeTrip, routeType, { routeShortName }) {
		return vehicleMarkerLabel(
			vehicleIdentity(vehicle, activeTrip, routeType, routeShortName),
			get(t)
		);
	}

	/**
	 * Opens a vehicle's card, which follows it. `onClose` runs however the card closes.
	 * Mounted only while open, because the card runs a clock.
	 */
	openVehiclePopup(marker, { onClose } = {}) {
		if (!marker || !this.map) return;
		marker.onPopupClose = onClose;
		if (marker.popupComponent) return;
		for (const other of this.vehicleMarkers) {
			if (other !== marker && other.popupComponent) this.closeVehiclePopup(other);
		}

		marker.vehicleData.onClose = () => this.closeVehiclePopup(marker);
		const container = document.createElement('div');
		marker.popupComponent = mount(VehicleCard, {
			target: container,
			props: marker.vehicleData
		});
		marker.infoWindow.setContent(container);
		marker.infoWindow.open(this.map, marker);
	}

	closeVehiclePopup(marker) {
		marker?.infoWindow?.close();
		this._vehiclePopupClosed(marker);
	}

	_vehiclePopupClosed(marker) {
		if (!marker?.popupComponent) return;
		unmount(marker.popupComponent);
		marker.popupComponent = null;
		marker.onPopupClose?.();
	}

	updateVehicleMarker(
		marker,
		vehicleStatus,
		activeTrip,
		routeType,
		emphasis = 'normal',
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

		marker.vehicleIconOptions = vehicleIconOptions(vehicleStatus, routeType, emphasis, routeColor);
		this._drawVehicleIcon(marker);
		marker.setZIndex(vehicleZIndex(emphasis));

		Object.assign(
			marker.vehicleData,
			buildVehiclePopupData(vehicleStatus, activeTrip, this.stopsMap, routeColor)
		);
		marker.setTitle(this._vehicleTitle(vehicleStatus, activeTrip, routeType, marker.vehicleData));
	}

	/** Skips an icon that already looks right, so its pulse doesn't start over. */
	_drawVehicleIcon(marker) {
		const icon = this._vehicleIcon(marker.vehicleIconOptions);
		if (icon.url === marker.vehicleIconUrl) return;
		marker.vehicleIconUrl = icon.url;
		marker.setIcon(icon);
		marker.setShape(this._vehicleShape(marker.vehicleIconOptions));
	}

	/** What can be pressed: see vehicleHitRadius. */
	_vehicleShape({ emphasis }) {
		const middle = vehicleIconSize(emphasis) / 2;
		return { type: 'circle', coords: [middle, middle, vehicleHitRadius(emphasis)] };
	}

	_vehicleIcon(iconOptions) {
		const size = vehicleIconSize(iconOptions.emphasis);
		return {
			url: vehicleIconUrl(iconOptions, this._darkTheme),
			scaledSize: new google.maps.Size(size, size),
			anchor: new google.maps.Point(size / 2, size / 2)
		};
	}

	_refreshVehicleMarkerIcons() {
		for (const marker of this.vehicleMarkers) {
			if (marker.vehicleIconOptions) {
				this._drawVehicleIcon(marker);
			}
		}
	}

	removeVehicleMarker(marker) {
		if (!marker) return;

		cancelMarkerAnimation(marker);
		marker.infoWindow?.close();
		this._vehiclePopupClosed(marker);
		marker.setMap(null);

		const index = this.vehicleMarkers.indexOf(marker);
		if (index > -1) {
			this.vehicleMarkers.splice(index, 1);
		}
	}

	/** Whether a line is still on the map; clearAllPolylines drops everyone's. */
	hasPolyline(polyline) {
		return this.polylines.includes(polyline);
	}

	/** Whether a vehicle marker is still on the map; clearVehicleMarkers drops everyone's. */
	hasVehicleMarker(marker) {
		return this.vehicleMarkers.includes(marker);
	}

	clearVehicleMarkers() {
		if (!this.map) return;

		for (const marker of this.vehicleMarkers) {
			cancelMarkerAnimation(marker);
			marker.infoWindow?.close();
			this._vehiclePopupClosed(marker);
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
			.map(
				(polyline) =>
					polyline._routePath ??
					(polyline.getPath()?.getArray() ?? []).map((ll) => ({ lat: ll.lat(), lng: ll.lng() }))
			)
			.filter((points) => points.length >= 2);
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
		if (!this.map) return null;
		const center = this.map.getCenter();
		return { lat: center.lat(), lng: center.lng() };
	}

	getZoom() {
		return this.map.getZoom() ?? 0;
	}

	/**
	 * The zoom at which the world is 256 * 2^zoom pixels wide. Other maps number their
	 * levels otherwise, so anything measured in pixels needs this one.
	 */
	getScaleZoom() {
		return this.getZoom();
	}

	// The limits belong to the map type, which Google may not have loaded yet.
	getMaxZoom() {
		return this._mapType()?.maxZoom ?? Infinity;
	}

	getMinZoom() {
		return this._mapType()?.minZoom ?? 0;
	}

	_mapType() {
		return this.map?.mapTypes?.get(this.map.getMapTypeId());
	}

	onZoomChange(callback) {
		const listeners = ['projection_changed', 'zoom_changed'].map((event) =>
			this.map.addListener(event, callback)
		);
		return () => listeners.forEach((listener) => listener.remove());
	}

	zoomBy(delta) {
		this.map?.setZoom(this.getZoom() + delta);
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
						// Toward the theme's own background: lightening a dark map would
						// wash out the route lines the dim is there to bring forward.
						stylers: [{ saturation: -45 }, { lightness: this._darkTheme ? -40 : 25 }]
					}
				]
			: [];
		const styles = [...base, ...dim];
		this.map.setOptions({ styles: styles.length ? styles : null });
	}

	setTheme(theme) {
		const dark = theme === 'dark';
		if (dark === this._darkTheme) return;
		this._darkTheme = dark;
		this._applyStyles();
		this._refreshVehicleMarkerIcons();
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

	/**
	 * Creates a polyline from an encoded shape, returning `null` when the shape
	 * can't be decoded (uniform with the OSM provider).
	 *
	 * The geometry library is loaded in initMap(), so this returns a synchronous
	 * `Polyline|null` handle like the other providers.
	 *
	 * `options.onPoint(isPointedAt)` hears the pointer coming onto the line and leaving it.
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
		if (zIndex !== undefined) polylineOptions.zIndex = zIndex;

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

		if (options.lane) {
			icons.push(...this._chevrons(options.color, weight, polylineOptions.strokeOpacity));
		} else if (withArrow) {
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

		if (options.lane) {
			polyline._isLane = true;
			polyline._routePath = path;
			// Kept off this.polylines (same shape as OSM) so
			// fitToPolylines/getPolylinesCount/_getRoutePaths don't double-count it,
			// and torn down alongside its polyline.
			polyline._casing = new window.google.maps.Polyline({
				path,
				geodesic: true,
				strokeColor: laneCasingColor(options.color),
				strokeOpacity: polylineOptions.strokeOpacity,
				strokeWeight: weight + LANE_CASING_EXTRA,
				zIndex: ROUTE_LAYER_Z_INDEX[ROUTE_PANE.CASING],
				map: this.map
			});
		}

		if (options.onPoint) {
			polyline.addListener('mouseover', () => options.onPoint(true));
			polyline.addListener('mouseout', () => options.onPoint(false));
		}
		this.polylines.push(polyline);

		return polyline;
	}

	/** The icons for a lane's direction, if it has room for them. */
	_chevrons(color, weight, opacity) {
		if (!hasChevrons(weight)) return [];
		// Google's symbols point up, where the chevron points along +x.
		const points = CHEVRON.map(([x, y]) => `${y},${-x}`);
		return [
			{
				icon: {
					path: `M ${points.join(' L ')}`,
					scale: 1,
					strokeColor: chevronColor(color),
					strokeOpacity: opacity,
					strokeWeight: CHEVRON_STROKE,
					fillOpacity: 0
				},
				offset: `${CHEVRON_SPACING / 2}px`,
				repeat: `${CHEVRON_SPACING}px`
			}
		];
	}

	/**
	 * Redraws a line created with `lane: true`: moved to its place beside the routes
	 * it shares streets with, and as wide and as faint as asked. Its chevrons come and
	 * go with the room for them. The true path is kept for vehicles to follow.
	 *
	 * @param {Object} polyline
	 * @param {{ path: import('$lib/routeLanes').LatLng[], weight: number, opacity: number }} lane
	 */
	setLane(polyline, { path, weight, opacity }) {
		// Not a line cleared off the map: its casing is gone.
		if (!this.map || !this.hasPolyline(polyline)) return;
		polyline.setOptions({
			path,
			strokeWeight: weight,
			strokeOpacity: opacity,
			icons: this._chevrons(polyline.get('strokeColor'), weight, opacity)
		});
		polyline._casing.setOptions({
			path,
			strokeWeight: weight + LANE_CASING_EXTRA,
			strokeOpacity: opacity
		});
	}

	/** Puts these lines, which share a layer, in order: the last one on top. */
	stackPolylines(polylines) {
		const bottom = ROUTE_LAYER_Z_INDEX[ROUTE_PANE.LINE];
		// However many there are, they stay under the opened route.
		const top = ROUTE_LAYER_Z_INDEX[ROUTE_PANE.PROMOTED] - 1;
		polylines.forEach((polyline, i) => polyline.setOptions({ zIndex: Math.min(bottom + i, top) }));
	}

	// Recolor in place so a theme switch preserves the camera, casing and reveal.
	setPolylineColor(polyline, color) {
		if (!polyline) return;
		if (polyline._isLane) {
			polyline.setOptions({
				strokeColor: color,
				icons: this._chevrons(color, polyline.get('strokeWeight'), polyline.get('strokeOpacity'))
			});
			polyline._casing.setOptions({ strokeColor: laneCasingColor(color) });
			return;
		}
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
	 * Draws every route of the region, replacing any drawn before. Apart from
	 * the routes of an open stop or route: clearAllPolylines leaves these be.
	 *
	 * @param {import('$lib/network/types').NetworkLine[]} routes
	 * @param {{ onSelect?: (routeId: string) => void }} [handlers]
	 */
	drawNetwork(routes, { onSelect } = {}) {
		this.clearNetwork();
		if (!this.map || !window.google?.maps?.geometry) return;
		for (const route of routes) {
			const lines = route.lines.map((encoded) => {
				const line = new google.maps.Polyline({
					path: google.maps.geometry.encoding.decodePath(encoded),
					strokeColor: route.color,
					strokeWeight: route.weight,
					strokeOpacity: route.opacity,
					clickable: Boolean(onSelect),
					zIndex: networkZIndex(route),
					map: this.map
				});
				if (onSelect) {
					line.addListener('click', () => {
						// A click that closes the context menu does nothing else.
						if (this.contextMenuComponent) this.closeContextMenu();
						else onSelect(route.id);
					});
					// A clickable line keeps the click that opens the map's menu to itself.
					line.addListener('rightclick', (event) =>
						google.maps.event.trigger(this.map, 'rightclick', event)
					);
				}
				return line;
			});
			this._networkLines.set(route.id, lines);
		}
	}

	/**
	 * @param {Map<string, import('$lib/network/types').NetworkLineStyle>} styles - Of the routes whose style has changed
	 * @param {string | null} [frontRouteId] - The route to draw over the others
	 */
	styleNetwork(styles, frontRouteId = null) {
		for (const [routeId, lines] of this._networkLines) {
			const style = styles.get(routeId);
			// The front route can have been drawn in its style already, but not in front.
			if (!style && routeId !== frontRouteId) continue;
			const options = {
				...(style && {
					strokeColor: style.color,
					strokeWeight: style.weight,
					strokeOpacity: style.opacity
				}),
				zIndex: routeId === frontRouteId ? NETWORK_Z_INDEX + 1 : networkZIndex(style)
			};
			for (const line of lines) line.setOptions(options);
		}
	}

	/**
	 * Where the region's vehicles are now, replacing the dots drawn before.
	 *
	 * @param {import('$lib/network/types').NetworkDot[]} dots
	 */
	drawNetworkVehicles(dots) {
		if (!this.map || !window.google?.maps) return;
		const iconOf = (dot) => ({
			path: google.maps.SymbolPath.CIRCLE,
			scale: dot.radius,
			fillColor: dot.color,
			fillOpacity: dot.opacity,
			strokeColor: '#ffffff',
			strokeOpacity: dot.opacity,
			strokeWeight: 1.5
		});
		const restyled = restyledDots(this._networkDots, dots);
		this._networkDots = dots;
		if (restyled) {
			for (const i of restyled) this._networkDotMarkers[i].setIcon(iconOf(dots[i]));
			return;
		}
		for (const marker of this._networkDotMarkers) marker.setMap(null);
		this._networkDotMarkers = dots.map(
			(dot) =>
				new google.maps.Marker({
					position: { lat: dot.lat, lng: dot.lon },
					icon: iconOf(dot),
					clickable: false,
					zIndex: NETWORK_Z_INDEX,
					map: this.map
				})
		);
	}

	clearNetwork() {
		this.drawNetworkVehicles([]);
		for (const lines of this._networkLines.values()) {
			for (const line of lines) line.setMap(null);
		}
		this._networkLines.clear();
	}

	/**
	 * Draws an on-demand zone. Google fills by winding, so exteriors are made
	 * counter-clockwise and holes clockwise.
	 * @param {any} geometry - GeoJSON Polygon or MultiPolygon
	 * @param {{ color?: string, fillOpacity?: number, weight?: number, opacity?: number, halo?: { weight: number, opacity: number } | null, interactive?: boolean, onClick?: () => void }} style
	 * @returns {GooglePolygonHandle | null}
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
		if (!this.map) return;
		this.map.setZoom(zoom);
		this.map.setCenter({ lat, lng });
		// `offsetX` and `offsetY` (fractions of the map's size) settle the marker that
		// far right of and above center, clear of the panel or sheet.
		const { offsetX = 0, offsetY = 0 } = options;
		if (offsetX || offsetY) {
			const { offsetWidth, offsetHeight } = this.map.getDiv();
			this.map.panBy(-offsetWidth * offsetX || 0, offsetHeight * offsetY);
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
		this._destroyed = true;
		if (!this.map) return;
		this.clearAllStopMarkers();
		this.removeStopMarkers();
		this.clearVehicleMarkers();
		this.clearAllPolylines();
		this.clearAllPolygons();
		this.clearNetwork();
		this.removeUserLocationMarker();
		this.cleanupInfoWindow();
		this.closeContextMenu();
		this.removeZoomControl();
		if (this.contextMenuComponent) unmount(this.contextMenuComponent);
		if (this.popupContentComponent) unmount(this.popupContentComponent);
		if (window.google?.maps?.event?.clearInstanceListeners) {
			window.google.maps.event.clearInstanceListeners(this.map);
		}
		this.map = null;
	}
}
