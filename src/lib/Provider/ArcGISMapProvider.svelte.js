/* eslint-disable no-restricted-syntax */
import { drawnOrWaited } from '$lib/MapHelpers/basemapDrawn';
import { browser } from '$app/environment';
import StopMarker from '$components/map/StopMarker.svelte';
import PopupContent from '$components/map/PopupContent.svelte';
import VehicleCard from '$components/map/VehicleCard.svelte';
import ContextMenuPopup from '$components/map/ContextMenuPopup.svelte';
import ZoomControl from '$components/map/ZoomControl.svelte';
import TripPlanPinMarker from '$components/trip-planner/tripPlanPinMarker.svelte';
import { SHOW_ROUTE_LABELS_AT_ZOOM } from '$config/routeConfig';
import { COLORS } from '$lib/colors';
import { polylineArrowColor } from '$lib/colorUtils';
import {
	vehicleHitRadius,
	vehicleIconOptions,
	vehicleIconSize,
	vehicleIconUrl
} from '$lib/MapHelpers/vehicleIcon';
import { SignLayout } from '$lib/MapHelpers/signLayout';
import { stopIcon } from '$lib/MapHelpers/stopSign';
import { animateMarkerTo, cancelMarkerAnimation } from '$lib/MapHelpers/animateMarker';
import { buildVehiclePopupData } from '$lib/vehicleUtils';
import { vehicleIdentity, vehicleTooltip } from '$lib/vehicleName';
import { ROUTE_PANE } from '$lib/mapPanes.js';
import PolylineUtil from 'polyline-encoded';
import {
	CHEVRON,
	CHEVRON_SPACING,
	CHEVRON_STROKE,
	LANE_CASING_EXTRA,
	METERS_PER_PIXEL_AT_ZOOM_0,
	chevronColor,
	hasChevrons,
	laneCasingColor
} from '$lib/routeLanes';
import { polygonsOf, orientRing } from '$lib/MapHelpers/zoneGeometry.js';
import { isFadedStyle, restyledDots } from '$lib/network/style';
import { resolveCustomBasemap } from '$lib/arcgisBasemap';
import { mount, unmount } from 'svelte';
import { get } from 'svelte/store';
import { t } from 'svelte-i18n';

/** @typedef {import('@arcgis/core/Graphic.js').default & { _halo?: import('@arcgis/core/Graphic.js').default | null, _onClick?: (() => void) | null }} ArcGISPolygonHandle */

const DEFAULT_BASEMAP = 'streets-navigation-vector';
const DARK_BASEMAP = 'dark-gray-vector';
const INITIAL_ZOOM = 14;
// Esri's basemaps have tiles this wide, in pixels, which sets how far in each level is.
const ESRI_TILE_SIZE = 512;

function toArcGISPadding(padding) {
	if (padding == null) return { top: 50, right: 50, bottom: 50, left: 50 };
	if (typeof padding === 'number') {
		return { top: padding, right: padding, bottom: padding, left: padding };
	}
	if (Array.isArray(padding)) {
		const [horizontal = 50, vertical = horizontal] = padding;
		return { top: vertical, right: horizontal, bottom: vertical, left: horizontal };
	}
	return {
		top: padding.top ?? 50,
		right: padding.right ?? 50,
		bottom: padding.bottom ?? 50,
		left: padding.left ?? 50
	};
}

// The SDK sizes lines in points. Lanes are a set number of pixels apart, so theirs
// must be exact.
const POINTS_PER_PIXEL = 0.75;

/** ArcGIS Maps SDK implementation of Wayfinder's map-provider contract. */
export default class ArcGISMapProvider {
	/** The lines of every route of the region, by route, while they are all drawn. */
	// bookkeeping, not read reactively
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	_networkLines = new Map();
	/** The vehicles as last drawn, each in the same place as its graphic in the layer. */
	_networkDots = [];

	/**
	 * @param {string} apiKey
	 * @param {import('$lib/arcgisBasemap').CustomBasemapSettings | null | undefined} customBasemap
	 *   `{ url, darkUrl, mode }`; see `resolveCustomBasemap`.
	 * @param {Function} handleStopMarkerSelect
	 */
	constructor(apiKey, customBasemap, handleStopMarkerSelect) {
		this.apiKey = apiKey;
		this.customBasemap = resolveCustomBasemap(customBasemap);
		// In overlay mode the custom layer sits above the Esri basemap as the
		// bottom operational layer, so the Esri basemap can still follow the theme.
		this.customOverlayLayer = null;
		this.handleStopMarkerSelect = handleStopMarkerSelect;
		this.map = null;
		this.view = null;
		this.overlayContainer = null;
		// bookkeeping, not read reactively
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.markersMap = new Map();
		// bookkeeping, not read reactively
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.stopsMap = new Map();
		this.stopMarkers = [];
		this.vehicleMarkers = [];
		this.pinMarkers = [];
		this.polylines = [];
		this.polygons = [];
		this.userLocationMarker = null;
		this.popupContentComponent = null;
		this.contextMenuComponent = null;
		this.activePopupComponent = null;
		this.globalInfoWindow = null;
		this.zoomControlComponent = null;
		this.zoomControlContainer = null;
		/**
		 * Where an in-progress zoomBy() animation is heading.
		 * @type {{ zoom: number } | null}
		 */
		this._zoomTarget = null;
		this.showStopsRoutesAtZoom = SHOW_ROUTE_LABELS_AT_ZOOM;
		this._signLayout = new SignLayout(
			() => this.markersMap.values(),
			() => this.getScaleZoom()
		);
		this.routeLabelsVisible = false;
		this._darkTheme = false;
		this._dimmed = false;
		this._positionFrame = null;
		/** The vehicle's marker or the line under the pointer. */
		this._pointed = null;
		this._destroyed = false;
		this._activeFit = null;
		// bookkeeping, not read reactively
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.handles = new Set();
		// Each basemap layer's opacity before dimming. Weak, so layers dropped by
		// a theme change need no cleanup and a layer kept across one keeps its entry.
		this._basemapLayerOpacities = new WeakMap();
	}

