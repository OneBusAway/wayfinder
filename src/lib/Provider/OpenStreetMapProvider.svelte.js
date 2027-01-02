/* eslint-disable no-restricted-syntax */
import { browser } from '$app/environment';
import StopMarker from '$components/map/StopMarker.svelte';
import { SHOW_ROUTE_LABELS_AT_ZOOM } from '$config/routeConfig';
import 'leaflet/dist/leaflet.css';
import { mapLibreDrawn } from '$lib/MapHelpers/basemapDrawn';
import './../../assets/styles/leaflet-map.css';
import PolylineUtil from 'polyline-encoded';
import {
	CHEVRON,
	CHEVRON_SPACING,
	CHEVRON_STROKE,
	LANE_CASING_EXTRA,
	chevronColor,
	hasChevrons,
	laneCasingColor
} from '$lib/routeLanes';
import { COLORS } from '$lib/colors';
import { polylineArrowColor } from '$lib/colorUtils';
import PopupContent from '$components/map/PopupContent.svelte';
import ContextMenuPopup from '$components/map/ContextMenuPopup.svelte';
import {
	vehicleHitRadius,
	vehicleIconOptions,
	vehicleIconSize,
	vehicleIconUrl
} from '$lib/MapHelpers/vehicleIcon';
import { SignLayout } from '$lib/MapHelpers/signLayout';
import { stopIcon } from '$lib/MapHelpers/stopSign';
import { animateMarkerTo, cancelMarkerAnimation } from '$lib/MapHelpers/animateMarker';
import VehicleCard from '$components/map/VehicleCard.svelte';
import ZoomControl from '$components/map/ZoomControl.svelte';
import TripPlanPinMarker from '$components/trip-planner/tripPlanPinMarker.svelte';
import { mount, unmount } from 'svelte';
import { env } from '$env/dynamic/public';
import { buildVehiclePopupData } from '$lib/vehicleUtils';
import { vehicleIdentity, vehicleMarkerLabel, vehicleTooltip } from '$lib/vehicleName';
import { get } from 'svelte/store';
import { t } from 'svelte-i18n';
import {
	MARKER_Z_INDEX,
	ROUTE_ARROW_PANE,
	ROUTE_PANE,
	ROUTE_PANE_Z_INDEX,
	USER_LOCATION_PANE,
	USER_LOCATION_PANE_Z_INDEX,
	ZONE_PANE,
	ZONE_PANE_Z_INDEX,
	vehicleZIndex
} from '$lib/mapPanes.js';
import { quietBasemap } from '$lib/MapHelpers/quietBasemap';
import { createBasemapLayer } from '$lib/MapHelpers/syncedBasemap';
import { BasemapNetwork } from '$lib/MapHelpers/basemapNetwork';
import { polygonsOf } from '$lib/MapHelpers/zoneGeometry.js';

/** @typedef {import('leaflet').Polygon & { _halo?: import('leaflet').Polygon | null }} LeafletPolygonHandle */

// The OpenFreeMap style that both of the app's themes are made from. See quietBasemap.
const BASE_STYLE = 'positron';
// OpenFreeMap's styles that are dark to begin with.
const DARK_STYLES = ['dark', 'fiord'];

const BASEMAP_ATTRIBUTION =
	'<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';

/** Leaflet reads a string as HTML, and names from a feed are only text. */
function textNode(text) {
	return document.createTextNode(text);
}

function styleUrl(name) {
	return `https://tiles.openfreemap.org/styles/${name}`;
}

/**
 * Normalize padding for Leaflet `flyToBounds` / `fitBounds`.
 * Accepts a number, an `[x, y]` pair, or a `{top,right,bottom,left}` object
 * (Google Maps Padding shape) and returns the options Leaflet expects.
 *
 * @param {number | [number, number] | { top?: number, right?: number, bottom?: number, left?: number } | null | undefined} padding
 * @returns {{ padding: [number, number] } | { paddingTopLeft: [number, number], paddingBottomRight: [number, number] }}
 */
export function toLeafletPadding(padding) {
	if (padding == null) {
		return { padding: [50, 50] };
	}
	if (typeof padding === 'number') {
		return { padding: [padding, padding] };
	}
	if (Array.isArray(padding)) {
		return { padding };
	}
	return {
		paddingTopLeft: [padding.left ?? 50, padding.top ?? 50],
		paddingBottomRight: [padding.right ?? 50, padding.bottom ?? 50]
	};
}

/** The same, under the names a popup's options use. */
function toAutoPanPadding(padding) {
	const {
		padding: all,
		paddingTopLeft = all,
		paddingBottomRight = all
	} = toLeafletPadding(padding);
	return { autoPanPaddingTopLeft: paddingTopLeft, autoPanPaddingBottomRight: paddingBottomRight };
}

/**
 * A line that isn't rounded to whole pixels, as Leaflet does to every point it draws.
 * That bends something as small as a chevron out of shape, and makes the gaps between
 * lanes uneven.
 */
function exactPolyline(L, points, options) {
	// Leaflet also drops points that move a line by less than smoothFactor. The default,
	// a pixel, is half the gap between lanes.
	const polyline = new L.Polyline(points, { smoothFactor: 0.2, ...options });
	polyline._projectLatlngs = function (latLngs, result, bounds) {
		const origin = this._map.getPixelOrigin();
		const points = latLngs.map((latLng) => this._map.project(latLng).subtract(origin));
		for (const point of points) bounds.extend(point);
		result.push(points);
	};
	return polyline;
}

export default class OpenStreetMapProvider {
	/** Every route of the region and its vehicles, while they are all drawn. */
	_network = new BasemapNetwork();
	/** Whether the click being handled closes the context menu, and is to do nothing else. */
	_isClosingMenu = false;
	_onNetworkClick = null;
	_onNetworkHover = null;
	/** The latest move: what to do if another takes its place, and `retry` while it waits for a zoom. */
	_lastMove = null;

	constructor(handleStopMarkerSelect) {
		this.handleStopMarkerSelect = handleStopMarkerSelect;
		this.map = null;
		this.L = null;
		this.globalInfoWindow = null;
		this.popupContentComponent = null;
		// bookkeeping, not read reactively
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.stopsMap = new Map();
		this.stopMarkers = [];
		this.vehicleMarkers = [];
		// bookkeeping, not read reactively
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.pinMarkers = new Set();
		// A style of the deployment's own, until the first change of theme.
		this.bootStyle = env.PUBLIC_MAPLIBRE_STYLE || BASE_STYLE;
		this.maplibreLayer = null;
		// 'light', 'dark', or the name of another style.
		this.currentBasemap = null;
		// bookkeeping, not read reactively
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.markersMap = new Map();
		this.polylines = []; // Track all polylines for easy cleanup
		this.polygons = []; // On-demand zones, kept apart from polylines
		this.showStopsRoutesAtZoom = SHOW_ROUTE_LABELS_AT_ZOOM;
		this._signLayout = new SignLayout(
			() => this.markersMap.values(),
			() => this.getScaleZoom()
		);
		this.routeLabelsVisible = false;
		this.contextMenuPopup = null;
		this.contextMenuComponent = null;
		this.userLocationMarker = null;
		this.zoomControlComponent = null;
		this._destroyed = false;
		this._darkTheme = DARK_STYLES.includes(this.bootStyle);
		// Incremented on each fitToPolylines() so a superseded route load's
		// pending reveal can detect it's stale and bail out.
		this._fitToken = 0;
	}