	async initMap(element, options) {
		if (!browser) return;
		this._destroyed = false;
		// Build the map in the current theme so the first `setTheme` call, which
		// arrives right after initialization, has nothing to reload.
		this._darkTheme = document.documentElement.classList.contains('dark');

		await import('@arcgis/core/assets/esri/themes/light/main.css');
		await import('./../../assets/styles/arcgis-map.css');
		const modules = await Promise.all([
			import('@arcgis/core/Map.js'),
			import('@arcgis/core/Color.js'),
			import('@arcgis/core/views/MapView.js'),
			import('@arcgis/core/Basemap.js'),
			import('@arcgis/core/layers/VectorTileLayer.js'),
			import('@arcgis/core/layers/GraphicsLayer.js'),
			import('@arcgis/core/layers/support/TileInfo.js'),
			import('@arcgis/core/Graphic.js'),
			import('@arcgis/core/geometry/Point.js'),
			import('@arcgis/core/geometry/Polyline.js'),
			import('@arcgis/core/geometry/Polygon.js'),
			import('@arcgis/core/geometry/Extent.js'),
			import('@arcgis/core/symbols/SimpleFillSymbol.js'),
			import('@arcgis/core/symbols/SimpleLineSymbol.js'),
			import('@arcgis/core/symbols/SimpleMarkerSymbol.js'),
			import('@arcgis/core/symbols/PictureMarkerSymbol.js'),
			import('@arcgis/core/symbols/CIMSymbol.js'),
			import('@arcgis/core/config.js'),
			import('@arcgis/core/core/reactiveUtils.js'),
			import('@arcgis/core/geometry/support/webMercatorUtils.js'),
			import('@arcgis/core/geometry/projection.js')
		]);
		[
			{ default: this.Map },
			{ default: this.Color },
			{ default: this.MapView },
			{ default: this.Basemap },
			{ default: this.VectorTileLayer },
			{ default: this.GraphicsLayer },
			{ default: this.TileInfo },
			{ default: this.Graphic },
			{ default: this.Point },
			{ default: this.Polyline },
			{ default: this.Polygon },
			{ default: this.Extent },
			{ default: this.SimpleFillSymbol },
			{ default: this.SimpleLineSymbol },
			{ default: this.SimpleMarkerSymbol },
			{ default: this.PictureMarkerSymbol },
			{ default: this.CIMSymbol },
			{ default: this.arcgisConfig },
			this.reactiveUtils,
			this.webMercatorUtils,
			this.projection
		] = modules;

		if (this._destroyed) return;
		if (this.apiKey) this.arcgisConfig.apiKey = this.apiKey;
		await this.projection.load();
		if (this._destroyed) return;

		try {
			this.customOverlayLayer = this.customBasemap?.overlay ? this._createCustomLayer() : null;
			this.networkLayer = new this.GraphicsLayer({ title: 'Wayfinder all routes' });
			this.networkVehicleLayer = new this.GraphicsLayer({ title: 'Wayfinder all vehicles' });
			this.zoneLayer = new this.GraphicsLayer({ title: 'Wayfinder on-demand zones' });
			this.routeStopLayer = new this.GraphicsLayer({ title: 'Wayfinder route stops' });
			this.vehicleLayer = new this.GraphicsLayer({ title: 'Wayfinder vehicles' });
			this.userLocationLayer = new this.GraphicsLayer({ title: 'Wayfinder user location' });
			this.routeCasingLayer = new this.GraphicsLayer({ title: 'Wayfinder route casings' });
			this.routeLineLayer = new this.GraphicsLayer({ title: 'Wayfinder routes' });
			this.routePromotedLayer = new this.GraphicsLayer({ title: 'Wayfinder promoted routes' });
			this.map = new this.Map({
				basemap: this._createBasemap(),
				layers: [
					...(this.customOverlayLayer ? [this.customOverlayLayer] : []),
					this.networkLayer,
					this.networkVehicleLayer,
					this.zoneLayer,
					this.routeCasingLayer,
					this.routeLineLayer,
					this.routePromotedLayer,
					this.routeStopLayer,
					this.vehicleLayer,
					this.userLocationLayer
				]
			});
			this.view = new this.MapView({
				container: element,
				map: this.map,
				background: this._viewBackground(),
				center: [options.lng, options.lat],
				zoom: INITIAL_ZOOM,
				ui: { components: ['attribution'] },
				// The default popup docks itself on narrow map views. Wayfinder's map can
				// be narrow while the browser is not (for example beside the trip pane),
				// which made a small context menu turn into a full-width sheet.
				popup: {
					dockEnabled: false,
					dockOptions: { breakpoint: false, buttonEnabled: false },
					actions: [],
					// Auto-close fires on any view movement, and a right-click counts as
					// the start of a rotate gesture, so it closed a context menu that was
					// being moved by a second right-click.
					autoCloseEnabled: false,
					defaultPopupTemplateEnabled: false,
					highlightEnabled: false,
					visibleElements: {
						closeButton: true,
						collapseButton: false,
						heading: false,
						actionBar: false,
						featureNavigation: false,
						featureMenuHeading: false,
						featureListLayerTitle: false
					}
				},
				constraints: { rotationEnabled: false }
			});
			await this.view.when();
			if (this._destroyed) return;
			this._keepZoomLevels(options);
			this._ensureOverlayContainer();
			this._registerSharedHandles();
			this.addZoomControl();
		} catch (error) {
			if (this._destroyed) return;
			this.destroy();
			throw error;
		}
	}

	/**
	 * Holds on to the basemap's zoom levels, since the view has none while no basemap
	 * can be reached, not even after a theme change in the middle of an outage. A view
	 * that starts out that way shows the whole world, so it is given what Esri's
	 * basemaps would have brought, and they can still appear on it later.
	 */
	_keepZoomLevels({ lat, lng }) {
		const { view } = this;
		const lods = view.constraints.effectiveLODs;
		if (lods) {
			view.constraints.lods = lods;
			return;
		}
		view.spatialReference = { wkid: 3857 };
		view.constraints.lods = this.TileInfo.create({ size: ESRI_TILE_SIZE }).lods;
		view.center = [lng, lat];
		view.zoom = INITIAL_ZOOM;
	}

	/** Resolves once the map can be seen. */
	whenDrawn() {
		return drawnOrWaited(this.reactiveUtils.whenOnce(() => this.view?.updating === false));
	}

	_registerSharedHandles() {
		this._trackHandle(
			this.reactiveUtils.watch(
				() => [this.view?.extent, this.view?.zoom, this.view?.stationary],
				() => {
					this.updateMarkersRouteLabelVisibility();
					this._signLayout.zoomChanged();
					this._requestPositionUpdate();
				}
			)
		);
		this._trackHandle(
			this.reactiveUtils.watch(
				() => this.view?.popup?.visible,
				// Only a visible popup that closes should tear down its content. The
				// SDK creates the popup on first open and reports `visible: false`
				// before it opens; treating that as a close unmounted the content that
				// was about to be shown.
				(visible, wasVisible) => {
					if (wasVisible && !visible) this._cleanupPopupComponent();
				}
			)
		);
		this.mapClickHandle = this._trackHandle(
			this.view.on('click', async (event) => {
				// The right button's click is for the context menu.
				if (event.button === 2) return;
				const isClosingMenu = Boolean(this.contextMenuComponent);
				try {
					const response = await this.view?.hitTest(event);
					const results = this._withoutCones(response?.results ?? [], event);
					this._handleHitTestResults(results, { isClosingMenu });
				} catch (error) {
					if (this.view && !this._destroyed) console.warn('ArcGIS hitTest failed', error);
				}
			})
		);
		this._trackHandle(this.view.on('pointer-move', (event) => this._handlePointerMove(event)));
		this._trackHandle(this.view.on('pointer-leave', () => this._handlePointerLeave()));
	}

	_trackHandle(handle) {
		if (handle?.remove) this.handles.add(handle);
		return handle;
	}

	_removeHandles() {
		for (const handle of this.handles) {
			try {
				handle.remove();
			} catch {
				// SDK handles can already be removed while a failed view is torn down.
			}
		}
		this.handles.clear();
	}

	_ensureOverlayContainer() {
		if (this.overlayContainer || !this.view?.container) return this.overlayContainer;
		this.overlayContainer = document.createElement('div');
		this.overlayContainer.className = 'arcgis-overlay-container';
		this.view.container.appendChild(this.overlayContainer);
		return this.overlayContainer;
	}

	// Attached to the view's container rather than through view.ui, which moves
	// with the temporary view padding that fitToPolylines() sets.
	addZoomControl() {
		this.zoomControlContainer = document.createElement('div');
		this.zoomControlContainer.className = 'absolute end-2.5 bottom-6 z-10';
		this.zoomControlComponent = mount(ZoomControl, {
			target: this.zoomControlContainer,
			props: { mapProvider: this }
		});
		this.view.container.appendChild(this.zoomControlContainer);
	}

	removeZoomControl() {
		if (!this.zoomControlComponent) return;
		unmount(this.zoomControlComponent);
		this.zoomControlComponent = null;
		this.zoomControlContainer.remove();
		this.zoomControlContainer = null;
	}

	_requestPositionUpdate() {
		if (this._positionFrame != null) return;
		if (typeof requestAnimationFrame !== 'function') {
			this._updateAllMarkerPositions();
			return;
		}
		this._positionFrame = requestAnimationFrame(() => {
			this._positionFrame = null;
			this._updateAllMarkerPositions();
		});
	}

	_updateAllMarkerPositions() {
		for (const marker of this.markersMap.values()) this._updateMarkerPosition(marker);
		for (const marker of this.pinMarkers) this._updateMarkerPosition(marker);
	}

	_updateMarkerPosition(marker) {
		if (!marker?.element || !this.view) return;
		const screenPoint = this.view.toScreen(marker.point);
		if (!screenPoint || !Number.isFinite(screenPoint.x) || !Number.isFinite(screenPoint.y)) {
			marker.element.style.display = 'none';
			return;
		}
		marker.element.style.display = '';
		marker.element.style.transform = `translate3d(${screenPoint.x}px, ${screenPoint.y}px, 0) translate(-50%, -50%)`;
	}

	eventListeners(_mapInstance, debouncedLoadMarkers) {
		if (!this.view || this.viewportLoadHandle) return;
		this.viewportLoadHandle = this._trackHandle(
			this.reactiveUtils.watch(
				() => this.view?.stationary,
				(stationary, previous) => {
					if (stationary && previous === false) debouncedLoadMarkers();
				}
			)
		);
	}

	addMarker(options) {
		if (!browser || !this.view || this.markersMap.has(options.stop.id)) {
			return this.markersMap.get(options.stop.id) ?? null;
		}
		const element = document.createElement('div');
		element.className = 'arcgis-stop-marker-overlay';
		// Signs further down the map, which is always north up, stand in front.
		element.style.zIndex = String(Math.round((90 - options.position.lat) * 1e5));
		const props = $state({
			stop: options.stop,
			icon: options.icon ?? stopIcon(options.stop),
			onClick: options.onClick,
			isHighlighted: options.isHighlighted ?? false,
			isInteractive: options.isInteractive,
			showRoutesLabel: this.getZoom() >= this.showStopsRoutesAtZoom,
			emphasis: options.emphasis ?? 'full',
			dotColor: options.dotColor ?? null,
			placement: this._signLayout.initialPlacement
		});
		const component = mount(StopMarker, { target: element, props });
		this._ensureOverlayContainer().appendChild(element);
		const marker = {
			id: options.stop.id,
			point: new this.Point({ longitude: options.position.lng, latitude: options.position.lat }),
			element,
			component,
			props
		};
		this.markersMap.set(marker.id, marker);
		this._signLayout.request();
		this._updateMarkerPosition(marker);
		return marker;
	}

	removeMarker(marker) {
		if (!marker) return;
		if (marker.component) unmount(marker.component);
		marker.element?.remove();
		if (this.markersMap.get(marker.id) === marker) this.markersMap.delete(marker.id);
	}

	hasMarker(stopId) {
		return this.markersMap.has(stopId);
	}

	getMarker(stopId) {
		return this.markersMap.get(stopId);
	}

	clearAllStopMarkers() {
		for (const marker of [...this.markersMap.values()]) this.removeMarker(marker);
		this.markersMap.clear();
	}

	updateMarkersRouteLabelVisibility() {
		const visible = this.getZoom() >= this.showStopsRoutesAtZoom;
		if (visible === this.routeLabelsVisible) return;
		this.routeLabelsVisible = visible;
		for (const marker of this.markersMap.values()) marker.props.showRoutesLabel = visible;
	}

	highlightMarker(stopId) {
		const marker = this.markersMap.get(stopId);
		if (marker) marker.props.isHighlighted = true;
	}

	unHighlightMarker(stopId) {
		const marker = this.markersMap.get(stopId);
		if (marker) marker.props.isHighlighted = false;
	}

	/**
	 * @param {Map<string, { emphasis: string, dotColor: string | null }>} byStopId
	 * @param {'full' | 'hidden'} [defaultEmphasis]
	 * @param {string | null} [selectedStopId]
	 */
	setStopEmphasis(byStopId, defaultEmphasis = 'full', selectedStopId = null) {
		for (const [stopId, marker] of this.markersMap) {
			const tier = byStopId.get(stopId);
			marker.props.emphasis =
				stopId === selectedStopId ? 'full' : (tier?.emphasis ?? defaultEmphasis);
			marker.props.dotColor = stopId === selectedStopId ? null : (tier?.dotColor ?? null);
		}
	}

	resetStopEmphasis() {
		for (const marker of this.markersMap.values()) {
			marker.props.emphasis = 'full';
			marker.props.dotColor = null;
		}
	}

	addStopRouteMarker(stop, stopTime = null, color = '#000000') {
		if (!this.routeStopLayer) return null;
		const graphic = new this.Graphic({
			geometry: new this.Point({ longitude: stop.lon, latitude: stop.lat }),
			symbol: new this.SimpleMarkerSymbol({
				style: 'circle',
				color: [255, 255, 255, 1],
				size: 10,
				outline: { color, width: 1.5 }
			}),
			attributes: { kind: 'route-stop', stopId: stop.id, stopTime }
		});
		this.routeStopLayer.add(graphic);
		this.stopMarkers.push(graphic);
		this.stopsMap.set(stop.id, stop);
		return graphic;
	}

	removeStopMarkers() {
		this.routeStopLayer?.removeMany(this.stopMarkers);
		this.stopMarkers = [];
	}

	/** Leaves out vehicles whose cone was hit and not their disc: see vehicleHitRadius. */
	_withoutCones(results, { x, y }) {
		return results.filter(({ graphic }) => {
			const marker = this.vehicleMarkers.find((item) => item.graphic === graphic);
			const middle = marker && this.view?.toScreen(graphic.geometry);
			if (!middle) return true;
			const radius = vehicleHitRadius(marker.vehicleIconOptions.emphasis);
			return Math.hypot(middle.x - x, middle.y - y) <= radius;
		});
	}

	_handleHitTestResults(results, { isClosingMenu = false } = {}) {
		const hit = results.find(({ graphic }) =>
			[this.routeStopLayer, this.vehicleLayer].includes(graphic?.layer)
		);
		const attributes = hit?.graphic?.attributes;
		if (!attributes) {
			// A click that closes the context menu does nothing else.
			if (isClosingMenu) this.closeContextMenu();
			else this._handleShapeHit(results);
			return;
		}
		if (attributes.kind === 'route-stop') {
			const stop = this.stopsMap.get(attributes.stopId);
			if (stop) this.openStopMarker(stop, attributes.stopTime ?? null);
		} else if (attributes.kind === 'vehicle') {
			const marker = this.vehicleMarkers.find((item) => item.graphic === hit.graphic);
			if (marker?.handlers?.onSelect) marker.handlers.onSelect();
			else if (marker) this.openVehiclePopup(marker);
		}
	}

	/** The topmost zone or route of the network that was hit, a faded route only if nothing else was. */
	_handleShapeHit(results) {
		const shapes = results.map(({ graphic }) => graphic).filter((graphic) => graphic?._onClick);
		(shapes.find((graphic) => !graphic._isFaded) ?? shapes[0])?._onClick();
	}

	_cleanupPopupComponent() {
		if (this.activePopupComponent) unmount(this.activePopupComponent);
		if (this.contextMenuComponent === this.activePopupComponent) {
			this.contextMenuComponent = null;
		}
		this.activePopupComponent = null;
		this.popupContentComponent = null;
		this.globalInfoWindow = null;
		const cardMarker = this._cardMarker;
		this._cardMarker = null;
		cardMarker?.onPopupClose?.();
	}