	async initMap(element, options) {
		if (!browser) return;
		this._destroyed = false;

		const leaflet = await import('leaflet');
		await import('@maplibre/maplibre-gl-leaflet');
		await import('leaflet-polylinedecorator');
		if (this._destroyed) return;

		this.L = leaflet.default;

		// Leaflet's CSS is bundled via the top-of-file import 'leaflet/dist/leaflet.css'
		// rather than injected from a CDN at runtime, so the map's core styles aren't a
		// render-blocking third-party request or a single point of failure.

		this.map = this.L.map(element, { zoomControl: false }).setView([options.lat, options.lng], 14);

		this.addZoomControl();
		if (this.bootStyle === BASE_STYLE) {
			// In the page's theme from the start, or a dark page would flash a light map.
			this._darkTheme = document.documentElement.classList.contains('dark');
			this._showBasemap(this._darkTheme ? 'dark' : 'light');
		} else {
			this._showBasemap(this.bootStyle);
		}

		// Update route labels (on stops) visibility on zoom changes
		this.map.on('zoomend', () => {
			this.updateMarkersRouteLabelVisibility();
			this._signLayout.zoomChanged();
		});

		// Custom panes give the route layer explicit stacking: every casing below
		// every colored stroke, and the promoted route above its peers.
		// createPane does not assign a z-index — .leaflet-pane sets 400 for all of
		// them — so it must be set here, or the panes tie with overlayPane and
		// order only by DOM insertion.
		for (const [name, zIndex] of Object.entries(ROUTE_PANE_Z_INDEX)) {
			this.map.createPane(name);
			this.map.getPane(name).style.zIndex = String(zIndex);
		}
		this.map.createPane(ZONE_PANE);
		this.map.getPane(ZONE_PANE).style.zIndex = String(ZONE_PANE_Z_INDEX);
		this.map.createPane(USER_LOCATION_PANE);
		this.map.getPane(USER_LOCATION_PANE).style.zIndex = String(USER_LOCATION_PANE_Z_INDEX);
	}

	/** Resolves once the map can be seen, and rejects if its basemap can't be loaded. */
	async whenDrawn() {
		let layer;
		// A change of theme replaces the layer, and then it's the new one that counts.
		while (this.maplibreLayer && layer !== this.maplibreLayer) {
			layer = this.maplibreLayer;
			await mapLibreDrawn(layer.getMaplibreMap());
		}
	}

	// Replaces Leaflet's built-in zoom control (disabled in initMap) so the
	// buttons share the app's Button styles, dark mode, and translations.
	addZoomControl() {
		const control = this.L.control({ position: 'bottomright' });
		control.onAdd = () => {
			const container = this.L.DomUtil.create('div');
			// Keep clicks and double-clicks on the buttons from reaching the map.
			this.L.DomEvent.disableClickPropagation(container);
			this.zoomControlComponent = mount(ZoomControl, {
				target: container,
				props: { mapProvider: this }
			});
			return container;
		};
		control.addTo(this.map);
	}

	removeZoomControl() {
		if (!this.zoomControlComponent) return;
		unmount(this.zoomControlComponent);
		this.zoomControlComponent = null;
	}

	eventListeners(mapInstance, debouncedLoadMarkers) {
		mapInstance.addListener('dragend', debouncedLoadMarkers);
		mapInstance.addListener('zoomend', debouncedLoadMarkers);
		mapInstance.addListener('moveend', debouncedLoadMarkers);
	}