	_setPopupChrome({ closeButton }) {
		const popup = this.view?.popup;
		if (!popup) return;

		popup.dockEnabled = false;
		popup.actions?.removeAll?.();
		Object.assign(popup.visibleElements ?? (popup.visibleElements = {}), {
			closeButton,
			collapseButton: false,
			heading: false,
			actionBar: false,
			featureNavigation: false,
			featureMenuHeading: false,
			featureListLayerTitle: false
		});
	}

	openStopMarker(stop, stopTime = null) {
		if (!this.view) return;
		this.cleanupInfoWindow();
		this._setPopupChrome({ closeButton: true });
		const container = document.createElement('div');
		this.popupContentComponent = mount(PopupContent, {
			target: container,
			props: {
				stop,
				arrivalTime: stopTime?.arrivalTime ?? null,
				handleStopMarkerSelect: () => this.handleStopMarkerSelect(stop)
			}
		});
		this.activePopupComponent = this.popupContentComponent;
		this.globalInfoWindow = this.view.popup;
		this.view.openPopup({
			location: { longitude: stop.lon, latitude: stop.lat },
			content: container
		});
	}

	updatePopupContent(stop, arrivalTime = null) {
		if (!this.popupContentComponent || !this.view?.popup?.visible) return;
		this._cleanupPopupComponent();
		const container = document.createElement('div');
		this.popupContentComponent = mount(PopupContent, {
			target: container,
			props: {
				stop,
				arrivalTime,
				handleStopMarkerSelect: () => this.handleStopMarkerSelect(stop)
			}
		});
		this.activePopupComponent = this.popupContentComponent;
		this.globalInfoWindow = this.view.popup;
		this.view.popup.content = container;
	}

	cleanupInfoWindow() {
		this._cleanupPopupComponent();
		if (this.view?.popup?.visible) this.view.popup.close();
	}

	addPinMarker(position, text) {
		if (!this.view) return null;
		const element = document.createElement('div');
		element.className = 'arcgis-pin-marker-overlay';
		const component = mount(TripPlanPinMarker, { target: element, props: { text } });
		this._ensureOverlayContainer().appendChild(element);
		const marker = {
			point: new this.Point({ longitude: position.lng, latitude: position.lat }),
			element,
			component
		};
		this.pinMarkers.push(marker);
		this._updateMarkerPosition(marker);
		return marker;
	}

	removePinMarker(marker) {
		if (!marker) return;
		if (marker.component) unmount(marker.component);
		marker.element?.remove();
		this.pinMarkers = this.pinMarkers.filter((item) => item !== marker);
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
		if (!this.vehicleLayer) return null;
		const iconOptions = vehicleIconOptions(vehicle, routeType, emphasis, routeColor);
		const graphic = new this.Graphic({
			geometry: new this.Point({ longitude: vehicle.position.lon, latitude: vehicle.position.lat }),
			symbol: this._vehicleSymbol(iconOptions),
			attributes: { kind: 'vehicle', vehicleId: vehicle.vehicleId }
		});
		const vehicleData = $state(
			buildVehiclePopupData(vehicle, activeTrip, this.stopsMap, routeColor)
		);
		const marker = { graphic, vehicleData, vehicleIconOptions: iconOptions, handlers };
		marker.tooltip = this._vehicleTooltip(vehicle, routeType, marker.vehicleData);
		this.vehicleLayer.add(graphic);
		this.vehicleMarkers.push(marker);
		return marker;
	}

	_vehicleTooltip(vehicle, routeType, { routeShortName }) {
		return vehicleTooltip(vehicleIdentity(vehicle, null, routeType, routeShortName), get(t));
	}

	/** Opens a vehicle's card. `onClose` runs however the card closes. */
	openVehiclePopup(marker, { onClose } = {}) {
		if (!marker || !this.view) return;
		if (this._cardMarker === marker) {
			marker.onPopupClose = onClose;
			return;
		}
		this.cleanupInfoWindow();
		marker.onPopupClose = onClose;
		this._cardMarker = marker;
		this._setPopupChrome({ closeButton: false });
		marker.vehicleData.onClose = () => this.closeVehiclePopup(marker);
		const container = document.createElement('div');
		this.activePopupComponent = mount(VehicleCard, {
			target: container,
			props: marker.vehicleData
		});
		this.view.openPopup({ location: marker.graphic.geometry, content: container });
	}

	closeVehiclePopup(marker) {
		if (marker && this._cardMarker === marker) this.cleanupInfoWindow();
	}

	/**
	 * The map only says where the pointer is, so what's under it has to be looked up.
	 * Tests one place at a time, and always ends on the last one moved to.
	 */
	async _handlePointerMove(event) {
		this._pointerEvent = event;
		if (this._isHitTesting) return;
		this._isHitTesting = true;
		try {
			while (this._pointerEvent && this._hasPointTargets()) {
				const tested = this._pointerEvent;
				const response = await this.view?.hitTest(tested, {
					include: [
						this.vehicleLayer,
						this.routePromotedLayer,
						this.routeLineLayer,
						...(this._networkLines.size ? [this.networkLayer] : [])
					]
				});
				// The pointer left the map meanwhile.
				if (!this._pointerEvent) return;
				if (this._pointerEvent === tested) this._pointerEvent = null;
				const targets = this._withoutCones(response?.results ?? [], tested).map(
					({ graphic }) =>
						this.vehicleMarkers.find((marker) => marker.graphic === graphic) ??
						this.polylines.find((line) => line === graphic && line.handlers) ??
						[...this._networkLines.values()].find((line) => line === graphic && line._onClick)
				);
				this._setPointed(targets.find(Boolean) ?? null);
			}
		} catch (error) {
			if (this.view && !this._destroyed) console.warn('ArcGIS hitTest failed', error);
		} finally {
			this._isHitTesting = false;
		}
	}

	_hasPointTargets() {
		return (
			this.vehicleMarkers.length > 0 ||
			this._networkLines.size > 0 ||
			this.polylines.some(({ handlers }) => handlers)
		);
	}

	_handlePointerLeave() {
		this._pointerEvent = null;
		this._setPointed(null);
	}

	/** @param {Object | null} target - A vehicle's marker, or a line created with `onPoint` */
	_setPointed(target) {
		if (target === this._pointed) return;
		this._pointed?.handlers?.onPoint?.(false);
		this._pointed = target;
		target?.handlers?.onPoint?.(true);
		if (!this.view?.container) return;
		this.view.container.title = target?.tooltip ?? '';
		// Only a vehicle or a route of the network can be picked.
		const isPickable = this.vehicleMarkers.includes(target) || target?._onClick;
		this.view.container.style.cursor = isPickable ? 'pointer' : '';
	}

	updateVehicleMarker(
		marker,
		vehicleStatus,
		activeTrip,
		routeType,
		emphasis = 'normal',
		routeColor = undefined
	) {
		if (!marker?.graphic || !this.view) return;
		const current = marker.graphic.geometry;
		animateMarkerTo(
			marker,
			{ lat: current.latitude, lng: current.longitude },
			{ lat: vehicleStatus.position.lat, lng: vehicleStatus.position.lon },
			(lat, lng) => {
				marker.graphic.geometry = new this.Point({ longitude: lng, latitude: lat });
			},
			{ routePaths: this._getRoutePaths() }
		);
		marker.vehicleIconOptions = vehicleIconOptions(vehicleStatus, routeType, emphasis, routeColor);
		this._drawVehicleIcon(marker);
		Object.assign(
			marker.vehicleData,
			buildVehiclePopupData(vehicleStatus, activeTrip, this.stopsMap, routeColor)
		);
		marker.tooltip = this._vehicleTooltip(vehicleStatus, routeType, marker.vehicleData);
	}