	addMarker(options) {
		if (!browser || !this.map) return null;

		// Check if marker already exists for this stop
		if (this.markersMap.has(options.stop.id)) {
			return this.markersMap.get(options.stop.id);
		}

		const container = document.createElement('div');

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

		const customIcon = this.L.divIcon({
			html: container,
			className: '',
			// StopMarker draws around the stop's place on the map, whatever its size.
			iconSize: [0, 0]
		});

		// keyboard: false is load-bearing. Leaflet's Marker._initIcon stamps
		// tabindex="0" + role="button" on the wrapper <div> whenever keyboard is
		// truthy (its default), regardless of interactive. That wrapper holds the
		// mounted StopMarker, which already has its own real <button> with an
		// aria-label accessible name — so leaving keyboard on would create nested
		// interactive controls plus a second, unlabeled, dead tab stop per stop.
		const marker = this.L.marker([options.position.lat, options.position.lng], {
			icon: customIcon,
			interactive: false,
			keyboard: false,
			zIndexOffset: options.isHighlighted ? MARKER_Z_INDEX.SELECTED_STOP : MARKER_Z_INDEX.STOP
		}).addTo(this.map);

		marker.props = props;
		marker.component = component;

		this.markersMap.set(options.stop.id, marker);
		this._signLayout.request();
		return marker;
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

	addPinMarker(position, text) {
		if (!this.map) return null;

		const container = document.createElement('div');

		const component = mount(TripPlanPinMarker, {
			target: container,
			props: {
				text: text
			}
		});

		const customIcon = this.L.divIcon({
			html: container,
			className: '',
			iconSize: [0, 0]
		});

		const marker = this.L.marker([position.lat, position.lng], { icon: customIcon }).addTo(
			this.map
		);

		marker.component = component;
		this.pinMarkers.add(marker);
		return marker;
	}

	removePinMarker(marker) {
		if (marker) {
			this._unmountMarker(marker);
			marker.remove();
			this.pinMarkers.delete(marker);
		}
	}

	highlightMarker(stopId) {
		const marker = this.markersMap.get(stopId);
		if (!marker) return;

		// Update the reactive props (linked via $state)
		marker.props.isHighlighted = true;
		marker.setZIndexOffset(MARKER_Z_INDEX.SELECTED_STOP);
	}

	unHighlightMarker(stopId) {
		const marker = this.markersMap.get(stopId);
		if (!marker) return;

		marker.props.isHighlighted = false;
		marker.setZIndexOffset(MARKER_Z_INDEX.STOP);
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
			// reactive props object, but skip gracefully if that ever changes.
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

	/** Part of every provider's interface, but this basemap is quiet to begin with. */
	setBasemapDimmed() {}

	// Leaflet only activates markers on Enter, so we add Space for ARIA button parity.
	attachKeyboardActivation(el, onActivate) {
		el.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				e.stopPropagation();
				onActivate();
			}
		});
	}

	/**
	 * Apply aria-label and keyboard activation to a Leaflet marker element.
	 * Logs a warning when getElement() returns null so inaccessible markers are
	 * not silently shipped during teardown or before first render.
	 *
	 * @param {import('leaflet').Marker} marker
	 * @param {{ label?: string, onActivate?: () => void, context: string }} options
	 */
	setupMarkerAccessibility(marker, { label, onActivate, context }) {
		const el = marker.getElement();
		if (el) {
			if (label) {
				el.setAttribute('aria-label', label);
			}
			if (onActivate) {
				this.attachKeyboardActivation(el, onActivate);
			}
			return;
		}

		console.warn(
			`OpenStreetMapProvider: marker DOM element unavailable during ${context} accessibility setup`
		);
	}

	addStopRouteMarker(stop, stopTime = null, color = '#000000') {
		if (!this.map || !this.L) return;

		const customIcon = this.L.divIcon({
			html: `<svg width="24" height="24" viewBox="0 0 24 24" fill="#FFFFFF" stroke="${color}"
				stroke-width="2" style="display:block" aria-hidden="true">
				<circle cx="12" cy="12" r="4.5"/>
			</svg>`,
			className: 'route-stop-marker',
			iconSize: [24, 24],
			iconAnchor: [12, 12]
		});

		const marker = this.L.marker([stop.lat, stop.lon], {
			icon: customIcon,
			title: stop.name
		}).addTo(this.map);

		const open = () => this.openStopMarker(stop, stopTime);

		this.setupMarkerAccessibility(marker, {
			label: stop.name || undefined,
			onActivate: open,
			context: 'stop route marker'
		});

		marker.on('click', open);

		this.stopsMap.set(stop.id, stop);
		this.stopMarkers.push(marker);
	}

	openStopMarker(stop, stopTime = null) {
		if (this.globalInfoWindow) {
			this.map.closePopup(this.globalInfoWindow);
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

		this.globalInfoWindow = L.popup()
			.setLatLng([stop.lat, stop.lon])
			.setContent(popupContainer)
			.openOn(this.map);
	}

	updatePopupContent(stop, arrivalTime = null) {
		if (this.popupContentComponent && this.globalInfoWindow) {
			unmount(this.popupContentComponent);

			const popupContainer = document.createElement('div');

			this.popupContentComponent = mount(PopupContent, {
				target: popupContainer,
				props: {
					stop,
					arrivalTime: arrivalTime,
					handleStopMarkerSelect: () => this.handleStopMarkerSelect(stop)
				}
			});

			this.globalInfoWindow.setContent(popupContainer);
		}
	}

	removeStopMarkers() {
		this.stopMarkers.forEach((marker) => {
			marker.remove();
		});
		this.stopMarkers = [];
	}

	cleanupInfoWindow() {
		if (this.globalInfoWindow) {
			this.globalInfoWindow.close();
		}
		if (this.popupContentComponent) {
			unmount(this.popupContentComponent);
		}
		this.popupContentComponent = null;
		this.globalInfoWindow = null;
	}

	removeStopMarker(marker) {
		marker.remove();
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
		if (!this.map || !this.L) return null;

		const iconOptions = vehicleIconOptions(vehicle, routeType, emphasis, routeColor);
		const marker = this.L.marker([vehicle.position.lat, vehicle.position.lon], {
			icon: this._vehicleIcon(iconOptions),
			zIndexOffset: vehicleZIndex(emphasis)
		}).addTo(this.map);

		this.vehicleMarkers.push(marker);
		marker.vehicleIconOptions = iconOptions;
		marker.vehicleIconUrl = vehicleIconUrl(iconOptions, this._darkTheme);

		const vehicleData = $state(
			buildVehiclePopupData(vehicle, activeTrip, this.stopsMap, routeColor)
		);
		marker.vehicleData = vehicleData;

		const select = handlers.onSelect ?? (() => this.openVehiclePopup(marker));
		const names = this._vehicleNames(vehicle, activeTrip, routeType, marker.vehicleData);
		this.setupMarkerAccessibility(marker, {
			label: names.label,
			onActivate: select,
			context: 'vehicle marker'
		});
		marker.bindTooltip(textNode(names.tooltip), {
			direction: 'top',
			offset: [0, -28],
			className: 'vehicle-tooltip'
		});

		marker.on('click', select);
		if (handlers.onPoint) {
			marker.on('mouseover', () => handlers.onPoint(true));
			marker.on('mouseout', () => handlers.onPoint(false));
		}
		marker.on('popupclose', () => {
			if (marker.popupComponent) unmount(marker.popupComponent);
			marker.popupComponent = null;
			marker.unbindPopup();
			marker.onPopupClose?.();
		});

		return marker;
	}

	_vehicleNames(vehicle, activeTrip, routeType, { routeShortName }) {
		const identity = vehicleIdentity(vehicle, activeTrip, routeType, routeShortName);
		const translate = get(t);
		return {
			label: vehicleMarkerLabel(identity, translate),
			tooltip: vehicleTooltip(identity, translate)
		};
	}

	/**
	 * Opens a vehicle's card, which follows it. `onClose` runs however the card closes.
	 * `padding` is the part of the map covered by panels.
	 */
	openVehiclePopup(marker, { onClose, padding } = {}) {
		if (!marker || !this.map) return;
		marker.onPopupClose = onClose;
		if (marker.popupComponent) return;

		marker.vehicleData.onClose = () => this.closeVehiclePopup(marker);
		const container = document.createElement('div');
		marker.popupComponent = mount(VehicleCard, {
			target: container,
			props: marker.vehicleData
		});
		marker.bindPopup(container, {
			closeButton: false,
			// Whoever opened the card decides what Escape closes first.
			closeOnEscapeKey: false,
			offset: [0, -26],
			maxWidth: 320,
			// Only moves the map when the card would be cut off, or under the panel.
			...toAutoPanPadding(padding)
		});
		marker.closeTooltip();
		marker.openPopup();
	}

	closeVehiclePopup(marker) {
		marker?.closePopup();
	}

	updateVehicleMarker(
		marker,
		vehicleStatus,
		activeTrip,
		routeType,
		emphasis = 'normal',
		routeColor = undefined
	) {
		if (!this.map || !this.L || !marker) return;

		marker.vehicleIconOptions = vehicleIconOptions(vehicleStatus, routeType, emphasis, routeColor);

		const current = marker.getLatLng();
		animateMarkerTo(
			marker,
			{ lat: current.lat, lng: current.lng },
			{ lat: vehicleStatus.position.lat, lng: vehicleStatus.position.lon },
			(lat, lng) => marker.setLatLng([lat, lng]),
			{ routePaths: this._getRoutePaths() }
		);
		this._drawVehicleIcon(marker);
		// setIcon doesn't touch stacking order, so update the offset directly to
		// reflect the current highlight state (divIcon ignores zIndexOffset).
		marker.setZIndexOffset(vehicleZIndex(emphasis));

		Object.assign(
			marker.vehicleData,
			buildVehiclePopupData(vehicleStatus, activeTrip, this.stopsMap, routeColor)
		);
		// The headsign can change mid-trip.
		const names = this._vehicleNames(vehicleStatus, activeTrip, routeType, marker.vehicleData);
		marker.setTooltipContent(textNode(names.tooltip));
		marker.getElement()?.setAttribute('aria-label', names.label);
	}

	/** Skips an icon that already looks right, so its pulse doesn't start over. */
	_drawVehicleIcon(marker) {
		const url = vehicleIconUrl(marker.vehicleIconOptions, this._darkTheme);
		if (url === marker.vehicleIconUrl) return;
		marker.vehicleIconUrl = url;
		marker.setIcon(this._vehicleIcon(marker.vehicleIconOptions, url));
	}

	_vehicleIcon(iconOptions, url = vehicleIconUrl(iconOptions, this._darkTheme)) {
		const size = vehicleIconSize(iconOptions.emphasis);
		const hitSize = vehicleHitRadius(iconOptions.emphasis) * 2;
		return this.L.divIcon({
			html: `<img alt="" src="${url}" /><span style="width:${hitSize}px;height:${hitSize}px"></span>`,
			iconSize: [size, size],
			iconAnchor: [size / 2, size / 2],
			className: 'vehicle-marker'
		});
	}

	_refreshVehicleMarkerIcons() {
		for (const marker of this.vehicleMarkers) {
			if (marker.vehicleIconOptions) this._drawVehicleIcon(marker);
		}
	}
	removeVehicleMarker(marker) {
		if (marker) {
			cancelMarkerAnimation(marker);
			marker.remove();
			const index = this.vehicleMarkers.indexOf(marker);
			if (index > -1) {
				this.vehicleMarkers.splice(index, 1);
			}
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

		this.vehicleMarkers.forEach((marker) => {
			cancelMarkerAnimation(marker);
			marker.remove();
		});
		this.vehicleMarkers = [];
	}

	/**
	 * Returns the currently drawn route shapes as plain coordinate arrays, used
	 * to animate vehicles along the route instead of in a straight line.
	 * @returns {Array<Array<{lat:number,lng:number}>>}
	 */
	_getRoutePaths() {
		return (
			this.polylines
				.map((polyline) => polyline._routePath ?? polyline.getLatLngs())
				// getLatLngs() nests one level for multi-segment polylines; flatten
				// that single level so a vertex list is always one level deep.
				.map((points) => (Array.isArray(points) ? points.flat(1) : []))
				.filter((points) => points.length >= 2)
				.map((points) => points.map((ll) => ({ lat: ll.lat, lng: ll.lng })))
		);
	}

	addListener(event, callback) {
		if (!browser || !this.map) return;
		this.map.on(event, callback);
	}

	/**
	 * Shows the user's location. There is only ever one such marker: repeat calls
	 * move the existing one, so successive location fixes can't leave a trail of
	 * stale blue dots behind.
	 */
	addUserLocationMarker(latLng) {
		if (!browser || !this.map) return null;

		if (this.userLocationMarker) {
			this.userLocationMarker.setLatLng([latLng.lat, latLng.lng]);
			return this.userLocationMarker;
		}

		this.userLocationMarker = this.L.circleMarker([latLng.lat, latLng.lng], {
			pane: USER_LOCATION_PANE,
			// A line under it can still be tapped.
			interactive: false,
			radius: 8,
			fillColor: '#007BFF',
			fillOpacity: 1,
			color: '#FFFFFF',
			weight: 2
		}).addTo(this.map);

		return this.userLocationMarker;
	}

	removeUserLocationMarker() {
		if (!browser || !this.map || !this.userLocationMarker) return;
		this.map.removeLayer(this.userLocationMarker);
		this.userLocationMarker = null;
	}

	setCenter(latLng) {
		if (!browser || !this.map) return;
		this._moveMap(() => this.map.setView([latLng.lat, latLng.lng]));
	}

	/**
	 * Moves the map now, or after a zoom that is under way: Leaflet ignores anywhere it is
	 * sent while it animates one, or takes it back as the zoom ends. Only the latest move
	 * that waits is still wanted.
	 *
	 * @param {() => void} move
	 * @param {() => void} [onDropped] - Called as another move takes its place, which can be
	 *   long after it has ended.
	 */
	_moveMap(move, onDropped) {
		this._dropLastMove();
		if (!this.map._animatingZoom) {
			this._lastMove = { onDropped };
			move();
			return;
		}
		// Asked again then: a resize, say, also ends a move, with the zoom still under way.
		const retry = () => {
			this._lastMove = null;
			this._moveMap(move, onDropped);
		};
		this._lastMove = { retry, onDropped };
		this.map.once('moveend', retry);
	}

	_dropLastMove() {
		if (!this._lastMove) return;
		const { retry, onDropped } = this._lastMove;
		this._lastMove = null;
		if (retry) this.map.off('moveend', retry);
		onDropped?.();
	}

	getCenter() {
		if (!browser || !this.map) return { lat: 0, lng: 0 };
		const center = this.map.getCenter();
		return { lat: center.lat, lng: center.lng };
	}

	getZoom() {
		if (!browser || !this.map) return 0;
		return this.map.getZoom();
	}

	/**
	 * The zoom at which the world is 256 * 2^zoom pixels wide. Other maps number their
	 * levels otherwise, so anything measured in pixels needs this one.
	 */
	getScaleZoom() {
		return this.getZoom();
	}

	getMaxZoom() {
		return this.map?.getMaxZoom() ?? Infinity;
	}

	getMinZoom() {
		return this.map?.getMinZoom() ?? 0;
	}

	onZoomChange(callback) {
		const map = this.map;
		map.on('zoomend zoomlevelschange', callback);
		return () => map.off('zoomend zoomlevelschange', callback);
	}

	zoomBy(delta) {
		this.map?.setZoom(this.map.getZoom() + delta);
	}

	_unmountMarker(marker) {
		if (marker.component) {
			unmount(marker.component);
			marker.component = null;
		}
	}

	removeMarker(marker) {
		if (!marker) return;
		this._unmountMarker(marker);
		this.map?.removeLayer(marker);

		const stopId = marker.props?.stop.id;
		if (this.markersMap.get(stopId) === marker) this.markersMap.delete(stopId);
	}

	clearAllStopMarkers() {
		// Clear the main stop markers and their mounted Svelte components.
		for (const marker of this.markersMap.values()) {
			this._unmountMarker(marker);
			this.map?.removeLayer(marker);
		}
		this.markersMap.clear();
	}

	hasMarker(stopId) {
		return this.markersMap.has(stopId);
	}

	getMarker(stopId) {
		return this.markersMap.get(stopId);
	}

	/** @returns {boolean} whether the basemap is being loaded again for it */
	setTheme(theme) {
		this._darkTheme = theme === 'dark';
		if (!browser || !this.map) return false;
		this._refreshVehicleMarkerIcons();

		const previousLayer = this.maplibreLayer;
		this._showBasemap(this._darkTheme ? 'dark' : 'light');
		return this.maplibreLayer !== previousLayer;
	}

	/** Asks again for streets that couldn't be loaded. Whatever is drawn over them stays. */
	reloadBasemap() {
		const basemap = this.currentBasemap;
		this.currentBasemap = null;
		this._showBasemap(basemap);
	}

	/** @param {string} basemap - 'light', 'dark', or the name of an OpenFreeMap style */
	_showBasemap(basemap) {
		// Rebuilding the MapLibre layer re-fetches the style, sprites, glyph fonts,
		// and vector tiles. Skip it when the style is unchanged — otherwise the
		// themeChange dispatched right after initMap tears down and rebuilds the
		// layer with the identical style, doubling the map's cold-load network cost.
		if (basemap === this.currentBasemap) return;
		this.currentBasemap = basemap;

		if (this.maplibreLayer) this.map.removeLayer(this.maplibreLayer);
		this.maplibreLayer = createBasemapLayer(this.L, {
			attribution: BASEMAP_ATTRIBUTION,
			// Leaflet handles the wheel, drags and taps. MapLibre would act on them too, and
			// move the streets away from the stops.
			interactive: false
		}).addTo(this.map);
		this._network.attach(this.maplibreLayer.getMaplibreMap());

		const isThemed = basemap === 'light' || basemap === 'dark';
		this.maplibreLayer.getMaplibreMap().setStyle(
			styleUrl(isThemed ? BASE_STYLE : basemap),
			isThemed
				? {
						transformStyle: (_previous, style) => quietBasemap(style, { dark: basemap === 'dark' })
					}
				: undefined
		);
	}

	/**
	 * Creates a polyline from an encoded shape, returning `null` outside the
	 * browser, before the map is initialized, or when the shape decodes to empty.
	 *
	 * This returns a synchronous `Polyline|null` handle, matching the other map
	 * providers. It returns `null` on decode failure.
	 *
	 * `options.onPoint(isPointedAt)` hears the pointer coming onto the line and leaving it.
	 */
	createPolyline(points, options = {}) {
		if (!browser || !this.map) return null;

		const decodedPolyline = PolylineUtil.decode(points);
		if (!decodedPolyline || decodedPolyline.length === 0) {
			console.error('Failed to decode polyline:', points);
			return null;
		}

		const withArrow = options.withArrow ?? true;
		const weight = options.weight || 4;
		const pane = options.pane;

		const polylineOpts = {
			color: options.color || COLORS.POLYLINE,
			weight,
			opacity: options.opacity ?? 1,
			lineCap: 'round',
			lineJoin: 'round'
		};
		if (pane) polylineOpts.pane = pane;
		if (options.dashArray) {
			polylineOpts.dashArray = options.dashArray;
		}
		const polyline = options.lane
			? exactPolyline(this.L, decodedPolyline, polylineOpts)
			: new this.L.Polyline(decodedPolyline, polylineOpts);
		polyline.addTo(this.map);

		if (options.lane) {
			polyline._isLane = true;
			polyline._routePath = decodedPolyline.map(([lat, lng]) => ({ lat, lng }));
			// Kept off this.polylines (like arrowDecorator) so fitToPolylines,
			// getPolylinesCount and _getRoutePaths don't double-count it, and torn down
			// with its polyline.
			polyline._casing = exactPolyline(this.L, decodedPolyline, {
				...polylineOpts,
				color: laneCasingColor(options.color),
				weight: weight + LANE_CASING_EXTRA,
				pane: ROUTE_PANE.CASING
			}).addTo(this.map);
		}

		if (options.onPoint) this._reportPointing(polyline, options.onPoint);
		this.polylines.push(polyline);

		if (withArrow) this._drawArrows(polyline, options.color);

		return polyline;
	}

	/**
	 * A line that is moved in the page while the pointer is on it, as stacking can do,
	 * may get no mouseout. So the pointer coming onto anything else counts as leaving too.
	 */
	_reportPointing(polyline, onPoint) {
		let isPointedAt = false;
		const leave = () => {
			if (!isPointedAt) return;
			isPointedAt = false;
			document.removeEventListener('mouseover', leaveIfElsewhere, true);
			onPoint(false);
		};
		const leaveIfElsewhere = ({ target }) => {
			if (target !== polyline._path) leave();
		};
		polyline.on('mouseover', () => {
			if (isPointedAt) return;
			isPointedAt = true;
			document.addEventListener('mouseover', leaveIfElsewhere, true);
			onPoint(true);
		});
		polyline.on('mouseout', leave);
	}

	/** (Re)draws a line's arrows, which can't follow a change of path or pane. */
	_drawArrows(polyline, color) {
		polyline.arrowDecorator?.remove();
		polyline.arrowDecorator = null;
		if (polyline._isLane && !hasChevrons(polyline.options.weight)) return;
		polyline.arrowDecorator = this.L.polylineDecorator(polyline, {
			patterns: this._arrowPatterns(polyline, color)
		}).addTo(this.map);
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
		// Not a line cleared off the map: its new arrows would go back on without it.
		if (!this.map || !this.hasPolyline(polyline)) return;
		polyline.setLatLngs(path);
		polyline.setStyle({ weight, opacity });
		polyline._casing.setLatLngs(path);
		polyline._casing.setStyle({ weight: weight + LANE_CASING_EXTRA, opacity });
		this._drawArrows(polyline, polyline.options.color);
	}

	/** Puts these lines, which share a layer, in order: the last one on top. */
	stackPolylines(polylines) {
		// The top one stays put and the rest go under it. It may be under the pointer, and
		// a line that is moved in the page never says that the pointer left it.
		for (const polyline of polylines.slice(0, -1).reverse()) polyline.bringToBack();
	}

	/** How long a lane is on screen at this zoom. */
	_pixelLength(polyline) {
		const points = polyline.getLatLngs().map((latLng) => this.map.project(latLng));
		return points
			.slice(1)
			.reduce((sum, { x, y }, i) => sum + Math.hypot(x - points[i].x, y - points[i].y), 0);
	}

	/** Direction arrows for a line, stacked just above the pane the line is in. */
	_arrowPatterns(polyline, lineColor) {
		const linePane = polyline.options.pane;
		const pane = ROUTE_ARROW_PANE[linePane] ?? linePane;
		if (polyline._isLane) {
			const style = {
				color: chevronColor(lineColor),
				weight: CHEVRON_STROKE,
				opacity: polyline.options.opacity,
				interactive: false,
				...(pane ? { pane } : {})
			};
			const buildSymbol = (place, _path, map) => {
				const center = map.project(place.latLng);
				// Measured from straight up, where the chevron points along +x.
				const angle = ((place.heading - 90) * Math.PI) / 180;
				const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
				const points = CHEVRON.map(([x, y]) =>
					map.unproject([center.x + x * cos - y * sin, center.y + x * sin + y * cos])
				);
				return exactPolyline(this.L, points, style);
			};
			// The decorator puts the first one at its offset even if the line ends sooner.
			const offset = Math.min(CHEVRON_SPACING, this._pixelLength(polyline)) / 2;
			return [{ offset, repeat: CHEVRON_SPACING, symbol: { buildSymbol } }];
		}
		const color = polylineArrowColor(lineColor);
		return [
			{
				offset: 0,
				repeat: 125,
				symbol: this.L.Symbol.arrowHead({
					pixelSize: 12,
					pathOptions: {
						color,
						fill: true,
						fillColor: color,
						fillOpacity: 0.85,
						...(pane ? { pane } : {})
					}
				})
			}
		];
	}

	// Recolor in place so a theme switch preserves the camera, casing and reveal.
	setPolylineColor(polyline, color) {
		if (!polyline) return;
		polyline.setStyle({ color: color || COLORS.POLYLINE });
		if (polyline.arrowDecorator) {
			polyline.arrowDecorator.setPatterns(this._arrowPatterns(polyline, color));
		}
		if (polyline._isLane) polyline._casing.setStyle({ color: laneCasingColor(color) });
	}

	/**
	 * Moves an already-drawn polyline to a different stacking pane — used to
	 * promote the expanded arrival's route above its peers.
	 *
	 * Not a property set: Leaflet's Path.beforeAdd resolves
	 * `this._renderer = map.getRenderer(this)` once, at add time, from
	 * `layer.options.pane`. Assigning `polyline.options.pane` on an
	 * already-added layer does nothing on its own — the layer must be
	 * detached and reattached for the new pane to take effect.
	 *
	 * SVG._initPath creates a brand-new `<path>` DOM element on every onAdd,
	 * discarding any in-flight reveal transition, so a pending
	 * `_drawTimeoutId` is cleared first — left alone, it would later fire its
	 * "clear the inline dash styles" step against the dead node.
	 *
	 * The arrow decorator bakes `pane` into its `Symbol.arrowHead`
	 * `pathOptions` at construction time, so it has to be recreated, not just
	 * re-added, to follow the line into its new pane.
	 *
	 * Uses `layer.remove()`, not `this.removePolyline()`: that helper also
	 * splices the layer out of `this.polylines`, and `addTo()` doesn't push it
	 * back in, so a later `clearAllPolylines()` would leak this layer.
	 *
	 * The casing is left untouched in its own pane — only the colored line
	 * (and its arrows) move.
	 */
	setPolylineLayer(polyline, pane) {
		// Not a line cleared off the map: this would put it back.
		if (!this.map || !this.hasPolyline(polyline)) return;

		if (polyline._drawTimeoutId) {
			clearTimeout(polyline._drawTimeoutId);
			polyline._drawTimeoutId = null;
		}

		polyline.remove();
		polyline.options.pane = pane;
		polyline.addTo(this.map);

		if (polyline.arrowDecorator) this._drawArrows(polyline, polyline.options.color);
	}

	removePolyline(polyline) {
		if (!polyline) return;

		if (polyline._drawTimeoutId) {
			clearTimeout(polyline._drawTimeoutId);
			polyline._drawTimeoutId = null;
		}

		if (polyline.arrowDecorator) {
			polyline.arrowDecorator.remove();
			polyline.arrowDecorator = null;
		}

		if (polyline._casing) {
			polyline._casing.remove();
			polyline._casing = null;
		}

		polyline.remove();

		const index = this.polylines.indexOf(polyline);
		if (index > -1) {
			this.polylines.splice(index, 1);
		}
	}

	/**
	 * Clears all polylines from the map and resets the tracking array.
	 * This provides a centralized way to manage polyline cleanup for better state management.
	 */
	clearAllPolylines() {
		if (!browser || !this.map) return;

		this.polylines.forEach((polyline) => {
			if (polyline) {
				if (polyline._drawTimeoutId) {
					clearTimeout(polyline._drawTimeoutId);
					polyline._drawTimeoutId = null;
				}
				if (polyline.arrowDecorator) {
					polyline.arrowDecorator.remove();
					polyline.arrowDecorator = null;
				}
				if (polyline._casing) {
					polyline._casing.remove();
					polyline._casing = null;
				}
				polyline.remove();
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
		if (!browser || !this.map) return;
		this._network.setRoutes(
			routes.map(({ id, lines, color, weight, opacity }) => ({
				id,
				color,
				weight,
				opacity,
				lines: lines.map((encoded) => PolylineUtil.decode(encoded).map(([lat, lng]) => [lng, lat]))
			}))
		);
		if (!onSelect) return;

		// The lines are part of the basemap, which doesn't hear of clicks: Leaflet does.
		this._onNetworkClick = (event) => {
			if (this._isClosingMenu) return;
			const routeId = this._network.routeAt(event.latlng);
			if (routeId) onSelect(routeId);
		};
		// Once a frame, and not while the map is being dragged.
		let hoverFrame = 0;
		this._onNetworkHover = (event) => {
			if (hoverFrame || event.originalEvent?.buttons) return;
			hoverFrame = requestAnimationFrame(() => {
				hoverFrame = 0;
				if (!this.map || !this._onNetworkHover) return;
				this.map.getContainer().style.cursor = this._network.routeAt(event.latlng) ? 'pointer' : '';
			});
		};
		this.map.on('click', this._onNetworkClick);
		this.map.on('mousemove', this._onNetworkHover);
	}

	/**
	 * @param {Map<string, import('$lib/network/types').NetworkLineStyle>} styles - Of the routes whose style has changed
	 * @param {string | null} [frontRouteId] - The route to draw over the others
	 */
	styleNetwork(styles, frontRouteId = null) {
		this._network.setStyles(styles, frontRouteId);
	}

	/**
	 * Where the region's vehicles are now, replacing the dots drawn before.
	 *
	 * @param {import('$lib/network/types').NetworkDot[]} dots
	 */
	drawNetworkVehicles(dots) {
		this._network.setDots(dots);
	}

	clearNetwork() {
		this._network.clear();
		if (!this.map || !this._onNetworkClick) return;
		this.map.off('click', this._onNetworkClick);
		this.map.off('mousemove', this._onNetworkHover);
		this.map.getContainer().style.cursor = '';
		this._onNetworkClick = null;
		this._onNetworkHover = null;
	}

	/**
	 * Draws an on-demand zone. Kept off this.polylines so route fitting and
	 * clearAllPolylines never touch zones.
	 * @param {any} geometry - GeoJSON Polygon or MultiPolygon
	 * @param {{ color?: string, fillOpacity?: number, weight?: number, opacity?: number, halo?: { weight: number, opacity: number } | null, interactive?: boolean, onClick?: () => void }} style
	 * @returns {LeafletPolygonHandle | null}
	 */
	createPolygon(geometry, style = {}) {
		if (!browser || !this.map) return null;
		const latLngs = polygonsOf(geometry).map((rings) =>
			rings.map((ring) => ring.map(([lon, lat]) => [lat, lon]))
		);
		if (!latLngs.length) return null;

		const halo = style.halo
			? new this.L.Polygon(latLngs, this._zoneHaloOptions(style)).addTo(this.map)
			: null;
		const polygon = new this.L.Polygon(latLngs, this._zoneOptions(style)).addTo(this.map);
		polygon._halo = halo;
		if (style.interactive && style.onClick) {
			polygon.on('click', (event) => {
				// Keep the click from reaching the map (context menu, deselect).
				this.L.DomEvent.stopPropagation(event);
				style.onClick();
			});
		}
		this.polygons.push(polygon);
		return polygon;
	}

	_zoneOptions(style) {
		return {
			pane: ZONE_PANE,
			color: style.color,
			weight: style.weight ?? 2,
			opacity: style.opacity ?? 1,
			fillColor: style.color,
			fillOpacity: style.fillOpacity ?? 0.2,
			interactive: Boolean(style.interactive)
		};
	}

	_zoneHaloOptions(style) {
		return {
			pane: ZONE_PANE,
			color: style.color,
			weight: style.halo.weight,
			opacity: style.halo.opacity,
			fill: false,
			interactive: false
		};
	}

	setPolygonStyle(polygon, style) {
		if (!polygon) return;
		const { color, weight, opacity, fillColor, fillOpacity } = this._zoneOptions(style);
		polygon.setStyle({ color, weight, opacity, fillColor, fillOpacity });
		if (polygon._halo && style.halo) {
			polygon._halo.setStyle({
				color: style.color,
				weight: style.halo.weight,
				opacity: style.halo.opacity
			});
		}
	}

	removePolygon(polygon) {
		if (!polygon) return;
		polygon._halo?.remove();
		polygon.remove();
		this.polygons = this.polygons.filter((item) => item !== polygon);
	}

	clearAllPolygons() {
		for (const polygon of [...this.polygons]) this.removePolygon(polygon);
	}

	/**
	 * @param {{ north: number, south: number, east: number, west: number }} bounds
	 * @param {{ padding?: number | { top?: number, right?: number, bottom?: number, left?: number } }} [options]
	 * @returns {Promise<boolean>} Resolves as the map stops, there or where the rider took hold
	 *   of it; to false if it was sent elsewhere before that.
	 */
	fitToBounds(bounds, options = {}) {
		if (!browser || !this.map) return Promise.resolve(false);
		const latLngBounds = this.L.latLngBounds(
			[bounds.south, bounds.west],
			[bounds.north, bounds.east]
		);
		return new Promise((resolve) => {
			const handleMoveEnd = () => {
				// A resize, say, ends a move with the zoom still under way.
				if (this.map?._animatingZoom) this.map.once('moveend', handleMoveEnd);
				else resolve(true);
			};
			this._moveMap(
				() => {
					// Ends any earlier move, which would be taken for the end of this one. Not
					// with stop(), which in the middle of a flight zooms to the nearest whole
					// level a frame later, and can take the map back from where this one put it.
					this.map._stop();
					this.map.once('moveend', handleMoveEnd);
					this.map.fitBounds(latLngBounds, {
						...toLeafletPadding(options.padding),
						animate: true
					});
				},
				() => resolve(false)
			);
		});
	}

	getPolylinesCount() {
		return this.polylines.length;
	}

	panTo(lat, lng) {
		if (!browser || !this.map) return;
		this._moveMap(() => this.map.panTo([lat, lng]));
	}

	flyTo(lat, lng, zoom = 15, options = {}) {
		if (!browser || !this.map) return;

		let center = [lat, lng];
		// `offsetX` and `offsetY` (fractions of the map's size) settle the marker that
		// far right of and above true center, clear of the panel or sheet. Project at
		// the destination zoom, nudge the center point, then unproject to a latlng.
		if (options.offsetX || options.offsetY) {
			const point = this.map.project([lat, lng], zoom);
			const size = this.map.getSize();
			point.x -= size.x * (options.offsetX ?? 0);
			point.y += size.y * (options.offsetY ?? 0);
			center = this.map.unproject(point, zoom);
		}

		this._moveMap(() => this.map.flyTo(center, zoom, { animate: options.animate ?? true }));
	}

	setZoom(zoom) {
		if (!browser || !this.map) return;
		this.map.setZoom(zoom);
	}

	/**
	 * Toggles the visibility of all route polylines (and their arrow
	 * decorators) without removing them from the tracking array.
	 * @param {boolean} visible
	 */
	_setPolylinesVisible(visible) {
		this.polylines.forEach((polyline) => {
			[polyline, polyline._casing, polyline.arrowDecorator].forEach((layer) => {
				if (!layer) return;
				if (visible) {
					if (!this.map.hasLayer(layer)) layer.addTo(this.map);
				} else if (this.map.hasLayer(layer)) {
					this.map.removeLayer(layer);
				}
			});
		});
	}

	/**
	 * Reveals polylines with a "draw from start to end" animation using the SVG
	 * stroke-dashoffset technique, without touching the camera. The direction-arrow
	 * decorators are added once the line has finished drawing.
	 *
	 * @param {{ only?: Array | null, duration?: number }} [options] `only` limits
	 *   the animation to specific polylines — used by the stop-selection layer,
	 *   whose routes resolve one at a time and must not re-animate their
	 *   neighbors. The sentinel is *absence*, not emptiness: omit `only` (or pass
	 *   `null`/`undefined`) to reveal every tracked polyline, but an explicit
	 *   array — including an empty one — is taken literally, so `only: []`
	 *   animates nothing.
	 */
	revealPolylines({ only = null, duration = 1.2 } = {}) {
		const targets = only ?? this.polylines;

		targets.forEach((polyline) => {
			if (!polyline) return;
			// The casing is a second, wider stroke drawn underneath. It is deliberately
			// absent from this.polylines (like arrowDecorator) so it can't double-count
			// in fitToPolylines/_getRoutePaths, so reveal it explicitly here.
			[polyline._casing, polyline].forEach((layer) => {
				if (!layer) return;
				if (!this.map.hasLayer(layer)) layer.addTo(this.map);
			});

			const path = polyline._path;
			const addDecorator = () => {
				if (polyline.arrowDecorator && !this.map.hasLayer(polyline.arrowDecorator)) {
					polyline.arrowDecorator.addTo(this.map);
				}
			};

			// SVG renderer only: fall back to an instant reveal otherwise.
			if (!path || typeof path.getTotalLength !== 'function') {
				addDecorator();
				return;
			}

			[polyline._casing, polyline].forEach((layer) => {
				const layerPath = layer?._path;
				if (!layerPath || typeof layerPath.getTotalLength !== 'function') return;
				const length = layerPath.getTotalLength();
				layerPath.style.transition = 'none';
				layerPath.style.strokeDasharray = `${length} ${length}`;
				layerPath.style.strokeDashoffset = `${length}`;
				// Force a reflow so the starting offset is applied before transitioning.
				layerPath.getBoundingClientRect();
				layerPath.style.transition = `stroke-dashoffset ${duration}s ease-in-out`;
				layerPath.style.strokeDashoffset = '0';
			});

			// Clear any prior pending reveal for this polyline before scheduling a
			// new one — otherwise a second call within `duration` overwrites the
			// stored id, orphaning the first timer so it later fires against a
			// removed or reused DOM node (removePolyline/clearAllPolylines only
			// ever clear the single stored id).
			if (polyline._drawTimeoutId) {
				clearTimeout(polyline._drawTimeoutId);
				polyline._drawTimeoutId = null;
			}

			polyline._drawTimeoutId = setTimeout(() => {
				polyline._drawTimeoutId = null;
				// Bail if the polyline was cleared mid-draw (e.g. rapid route switch).
				if (!this.map.hasLayer(polyline)) return;
				// Clear the inline styles so the original stroke (e.g. the dashed
				// pattern used for walking legs) is restored once drawing is done.
				[polyline._casing, polyline].forEach((layer) => {
					const layerPath = layer?._path;
					if (!layerPath) return;
					layerPath.style.transition = '';
					layerPath.style.strokeDasharray = '';
					layerPath.style.strokeDashoffset = '';
				});
				addDecorator();
			}, duration * 1000);
		});
	}

	/**
	 * Smoothly flies the map view to the bounds of all currently drawn
	 * polylines so the full route is centered and visible. Returns true when a
	 * fit was applied.
	 * @param {{ padding?: number | [number, number] | { top?: number, right?: number, bottom?: number, left?: number }, maxZoom?: number, duration?: number, drawDuration?: number }} [options]
	 * @returns {Promise<boolean>} resolves once the route reveal begins
	 */
	async fitToPolylines(options = {}) {
		if (!browser || !this.map || this.polylines.length === 0) return false;

		const bounds = this.L.latLngBounds([]);
		this.polylines.forEach((polyline) => {
			bounds.extend(polyline.getBounds());
		});

		if (!bounds.isValid()) return false;

		const duration = options.duration ?? 0.8;

		// Tag this load so a superseded reveal (a newer route started before this
		// one's moveend/fallback fired) can detect it's stale and skip drawing.
		const token = ++this._fitToken;

		// The route draws itself in from its start, which would be missed while the camera
		// is still on its way. Hide it until then.
		this._setPolylinesVisible(false);

		return new Promise((resolve) => {
			let revealed = false;
			const reveal = () => {
				if (revealed) return;
				revealed = true;
				// A newer route load has taken over; don't draw its polylines here.
				if (token !== this._fitToken) {
					resolve(false);
					return;
				}
				this.revealPolylines({ duration: options.drawDuration ?? 1.2 });
				// Resolve as the route starts drawing so callers can reveal stop
				// markers in sync, rather than before the camera has settled.
				resolve(true);
			};
			// Fallback in case the view doesn't change enough to fire `moveend`, or another
			// move takes the place of this one while it waits for a zoom.
			const revealLater = () => setTimeout(reveal, duration * 1000 + 250);
			let fallback = revealLater();

			this._moveMap(() => {
				// Not before: the zoom it waited for, or a pan it cuts short, ends with a
				// `moveend` too.
				this.map._stop();
				this.map.once('moveend', reveal);
				clearTimeout(fallback);
				fallback = revealLater();
				this.map.flyToBounds(bounds, {
					...toLeafletPadding(options.padding),
					maxZoom: options.maxZoom ?? 16,
					duration
				});
			});
		});
	}

	enableContextMenu() {
		if (!this.map) return;
		// The menu closes itself on preclick: listening before there is one hears of it first.
		this.map.on('preclick', () => {
			this._isClosingMenu = Boolean(this.contextMenuPopup?.isOpen());
		});
		this.map.on('contextmenu', (e) => {
			this.showContextMenu(e.latlng);
		});
	}

	showContextMenu(latlng) {
		this.closeContextMenu();

		const popupContainer = document.createElement('div');

		const dispatchAndClose = (type) => {
			window.dispatchEvent(
				new CustomEvent('contextMenuTripPlan', {
					detail: { type, lat: latlng.lat, lng: latlng.lng }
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

		this.contextMenuPopup = L.popup({ closeButton: false, className: 'context-menu-popup' })
			.setLatLng([latlng.lat, latlng.lng])
			.setContent(popupContainer)
			.openOn(this.map);

		this.contextMenuPopup.on('remove', () => {
			if (this.contextMenuComponent) {
				unmount(this.contextMenuComponent);
				this.contextMenuComponent = null;
			}
		});
	}

	closeContextMenu() {
		if (this.contextMenuPopup) {
			this.map.closePopup(this.contextMenuPopup);
			this.contextMenuPopup = null;
		}
	}

	getBoundingBox() {
		const bounds = this.map.getBounds();
		const ne = bounds.getNorthEast();
		const sw = bounds.getSouthWest();
		return {
			north: ne.lat,
			east: ne.lng,
			south: sw.lat,
			west: sw.lng
		};
	}

	destroy() {
		this._destroyed = true;
		this.clearAllStopMarkers();
		for (const marker of this.pinMarkers) this.removePinMarker(marker);
		if (!this.map) return;
		this._dropLastMove();
		this.removeStopMarkers();
		this.clearVehicleMarkers();
		this.clearAllPolylines();
		this.clearAllPolygons();
		this.clearNetwork();
		this.removeUserLocationMarker();
		this.cleanupInfoWindow();
		this.closeContextMenu();
		this.removeZoomControl();
		this._network.attach(null);
		this.map.remove?.();
		this.map = null;
		this.maplibreLayer = null;
	}
}