	/** Skips an icon that already looks right, so its pulse doesn't start over. */
	_drawVehicleIcon(marker) {
		const symbol = this._vehicleSymbol(marker.vehicleIconOptions);
		if (symbol.url === marker.graphic.symbol?.url) return;
		marker.graphic.symbol = symbol;
	}

	_vehicleSymbol(iconOptions) {
		const size = vehicleIconSize(iconOptions.emphasis);
		return new this.PictureMarkerSymbol({
			url: vehicleIconUrl(iconOptions, this._darkTheme),
			width: `${size}px`,
			height: `${size}px`
		});
	}

	_refreshVehicleMarkerIcons() {
		for (const marker of this.vehicleMarkers) {
			this._drawVehicleIcon(marker);
		}
	}

	removeVehicleMarker(marker) {
		if (!marker) return;
		cancelMarkerAnimation(marker);
		this.closeVehiclePopup(marker);
		if (this._pointed === marker) this._setPointed(null);
		this.vehicleLayer?.remove(marker.graphic);
		this.vehicleMarkers = this.vehicleMarkers.filter((item) => item !== marker);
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
		for (const marker of [...this.vehicleMarkers]) this.removeVehicleMarker(marker);
	}

	_getRoutePaths() {
		return this.polylines
			.map(
				(polyline) =>
					polyline._routePath ??
					(polyline.geometry?.paths?.[0] ?? []).map(([lng, lat]) => ({ lat, lng }))
			)
			.filter((path) => path.length >= 2);
	}

	addUserLocationMarker(latLng) {
		if (!this.userLocationLayer) return null;
		if (this.userLocationMarker) {
			this.userLocationMarker.geometry = new this.Point({
				longitude: latLng.lng,
				latitude: latLng.lat
			});
			return this.userLocationMarker;
		}
		this.userLocationMarker = new this.Graphic({
			geometry: new this.Point({ longitude: latLng.lng, latitude: latLng.lat }),
			symbol: new this.SimpleMarkerSymbol({
				style: 'circle',
				color: '#007BFF',
				size: 16,
				outline: { color: '#FFFFFF', width: 2 }
			})
		});
		this.userLocationLayer.add(this.userLocationMarker);
		return this.userLocationMarker;
	}

	removeUserLocationMarker() {
		if (this.userLocationMarker) this.userLocationLayer?.remove(this.userLocationMarker);
		this.userLocationMarker = null;
	}

	setCenter(latLng) {
		if (this.view) this.view.center = [latLng.lng, latLng.lat];
	}

	getCenter() {
		if (!this.view?.center) return null;
		return { lat: this.view.center.latitude, lng: this.view.center.longitude };
	}

	getZoom() {
		return this.view?.zoom ?? 0;
	}

	/**
	 * The zoom at which the world is 256 * 2^zoom pixels wide. Other maps number their
	 * levels otherwise, so anything measured in pixels needs this one.
	 */
	getScaleZoom() {
		// Esri's own basemaps are a level ahead, and a custom one in another projection
		// can number its levels any way at all, so this goes by resolution instead.
		const { resolution, spatialReference, center } = this.view ?? {};
		let mercatorMetersPerUnit = 1;
		if (spatialReference && !spatialReference.isWebMercator) {
			// As in flyTo: Web Mercator's meters cover less ground away from the equator.
			const latitude = center && this.projection.project(center, { wkid: 4326 })?.latitude;
			mercatorMetersPerUnit = spatialReference.metersPerUnit / Math.cos((latitude * Math.PI) / 180);
		}
		const metersPerPixel = resolution * mercatorMetersPerUnit;
		if (!spatialReference || !(metersPerPixel > 0)) return this.getZoom();
		return Math.log2(METERS_PER_PIXEL_AT_ZOOM_0 / metersPerPixel);
	}

	// ArcGIS reports -1 for a limit when the basemap defines no zoom levels.
	getMaxZoom() {
		const maxZoom = this.view?.constraints?.effectiveMaxZoom ?? -1;
		return maxZoom >= 0 ? maxZoom : Infinity;
	}

	getMinZoom() {
		return Math.max(this.view?.constraints?.effectiveMinZoom ?? 0, 0);
	}

	onZoomChange(callback) {
		const handle = this.reactiveUtils.watch(
			() => [this.getZoom(), this.getMinZoom(), this.getMaxZoom()],
			callback
		);
		return () => handle.remove();
	}

	zoomBy(delta) {
		if (!this.view) return;
		// Mid-animation the view reports a fractional zoom, so quick repeat clicks
		// build on the level being animated to.
		const zoom = Math.min(
			Math.max((this._zoomTarget?.zoom ?? this.getZoom()) + delta, this.getMinZoom()),
			this.getMaxZoom()
		);
		// Compared by identity: an interrupted zoom settles while its replacement is
		// still running, and at a zoom limit both head for the same level.
		const target = { zoom };
		this._zoomTarget = target;
		this.view
			.goTo(target)
			.catch(() => {})
			.finally(() => {
				if (this._zoomTarget === target) this._zoomTarget = null;
			});
	}

	setTheme(theme) {
		const dark = theme === 'dark';
		if (dark === this._darkTheme) return;
		this._darkTheme = dark;
		if (!this.map) return;
		if (this.view) this.view.background = this._viewBackground();
		this._refreshVehicleMarkerIcons();

		const custom = this.customBasemap;
		if (custom && !custom.dark) {
			// With no dark variant, a replacement basemap is the same in both
			// themes; an overlay stays put while the Esri basemap beneath it changes.
			if (!custom.overlay) return;
		} else if (custom?.overlay) {
			const previous = this.customOverlayLayer;
			this.customOverlayLayer = this._createCustomLayer();
			this.map.add(this.customOverlayLayer, 0);
			this.map.remove(previous);
			// Removing a layer does not free it; destroy it so theme toggles do not
			// pile up vector tile layers.
			previous?.destroy?.();
		}
		const previousBasemap = this.map.basemap;
		this.map.basemap = this._createBasemap();
		// Only a basemap this provider built is its to destroy.
		if (custom && !custom.overlay) previousBasemap?.destroy?.();
		this._applyBasemapDimmingWhenReady(this.map.basemap);
	}

	/** The custom vector tile layer for the current theme. */
	_createCustomLayer() {
		const { light, dark } = this.customBasemap;
		return new this.VectorTileLayer({
			...((this._darkTheme && dark) || light),
			title: 'Custom basemap'
		});
	}

	/** The basemap for the current theme: an Esri basemap ID, or the custom layer in replace mode. */
	_createBasemap() {
		if (this.customBasemap && !this.customBasemap.overlay) {
			return new this.Basemap({ baseLayers: [this._createCustomLayer()] });
		}
		return this._darkTheme ? DARK_BASEMAP : DEFAULT_BASEMAP;
	}

	/**
	 * What a dimmed basemap fades into. The view's default is white, which would
	 * lighten a dark map and wash out the route lines drawn over it.
	 */
	_viewBackground() {
		return { color: this._darkTheme ? '#000000' : '#ffffff' };
	}

	setBasemapDimmed(dimmed) {
		this._dimmed = dimmed;
		this._applyBasemapDimmingWhenReady(this.map?.basemap);
	}

	setPadding(padding = 50) {
		if (this.view) this.view.padding = toArcGISPadding(padding);
	}

	resetPadding() {
		if (this.view) this.view.padding = { top: 0, right: 0, bottom: 0, left: 0 };
	}

	_applyBasemapDimmingWhenReady(basemap) {
		if (!basemap) return;
		const apply = () => {
			if (this.map?.basemap !== basemap) return;
			this._applyBasemapDimming(basemap.baseLayers);
		};
		if (this.customOverlayLayer) this._applyBasemapDimming([this.customOverlayLayer]);
		const loading = basemap.loadAll?.();
		if (loading?.then) {
			loading.then(apply).catch(() => {
				// A failed basemap is surfaced by the ArcGIS view; avoid an unhandled
				// rejection from this best-effort visual treatment.
			});
		} else {
			apply();
		}
	}

	_applyBasemapDimming(layers) {
		if (!layers) return;
		layers.forEach((layer) => {
			if (!this._basemapLayerOpacities.has(layer))
				this._basemapLayerOpacities.set(layer, layer.opacity ?? 1);
			layer.opacity = this._dimmed
				? Math.min(this._basemapLayerOpacities.get(layer), 0.6)
				: this._basemapLayerOpacities.get(layer);
		});
	}

	/** Convert SDK-supported colors; CIM uses byte alpha, simple symbols use 0–1. */
	_colorWithOpacity(color, opacity = 1, cim = false) {
		const rgba = new this.Color(color).toRgba();
		rgba[3] = (Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1) * (cim ? 255 : 1);
		return rgba;
	}

	_createRouteSymbol(color, weight, opacity, withArrow, dashArray) {
		const symbolColor = this._colorWithOpacity(color, opacity);
		const dashTemplate = String(dashArray ?? '')
			.split(/[ ,]+/)
			.map(Number)
			.filter((value) => Number.isFinite(value) && value > 0);
		if (!withArrow && !dashTemplate.length)
			return new this.SimpleLineSymbol({ color: symbolColor, width: weight, style: 'solid' });
		const arrowColor = this._colorWithOpacity(polylineArrowColor(color), opacity, true);
		return new this.CIMSymbol({
			data: {
				type: 'CIMSymbolReference',
				symbol: {
					type: 'CIMLineSymbol',
					// CIM draws layers from last to first; keep arrows above the route stroke.
					symbolLayers: [
						{
							type: 'CIMVectorMarker',
							enable: withArrow,
							size: 12,
							frame: { xmin: -6, ymin: -6, xmax: 6, ymax: 6 },
							markerPlacement: {
								type: 'CIMMarkerPlacementAlongLineSameSize',
								placementTemplate: [50],
								angleToLine: true,
								endings: 'WithMarkers'
							},
							markerGraphics: [
								{
									type: 'CIMMarkerGraphic',
									geometry: {
										rings: [
											[
												[6, 0],
												[-6, -6],
												[-6, 6],
												[6, 0]
											]
										]
									},
									symbol: {
										type: 'CIMPolygonSymbol',
										symbolLayers: [{ type: 'CIMSolidFill', enable: true, color: arrowColor }]
									}
								}
							]
						},
						{
							type: 'CIMSolidStroke',
							enable: true,
							width: weight,
							color: this._colorWithOpacity(color, opacity, true),
							...(dashTemplate.length
								? { effects: [{ type: 'CIMGeometricEffectDashes', dashTemplate }] }
								: {})
						}
					]
				}
			}
		});
	}

	/** A route's line when it is drawn in a lane, with room for its chevrons or without. */
	_createLaneSymbol(color, weight, opacity) {
		const cimColor = (value) => this._colorWithOpacity(value, opacity, true);
		const ys = CHEVRON.map(([, y]) => y);
		const [ymin, ymax] = [Math.min(...ys), Math.max(...ys)];
		return new this.CIMSymbol({
			data: {
				type: 'CIMSymbolReference',
				symbol: {
					type: 'CIMLineSymbol',
					// First on top, as in _createRouteSymbol.
					symbolLayers: [
						{
							type: 'CIMVectorMarker',
							enable: hasChevrons(weight),
							size: (ymax - ymin) * POINTS_PER_PIXEL,
							frame: { xmin: ymin, ymin, xmax: ymax, ymax },
							markerPlacement: {
								type: 'CIMMarkerPlacementAlongLineSameSize',
								placementTemplate: [CHEVRON_SPACING * POINTS_PER_PIXEL],
								angleToLine: true,
								endings: 'WithHalfGap'
							},
							markerGraphics: [
								{
									type: 'CIMMarkerGraphic',
									geometry: { paths: [CHEVRON.map((point) => [...point])] },
									symbol: {
										type: 'CIMLineSymbol',
										symbolLayers: [
											{
												type: 'CIMSolidStroke',
												enable: true,
												capStyle: 'Round',
												joinStyle: 'Round',
												width: CHEVRON_STROKE * POINTS_PER_PIXEL,
												color: cimColor(chevronColor(color))
											}
										]
									}
								}
							]
						},
						{
							type: 'CIMSolidStroke',
							enable: true,
							capStyle: 'Round',
							joinStyle: 'Round',
							width: weight * POINTS_PER_PIXEL,
							color: cimColor(color)
						}
					]
				}
			}
		});
	}

	_createLaneCasingSymbol(color, weight, opacity) {
		return new this.SimpleLineSymbol({
			color: this._colorWithOpacity(laneCasingColor(color), opacity),
			width: (weight + LANE_CASING_EXTRA) * POINTS_PER_PIXEL,
			style: 'solid',
			cap: 'round',
			join: 'round'
		});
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
		if (!polyline || !this.Polyline) return;
		const previous = polyline._lane;
		polyline._lane = { ...previous, weight, opacity };
		polyline.geometry = new this.Polyline({
			paths: [path.map(({ lat, lng }) => [lng, lat])],
			spatialReference: { wkid: 4326 }
		});
		polyline._casing.geometry = polyline.geometry;
		// Most zooms only move the lanes, and new symbols cost the SDK more work.
		if (weight !== previous.weight || opacity !== previous.opacity) this._styleLane(polyline);
	}

	_styleLane(polyline) {
		const { color, weight, opacity } = polyline._lane;
		polyline.symbol = this._createLaneSymbol(color, weight, opacity);
		polyline._casing.symbol = this._createLaneCasingSymbol(color, weight, opacity);
	}

	/** Puts these lines, which share a layer, in order: the last one on top. */
	stackPolylines(polylines) {
		for (const polyline of polylines) {
			const graphics = polyline._layer?.graphics;
			graphics?.reorder(polyline, graphics.length - 1);
		}
	}

	/** `options.onPoint(isPointedAt)` hears the pointer coming onto the line and leaving it. */
	createPolyline(shape, options = {}) {
		if (!this.routeLineLayer) return null;
		if (typeof options === 'boolean') options = { withArrow: options };
		let decoded;
		try {
			decoded = PolylineUtil.decode(shape);
		} catch (error) {
			console.error('Failed to decode polyline:', error?.message);
			return null;
		}
		if (!decoded?.length) return null;
		const paths = decoded.map(([lat, lng]) => [lng, lat]);
		const geometry = new this.Polyline({ paths: [paths], spatialReference: { wkid: 4326 } });
		const weight = options.weight || 4;
		const color = options.color || COLORS.POLYLINE;
		const opacity = options.opacity ?? 1;
		const withArrow = options.withArrow ?? true;
		const graphic = new this.Graphic({
			geometry,
			symbol: options.lane
				? this._createLaneSymbol(color, weight, opacity)
				: this._createRouteSymbol(color, weight, opacity, withArrow, options.dashArray)
		});
		if (options.lane) {
			graphic._lane = { color, weight, opacity };
			graphic._routePath = decoded.map(([lat, lng]) => ({ lat, lng }));
			graphic._casing = new this.Graphic({
				geometry,
				symbol: this._createLaneCasingSymbol(color, weight, opacity)
			});
			this.routeCasingLayer.add(graphic._casing);
		} else {
			graphic._routeStyle = { weight, opacity, withArrow, dashArray: options.dashArray };
		}
		if (options.onPoint) graphic.handlers = { onPoint: options.onPoint };
		graphic._layer =
			options.pane === ROUTE_PANE.PROMOTED ? this.routePromotedLayer : this.routeLineLayer;
		graphic._layer.add(graphic);
		this.polylines.push(graphic);
		return graphic;
	}

	// Recolor in place so a theme switch preserves geometry, casing, and route styling.
	setPolylineColor(polyline, color) {
		if (!polyline || !this.Color) return;
		if (polyline._lane) {
			polyline._lane.color = color;
			this._styleLane(polyline);
			return;
		}
		const style = polyline._routeStyle || {};
		polyline.symbol = this._createRouteSymbol(
			color || COLORS.POLYLINE,
			style.weight ?? 4,
			style.opacity ?? 1,
			style.withArrow ?? true,
			style.dashArray
		);
	}

	setPolylineLayer(polyline, pane) {
		// Not a line cleared off the map: this would put it back.
		if (!this.hasPolyline(polyline)) return;
		const target = pane === ROUTE_PANE.PROMOTED ? this.routePromotedLayer : this.routeLineLayer;
		if (!target || polyline._layer === target) return;
		polyline._layer?.remove(polyline);
		target.add(polyline);
		polyline._layer = target;
	}

	removePolyline(polyline) {
		if (!polyline) return null;
		polyline._layer?.remove(polyline);
		if (polyline._casing) this.routeCasingLayer?.remove(polyline._casing);
		this.polylines = this.polylines.filter((item) => item !== polyline);
		if (this._pointed === polyline) this._setPointed(null);
		return null;
	}

	clearAllPolylines() {
		for (const polyline of [...this.polylines]) this.removePolyline(polyline);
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
		if (!this.networkLayer) return;
		const graphics = routes.map((route) => {
			const graphic = new this.Graphic({
				geometry: new this.Polyline({
					paths: route.lines.map((encoded) =>
						PolylineUtil.decode(encoded).map(([lat, lon]) => [lon, lat])
					),
					spatialReference: { wkid: 4326 }
				}),
				symbol: this._createNetworkSymbol(route)
			});
			graphic._onClick = onSelect ? () => onSelect(route.id) : null;
			graphic._isFaded = isFadedStyle(route);
			this._networkLines.set(route.id, graphic);
			return graphic;
		});
		this.networkLayer.addMany(graphics);
	}

	/** @param {import('$lib/network/types').NetworkLineStyle} style - Its weight is in pixels */
	_createNetworkSymbol({ color, weight, opacity }) {
		return this._createRouteSymbol(color, weight * POINTS_PER_PIXEL, opacity);
	}

	/**
	 * @param {Map<string, import('$lib/network/types').NetworkLineStyle>} styles - Of the routes whose style has changed
	 * @param {string | null} [frontRouteId] - The route to draw over the others
	 */
	styleNetwork(styles, frontRouteId = null) {
		for (const [routeId, graphic] of this._networkLines) {
			const style = styles.get(routeId);
			if (!style) continue;
			graphic.symbol = this._createNetworkSymbol(style);
			graphic._isFaded = isFadedStyle(style);
		}
		const front = frontRouteId && this._networkLines.get(frontRouteId);
		if (front) this.networkLayer?.graphics.reorder(front, this.networkLayer.graphics.length - 1);
	}

	/**
	 * Where the region's vehicles are now, replacing the dots drawn before.
	 *
	 * @param {import('$lib/network/types').NetworkDot[]} dots
	 */
	drawNetworkVehicles(dots) {
		if (!this.networkVehicleLayer) return;
		const symbolOf = (dot) =>
			new this.SimpleMarkerSymbol({
				style: 'circle',
				size: dot.radius * 2 * POINTS_PER_PIXEL,
				color: this._colorWithOpacity(dot.color, dot.opacity),
				outline: {
					color: this._colorWithOpacity('#ffffff', dot.opacity),
					width: 1.5 * POINTS_PER_PIXEL
				}
			});
		const { graphics } = this.networkVehicleLayer;
		const restyled = restyledDots(this._networkDots, dots);
		this._networkDots = dots;
		if (restyled) {
			for (const i of restyled) graphics.at(i).symbol = symbolOf(dots[i]);
			return;
		}
		graphics.removeAll();
		graphics.addMany(
			dots.map(
				(dot) =>
					new this.Graphic({
						geometry: new this.Point({ latitude: dot.lat, longitude: dot.lon }),
						symbol: symbolOf(dot)
					})
			)
		);
	}

	clearNetwork() {
		this.drawNetworkVehicles([]);
		if (this._pointed?._onClick) this._setPointed(null);
		this.networkLayer?.removeAll();
		this._networkLines.clear();
	}

	/**
	 * Draws an on-demand zone in its own layer beneath the routes. ArcGIS wants
	 * clockwise exterior rings and counter-clockwise holes.
	 * @param {any} geometry - GeoJSON Polygon or MultiPolygon
	 * @param {{ color?: string, fillOpacity?: number, weight?: number, opacity?: number, halo?: { weight: number, opacity: number } | null, interactive?: boolean, onClick?: () => void }} style
	 * @returns {ArcGISPolygonHandle | null}
	 */
	createPolygon(geometry, style = {}) {
		if (!this.zoneLayer) return null;
		const rings = polygonsOf(geometry).flatMap((polygonRings) =>
			polygonRings.map((ring, index) => orientRing(ring, index === 0))
		);
		if (!rings.length) return null;

		const zoneGeometry = new this.Polygon({ rings, spatialReference: { wkid: 4326 } });
		const graphic = new this.Graphic({ geometry: zoneGeometry, symbol: this._zoneSymbol(style) });
		if (style.halo) {
			graphic._halo = new this.Graphic({
				geometry: zoneGeometry,
				symbol: this._zoneHaloSymbol(style)
			});
			this.zoneLayer.add(graphic._halo);
		}
		graphic._onClick = style.interactive && style.onClick ? style.onClick : null;
		this.zoneLayer.add(graphic);
		this.polygons.push(graphic);
		return graphic;
	}

	_zoneSymbol(style) {
		return new this.SimpleFillSymbol({
			color: this._colorWithOpacity(style.color, style.fillOpacity ?? 0.2),
			outline: {
				color: this._colorWithOpacity(style.color, style.opacity ?? 1),
				width: style.weight ?? 2
			}
		});
	}

	_zoneHaloSymbol(style) {
		return new this.SimpleFillSymbol({
			color: [0, 0, 0, 0],
			outline: {
				color: this._colorWithOpacity(style.color, style.halo.opacity),
				width: style.halo.weight
			}
		});
	}

	setPolygonStyle(graphic, style) {
		if (!graphic) return;
		graphic.symbol = this._zoneSymbol(style);
		if (graphic._halo && style.halo) graphic._halo.symbol = this._zoneHaloSymbol(style);
	}

	removePolygon(graphic) {
		if (!graphic) return;
		if (graphic._halo) this.zoneLayer?.remove(graphic._halo);
		this.zoneLayer?.remove(graphic);
		this.polygons = this.polygons.filter((item) => item !== graphic);
	}

	clearAllPolygons() {
		for (const graphic of [...this.polygons]) this.removePolygon(graphic);
	}

	/**
	 * @param {{ north: number, south: number, east: number, west: number }} bounds
	 * @param {{ padding?: number | { top?: number, right?: number, bottom?: number, left?: number } }} [options]
	 */
	async fitToBounds(bounds, options = {}) {
		if (!this.view || !this.Extent) return false;
		const target = new this.Extent({
			xmin: bounds.west,
			ymin: bounds.south,
			xmax: bounds.east,
			ymax: bounds.north,
			spatialReference: { wkid: 4326 }
		});
		return this._goToWithFitPadding(target, options.padding, { animate: true });
	}

	getPolylinesCount() {
		return this.polylines.length;
	}

	panTo(lat, lng) {
		this.view?.goTo({ center: [lng, lat] }).catch(() => {});
	}

	flyTo(lat, lng, zoom = 15, options = {}) {
		if (!this.view) return;
		// `offsetX` and `offsetY` (fractions of the map's size) settle the marker that
		// far right of and above center, clear of the panel or sheet.
		const { offsetX = 0, offsetY = 0 } = options;
		let center = [lng, lat];
		if (offsetX || offsetY) {
			// Scaled from the current view: what a zoom level means depends on the basemap.
			// Resolution is in the basemap's own units. Web Mercator's meters, which the
			// offset is applied in, cover less ground than real ones away from the equator.
			const { spatialReference } = this.view;
			const mercatorMetersPerUnit =
				!spatialReference || spatialReference.isWebMercator
					? 1
					: spatialReference.metersPerUnit / Math.cos((lat * Math.PI) / 180);
			const metersPerPixel =
				this.view.resolution * mercatorMetersPerUnit * 2 ** (this.view.zoom - zoom);
			const [x, y] = this.webMercatorUtils.lngLatToXY(lng, lat);
			center = this.webMercatorUtils.xyToLngLat(
				x - this.view.width * offsetX * metersPerPixel,
				y - this.view.height * offsetY * metersPerPixel
			);
		}
		this.view.goTo({ center, zoom }, { animate: options.animate ?? true }).catch(() => {});
	}

	setZoom(zoom) {
		if (this.view) this.view.zoom = zoom;
	}

	async fitToPolylines(options = {}) {
		if (!this.view || !this.polylines.length) return false;
		const view = this.view;
		const maxZoom = options.maxZoom ?? 16;
		return this._goToWithFitPadding(
			this.polylines,
			options.padding,
			{ duration: options.duration ?? 700 },
			() => {
				if (view.zoom > maxZoom) view.zoom = maxZoom;
			}
		);
	}

	/** Frames a target with a temporary view padding, restoring the viewport padding afterwards. */
	async _goToWithFitPadding(target, padding, goToOptions, afterGoTo = () => {}) {
		const view = this.view;
		// Overlapping fits share the original padding, never another fit's temporary inset.
		const fit = {
			view,
			padding: this._activeFit?.view === view ? this._activeFit.padding : { ...view.padding }
		};
		this._activeFit = fit;
		try {
			this.setPadding(padding);
			await view.goTo(target, goToOptions);
			if (this._activeFit !== fit || this.view !== view || this._destroyed) return false;
			afterGoTo();
			return true;
		} catch {
			return false;
		} finally {
			// Fit padding is temporary; preserve the viewport used for subsequent stop loads.
			if (this._activeFit === fit) {
				if (this.view === view && !this._destroyed) this._swapPadding(fit.padding);
				this._activeFit = null;
			}
		}
	}

	/** Changes the padding without the map moving to its new center. */
	_swapPadding(padding) {
		const { view } = this;
		const middle = view.toMap?.({ x: view.width / 2, y: view.height / 2 });
		view.padding = padding;
		if (middle) view.center = middle;
	}

	revealPolylines() {}

	addListener(event, callback) {
		if (!this.view) return null;
		// local to this function
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const watchable = new Set(['zoom', 'center', 'extent', 'stationary', 'updating']);
		return this._trackHandle(
			watchable.has(event)
				? this.reactiveUtils.watch(() => this.view?.[event], callback)
				: this.view.on(event, callback)
		);
	}

	enableContextMenu() {
		if (!this.view || this.contextMenuHandle) return;
		this.contextMenuHandle = this._trackHandle(
			this.view.on('immediate-click', (event) => {
				if (event.button === 2 && event.mapPoint) this.showContextMenu(event.mapPoint);
			})
		);
	}

	showContextMenu(point) {
		if (!this.view) return;
		this.cleanupInfoWindow();
		// Context actions already close after a selection and match the existing
		// OSM behaviour, so omit the otherwise useful popup close control here.
		this._setPopupChrome({ closeButton: false });
		const container = document.createElement('div');
		const dispatchAndClose = (type) => {
			window.dispatchEvent(
				new CustomEvent('contextMenuTripPlan', {
					detail: { type, lat: point.latitude, lng: point.longitude }
				})
			);
			this.closeContextMenu();
		};
		this.contextMenuComponent = mount(ContextMenuPopup, {
			target: container,
			props: {
				onStartHere: () => dispatchAndClose('from'),
				onEndHere: () => dispatchAndClose('to')
			}
		});
		this.activePopupComponent = this.contextMenuComponent;
		this.view.openPopup({ location: point, content: container });
	}

	closeContextMenu() {
		if (!this.contextMenuComponent) return;
		this._cleanupPopupComponent();
		this.view?.popup?.close();
	}

	getBoundingBox() {
		const extent = this.view?.extent;
		if (!extent) return null;
		let geographic = extent;
		try {
			if (!extent.spatialReference?.isWGS84) {
				// Linear, so longitudes can count past 180: brought back within it, both edges
				// of a view wider than the world would describe some other, narrower one.
				geographic = extent.spatialReference?.isWebMercator
					? this.webMercatorUtils.webMercatorToGeographic(extent, true)
					: this.projection.project(extent, { wkid: 4326 });
			}
		} catch {
			return null;
		}
		const bounds = {
			north: geographic?.ymax,
			south: geographic?.ymin,
			east: geographic?.xmax,
			west: geographic?.xmin
		};
		return Object.values(bounds).every(Number.isFinite) ? bounds : null;
	}

	destroy() {
		if (this._destroyed) return;
		this._destroyed = true;
		this._activeFit = null;
		if (this._positionFrame != null && typeof cancelAnimationFrame === 'function')
			cancelAnimationFrame(this._positionFrame);
		this._positionFrame = null;
		this._removeHandles();
		this.viewportLoadHandle = null;
		this.contextMenuHandle = null;
		this.mapClickHandle = null;
		this.cleanupInfoWindow();
		this.closeContextMenu();
		this.clearAllStopMarkers();
		this.removeStopMarkers();
		this.clearVehicleMarkers();
		for (const marker of [...this.pinMarkers]) this.removePinMarker(marker);
		this.clearAllPolylines();
		this.clearAllPolygons();
		this.removeUserLocationMarker();
		this.removeZoomControl();
		this.overlayContainer?.remove();
		this.overlayContainer = null;
		this.view?.destroy();
		this.view = null;
		this.map = null;
		this.customOverlayLayer = null;
		this.networkLayer = null;
		this.networkVehicleLayer = null;
		this.zoneLayer = null;
		this.routeStopLayer = null;
		this.vehicleLayer = null;
		this.userLocationLayer = null;
		this.routeCasingLayer = null;
		this.routeLineLayer = null;
		this.routePromotedLayer = null;
		this.stopsMap.clear();
		this._basemapLayerOpacities = new WeakMap();
	}
}
