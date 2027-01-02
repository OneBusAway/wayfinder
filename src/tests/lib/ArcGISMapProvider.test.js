/* eslint-disable no-restricted-syntax */
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { within } from '@testing-library/svelte';

// The shared setup replaces navigator; the real SDK also needs browser identification.
vi.hoisted(() => {
	vi.stubGlobal('navigator', { ...navigator, userAgent: 'Mozilla/5.0', appVersion: '5.0' });
});
afterAll(() => vi.unstubAllGlobals());

vi.mock('$app/environment', () => ({
	browser: true,
	dev: false,
	building: false,
	version: 'test'
}));
vi.mock('@arcgis/core/assets/esri/themes/light/main.css', () => ({}));

const sdk = vi.hoisted(() => {
	class Handle {
		remove = vi.fn();
	}
	class GraphicsLayer {
		constructor(properties = {}) {
			Object.assign(this, properties);
			this.graphics = [];
		}
		add(graphic) {
			graphic.layer = this;
			this.graphics.push(graphic);
		}
		remove(graphic) {
			this.graphics = this.graphics.filter((item) => item !== graphic);
		}
		removeMany(graphics) {
			graphics.forEach((graphic) => this.remove(graphic));
		}
	}
	class Graphic {
		constructor(properties) {
			Object.assign(this, properties);
		}
	}
	class Point {
		constructor(properties) {
			Object.assign(this, properties);
		}
	}
	class Polyline {
		constructor(properties) {
			Object.assign(this, properties);
		}
	}
	class Polygon {
		constructor(properties) {
			Object.assign(this, properties);
		}
	}
	class Symbol {
		constructor(properties) {
			Object.assign(this, properties);
		}
	}
	class Map {
		constructor(properties) {
			Object.assign(this, properties);
		}
		add(layer, index = this.layers.length) {
			this.layers.splice(index, 0, layer);
		}
		remove(layer) {
			this.layers = this.layers.filter((item) => item !== layer);
		}
	}
	class Basemap {
		constructor(properties) {
			Object.assign(this, properties);
		}
	}
	class VectorTileLayer {
		constructor(properties) {
			Object.assign(this, properties);
			this.opacity = 1;
		}
	}
	class MapView {
		static whenResult = Promise.resolve();
		// What the basemap brought, or null if none could be reached.
		static basemapLODs = [{ level: 0 }];
		constructor(properties) {
			Object.assign(this, properties);
			this.center = { latitude: properties.center[1], longitude: properties.center[0] };
			this.zoom = properties.zoom;
			this.constraints = { ...properties.constraints, effectiveLODs: MapView.basemapLODs };
			this.extent = {
				xmin: -123,
				ymin: 47,
				xmax: -122,
				ymax: 48,
				spatialReference: { isWGS84: true }
			};
			this.popup = {
				...properties.popup,
				visible: false,
				close: vi.fn(() => (this.popup.visible = false))
			};
			this.on = vi.fn(() => new Handle());
			this.hitTest = vi.fn();
			this.goTo = vi.fn().mockResolvedValue();
			this.destroy = vi.fn();
			this.toScreen = vi.fn((point) => ({ x: point.longitude, y: point.latitude }));
		}
		when() {
			return MapView.whenResult;
		}
		openPopup = vi.fn((options) => {
			this.popup.visible = true;
			this.popup.content = options.content;
		});
	}
	const reactiveUtils = { watch: vi.fn(() => new Handle()) };
	const projection = { load: vi.fn().mockResolvedValue(), project: vi.fn((value) => value) };
	return {
		Handle,
		GraphicsLayer,
		Graphic,
		Point,
		Polyline,
		Polygon,
		Symbol,
		Map,
		Basemap,
		VectorTileLayer,
		MapView,
		reactiveUtils,
		projection,
		arcgisConfig: {}
	};
});

vi.mock('@arcgis/core/Map.js', () => ({ default: sdk.Map }));
vi.mock('@arcgis/core/views/MapView.js', () => ({ default: sdk.MapView }));
vi.mock('@arcgis/core/Basemap.js', () => ({ default: sdk.Basemap }));
vi.mock('@arcgis/core/layers/VectorTileLayer.js', () => ({ default: sdk.VectorTileLayer }));
vi.mock('@arcgis/core/layers/GraphicsLayer.js', () => ({ default: sdk.GraphicsLayer }));
vi.mock('@arcgis/core/Graphic.js', () => ({ default: sdk.Graphic }));
vi.mock('@arcgis/core/geometry/Point.js', () => ({ default: sdk.Point }));
vi.mock('@arcgis/core/geometry/Polyline.js', () => ({ default: sdk.Polyline }));
vi.mock('@arcgis/core/geometry/Polygon.js', () => ({ default: sdk.Polygon }));
vi.mock('@arcgis/core/symbols/SimpleFillSymbol.js', () => ({ default: sdk.Symbol }));
vi.mock('@arcgis/core/symbols/SimpleMarkerSymbol.js', () => ({ default: sdk.Symbol }));
vi.mock('@arcgis/core/symbols/PictureMarkerSymbol.js', () => ({ default: sdk.Symbol }));
vi.mock('@arcgis/core/config.js', () => ({ default: sdk.arcgisConfig }));
vi.mock('@arcgis/core/core/reactiveUtils.js', () => sdk.reactiveUtils);
vi.mock('@arcgis/core/geometry/projection.js', () => sdk.projection);

import ArcGISMapProvider from '$lib/Provider/ArcGISMapProvider.svelte.js';
import Extent from '@arcgis/core/geometry/Extent.js';
import { geographicToWebMercator } from '@arcgis/core/geometry/support/webMercatorUtils.js';
import {
	getCIMSymbolColor,
	getCIMSymbolSize
} from '@arcgis/core/symbols/support/cimSymbolUtils.js';

import { isClockwise } from '$lib/MapHelpers/zoneGeometry.js';
import { square } from '../fixtures/onDemand.js';

const PORTAL = 'https://gis.example.test/portal';
const LIGHT_ITEM = 'e19f33d2c1f44967aef673306c483913';
const SHAPE = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';

async function initializedProvider({ apiKey = 'key', customBasemap } = {}) {
	const provider = new ArcGISMapProvider(apiKey, customBasemap, vi.fn());
	await provider.initMap(document.createElement('div'), { lat: 47.6, lng: -122.3 });
	return provider;
}

describe('ArcGISMapProvider', () => {
	beforeEach(() => {
		sdk.MapView.whenResult = Promise.resolve();
		sdk.MapView.basemapLODs = [{ level: 0 }];
		sdk.reactiveUtils.watch.mockClear();
		sdk.projection.load.mockClear();
		delete sdk.arcgisConfig.apiKey;
	});

	test('initializes optional API key, custom basemap, shared handlers, and overlay', async () => {
		const provider = await initializedProvider({
			customBasemap: { url: 'https://tiles.example.test/style.json' }
		});
		expect(provider.map.basemap.baseLayers[0].url).toBe('https://tiles.example.test/style.json');
		expect(provider.overlayContainer.className).toBe('arcgis-overlay-container');
		expect(provider.view.on.mock.calls.map(([event]) => event)).toEqual([
			'click',
			'pointer-move',
			'pointer-leave'
		]);
		// Viewport and popup handlers, plus the zoom buttons' own.
		expect(sdk.reactiveUtils.watch).toHaveBeenCalledTimes(3);
		expect(provider.view.popup.dockOptions).toEqual({ breakpoint: false, buttonEnabled: false });
		expect(provider.view.popup.visibleElements).toMatchObject({
			actionBar: false,
			collapseButton: false,
			closeButton: true
		});
		expect(sdk.arcgisConfig.apiKey).toBe('key');
	});

	test('keeps the zoom levels of the basemap, whatever its projection', async () => {
		const provider = await initializedProvider();

		expect(provider.view.constraints.lods).toBe(sdk.MapView.basemapLODs);
		expect(provider.view.constraints.rotationEnabled).toBe(false);
		expect(provider.view.spatialReference).toBeUndefined();
	});

	test('starts at the same place and scale when no basemap can be reached', async () => {
		sdk.MapView.basemapLODs = null;
		const provider = await initializedProvider();

		const { center, constraints, spatialReference, zoom } = provider.view;
		expect(spatialReference).toEqual({ wkid: 3857 });
		expect(center).toEqual([-122.3, 47.6]);
		expect(zoom).toBe(14);
		// The scale of Esri's own level 14.
		expect(constraints.lods[14].scale).toBeCloseTo(18055.95, 1);
	});

	test('replaces the built-in zoom buttons with the shared ones until destroyed', async () => {
		const element = document.createElement('div');
		const provider = new ArcGISMapProvider('key', undefined, vi.fn());
		await provider.initMap(element, { lat: 47.6, lng: -122.3 });

		expect(provider.view.ui.components).toEqual(['attribution']);
		expect(within(element).getByRole('button', { name: 'map.zoom_in' })).toBeTruthy();
		expect(within(element).getByRole('button', { name: 'map.zoom_out' })).toBeTruthy();

		provider.destroy();
		expect(within(element).queryByRole('button', { name: 'map.zoom_in' })).toBeNull();
	});

	test('flyTo centers south of the target by offsetY of the map height', async () => {
		const provider = await initializedProvider();
		Object.assign(provider.view, { width: 1000, height: 800, resolution: 4, zoom: 14 });

		provider.flyTo(0, -122.3, 16, { offsetY: 0.25, animate: false });

		// 200px at 1 meter per pixel, two levels in. At the equator that is 200m of latitude.
		const [{ center, zoom }, options] = provider.view.goTo.mock.lastCall;
		expect(center[0]).toBeCloseTo(-122.3, 6);
		expect(center[1]).toBeCloseTo(-200 / 111319.49, 6);
		expect(zoom).toBe(16);
		expect(options).toEqual({ animate: false });

		provider.flyTo(47.6, -122.3, 16);
		expect(provider.view.goTo.mock.lastCall[0].center).toEqual([-122.3, 47.6]);
	});

	test('flyTo centers left of the target by offsetX of the map width', async () => {
		const provider = await initializedProvider();
		Object.assign(provider.view, { width: 1000, height: 800, resolution: 1, zoom: 16 });

		provider.flyTo(0, 0, 16, { offsetX: 0.2 });

		const [{ center }] = provider.view.goTo.mock.lastCall;
		expect(center[0]).toBeCloseTo(-200 / 111319.49, 6);
		expect(center[1]).toBeCloseTo(0, 6);
	});

	test('a stop no longer open loses its highlight', async () => {
		const provider = await initializedProvider();
		const marker = { props: {} };
		provider.markersMap.set('stop_1', marker);
		provider.highlightMarker('stop_1');
		expect(marker.props.isHighlighted).toBe(true);
		provider.unHighlightMarker('stop_1');
		expect(marker.props.isHighlighted).toBe(false);
		provider.markersMap.delete('stop_1');
	});

	test('flyTo converts offsetY for a basemap measured in feet', async () => {
		const provider = await initializedProvider();
		Object.assign(provider.view, {
			width: 1000,
			height: 800,
			resolution: 1 / 0.3048,
			zoom: 16,
			spatialReference: { isWebMercator: false, metersPerUnit: 0.3048 }
		});

		provider.flyTo(0, -122.3, 16, { offsetY: 0.25 });

		// 200px at 1 meter per pixel.
		const [{ center }] = provider.view.goTo.mock.lastCall;
		expect(center[1]).toBeCloseTo(-200 / 111319.49, 6);
	});

	test('repeat zooms build on the level already being animated to', async () => {
		const provider = await initializedProvider();
		let finishAnimation;
		provider.view.goTo.mockReturnValue(new Promise((resolve) => (finishAnimation = resolve)));

		provider.zoomBy(1);
		provider.view.zoom = 14.4;
		provider.zoomBy(1);
		expect(provider.view.goTo).toHaveBeenLastCalledWith({ zoom: 16 });

		provider.view.zoom = 16;
		finishAnimation();
		await vi.waitFor(() => expect(provider._zoomTarget).toBeNull());
		provider.zoomBy(-1);
		expect(provider.view.goTo).toHaveBeenLastCalledWith({ zoom: 15 });
	});

	test('an interrupted zoom leaves a later zoom to the same level in charge', async () => {
		const provider = await initializedProvider();
		provider.view.constraints = { effectiveMaxZoom: 15, effectiveMinZoom: 0 };
		const finishAnimations = [];
		provider.view.goTo.mockImplementation(
			() => new Promise((resolve) => finishAnimations.push(resolve))
		);

		// Both zooms stop at the maximum, so they share a target.
		provider.zoomBy(1);
		provider.view.zoom = 14.4;
		provider.zoomBy(1);
		finishAnimations[0]();
		await new Promise((resolve) => setTimeout(resolve));

		provider.view.zoom = 14.6;
		provider.zoomBy(-1);
		expect(provider.view.goTo).toHaveBeenLastCalledWith({ zoom: 14 });
	});

	test('treats ArcGIS’s -1 zoom limits as no limit', async () => {
		const provider = await initializedProvider();
		provider.view.constraints = { effectiveMaxZoom: -1, effectiveMinZoom: -1 };

		expect(provider.getMinZoom()).toBe(0);
		expect(provider.getMaxZoom()).toBe(Infinity);
	});

	test('does not set a global ArcGIS API key when none is configured', async () => {
		await initializedProvider({ apiKey: '' });
		expect(sdk.arcgisConfig.apiKey).toBeUndefined();
	});

	test('updates stop route labels when the view zoom changes', async () => {
		const provider = await initializedProvider();
		provider.showStopsRoutesAtZoom = 15;
		const marker = provider.addMarker({
			stop: { id: 'stop-1', name: 'Stop', routes: [] },
			position: { lat: 47.6, lng: -122.3 }
		});
		expect(marker.props.showRoutesLabel).toBe(false);

		provider.view.zoom = 16;
		const viewportWatch = sdk.reactiveUtils.watch.mock.calls[0][1];
		viewportWatch();

		expect(marker.props.showRoutesLabel).toBe(true);
	});

	test('cleans up partial state when view.when rejects', async () => {
		sdk.MapView.whenResult = Promise.reject(new Error('WebGL unavailable'));
		const provider = new ArcGISMapProvider('', undefined, vi.fn());
		await expect(
			provider.initMap(document.createElement('div'), { lat: 1, lng: 2 })
		).rejects.toThrow('WebGL unavailable');
		expect(provider.view).toBeNull();
		expect(provider.map).toBeNull();
	});

	test('does not create a map after destruction during asynchronous initialization', async () => {
		let finishProjectionLoad;
		sdk.projection.load.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finishProjectionLoad = resolve;
				})
		);
		const provider = new ArcGISMapProvider('', undefined, vi.fn());
		const initialization = provider.initMap(document.createElement('div'), { lat: 1, lng: 2 });

		await vi.waitFor(() => expect(sdk.projection.load).toHaveBeenCalled());
		provider.destroy();
		finishProjectionLoad();
		await initialization;

		expect(provider.view).toBeNull();
		expect(provider.map).toBeNull();
	});

	test('preserves a custom basemap during theme changes and dims only its base layer', async () => {
		const provider = await initializedProvider({
			customBasemap: { url: 'https://tiles.example.test/style.json' }
		});
		const basemap = provider.map.basemap;
		provider.setTheme('dark');
		expect(provider.map.basemap).toBe(basemap);
		provider.setBasemapDimmed(true);
		expect(basemap.baseLayers[0].opacity).toBe(0.6);
		provider.setBasemapDimmed(false);
		expect(basemap.baseLayers[0].opacity).toBe(1);
	});

	test('fades a dimmed basemap toward the theme, not always toward white', async () => {
		const provider = await initializedProvider();
		expect(provider.view.background).toEqual({ color: '#ffffff' });
		provider.setTheme('dark');
		expect(provider.view.background).toEqual({ color: '#000000' });
	});

	test('redraws vehicle icons for the new theme, keeping each one stale or live', async () => {
		const provider = await initializedProvider();
		const vehicle = (vehicleId, lastUpdateTime) =>
			provider.addVehicleMarker(
				{ vehicleId, lastUpdateTime, position: { lat: 47.6, lon: -122.3 }, predicted: true },
				{ tripHeadsign: 'Downtown' },
				3,
				'normal',
				'#ffb74d'
			);
		const icon = (marker) => decodeURIComponent(marker.graphic.symbol.url);
		const live = vehicle('live', Date.now());
		const stale = vehicle('stale', 1);
		const part = (marker, name) =>
			new DOMParser()
				.parseFromString(icon(marker).split(/,(.*)/s)[1], 'image/svg+xml')
				.querySelector(`[data-part="${name}"]`);
		expect(part(stale, 'body').getAttribute('fill')).toBe('#ffffff');

		provider.setTheme('dark');

		// A stale vehicle is hollow.
		expect(part(live, 'body').getAttribute('fill')).toBe('#ffb74d');
		expect(part(stale, 'body').getAttribute('fill')).toBe('#16191c');
	});

	test('loads a portal item link as a portal item so its style is applied', async () => {
		const provider = await initializedProvider({
			customBasemap: { url: `${PORTAL}/home/item.html?id=${LIGHT_ITEM}` }
		});
		const [layer] = provider.map.basemap.baseLayers;
		expect(layer.portalItem).toEqual({ id: LIGHT_ITEM, portal: { url: PORTAL } });
		expect(layer.url).toBeUndefined();
	});

	test('swaps a replacement basemap for its dark variant in dark mode', async () => {
		const provider = await initializedProvider({
			customBasemap: {
				url: 'https://tiles.example.test/light.json',
				darkUrl: 'https://tiles.example.test/dark.json'
			}
		});
		provider.setBasemapDimmed(true);
		provider.setTheme('dark');
		expect(provider.map.basemap.baseLayers[0].url).toBe('https://tiles.example.test/dark.json');
		expect(provider.map.basemap.baseLayers[0].opacity).toBe(0.6);
		provider.setTheme('light');
		expect(provider.map.basemap.baseLayers[0].url).toBe('https://tiles.example.test/light.json');
	});

	test('overlay mode keeps the Esri basemap and draws the custom layer beneath Wayfinder layers', async () => {
		const provider = await initializedProvider({
			customBasemap: { url: 'https://tiles.example.test/light.json', mode: 'overlay' }
		});
		expect(provider.map.basemap).toBe('streets-navigation-vector');
		expect(provider.map.layers[0].url).toBe('https://tiles.example.test/light.json');
		expect(provider.map.layers[1]).toBe(provider.networkLayer);

		const overlay = provider.map.layers[0];
		provider.setTheme('dark');
		expect(provider.map.basemap).toBe('dark-gray-vector');
		expect(provider.map.layers[0]).toBe(overlay);

		provider.setBasemapDimmed(true);
		expect(overlay.opacity).toBe(0.6);
		provider.setBasemapDimmed(false);
		expect(overlay.opacity).toBe(1);
	});

	test('an overlay kept across a theme change returns to full opacity after undimming', async () => {
		const provider = await initializedProvider({
			customBasemap: { url: 'https://tiles.example.test/light.json', mode: 'overlay' }
		});
		const overlay = provider.map.layers[0];
		provider.setBasemapDimmed(true);
		provider.setTheme('dark');
		expect(overlay.opacity).toBe(0.6);
		provider.setBasemapDimmed(false);
		expect(overlay.opacity).toBe(1);
	});

	test('does not reload the basemap when the theme is unchanged', async () => {
		const provider = await initializedProvider({
			customBasemap: {
				url: 'https://tiles.example.test/light.json',
				darkUrl: 'https://tiles.example.test/dark.json',
				mode: 'overlay'
			}
		});
		const overlay = provider.map.layers[0];
		provider.setTheme('light');
		expect(provider.map.layers[0]).toBe(overlay);
		expect(provider.map.basemap).toBe('streets-navigation-vector');
	});

	test('builds the map in dark mode when the page is already dark', async () => {
		document.documentElement.classList.add('dark');
		try {
			const provider = await initializedProvider({
				customBasemap: {
					url: 'https://tiles.example.test/light.json',
					darkUrl: 'https://tiles.example.test/dark.json',
					mode: 'overlay'
				}
			});
			expect(provider.map.basemap).toBe('dark-gray-vector');
			expect(provider.map.layers[0].url).toBe('https://tiles.example.test/dark.json');
		} finally {
			document.documentElement.classList.remove('dark');
		}
	});

	test('overlay mode swaps in the dark overlay with the dark Esri basemap', async () => {
		const provider = await initializedProvider({
			customBasemap: {
				url: 'https://tiles.example.test/light.json',
				darkUrl: 'https://tiles.example.test/dark.json',
				mode: 'overlay'
			}
		});
		const layerCount = provider.map.layers.length;
		provider.setBasemapDimmed(true);
		provider.setTheme('dark');
		expect(provider.map.basemap).toBe('dark-gray-vector');
		expect(provider.map.layers).toHaveLength(layerCount);
		expect(provider.map.layers[0].url).toBe('https://tiles.example.test/dark.json');
		expect(provider.map.layers[0].opacity).toBe(0.6);

		provider.setTheme('light');
		expect(provider.map.basemap).toBe('streets-navigation-vector');
		expect(provider.map.layers).toHaveLength(layerCount);
		expect(provider.map.layers[0].url).toBe('https://tiles.example.test/light.json');
	});

	test('applies dimming after an asynchronously loaded basemap is ready', async () => {
		const provider = await initializedProvider();
		const layer = { opacity: 1 };
		let resolveLoad;
		provider.map.basemap = {
			baseLayers: [layer],
			loadAll: vi.fn(
				() =>
					new Promise((resolve) => {
						resolveLoad = resolve;
					})
			)
		};

		provider.setBasemapDimmed(true);
		expect(layer.opacity).toBe(1);
		resolveLoad();
		await Promise.resolve();

		expect(layer.opacity).toBe(0.6);
	});

	test('keeps the context menu compact and closes its mounted content cleanly', async () => {
		const provider = await initializedProvider();
		provider.showContextMenu({ latitude: 47.6, longitude: -122.3 });

		expect(provider.view.popup.visibleElements).toMatchObject({
			closeButton: false,
			actionBar: false,
			collapseButton: false
		});
		expect(provider.view.popup.dockEnabled).toBe(false);
		expect(provider.contextMenuComponent).not.toBeNull();

		provider.closeContextMenu();
		expect(provider.contextMenuComponent).toBeNull();
		expect(provider.view.popup.close).toHaveBeenCalledTimes(1);
	});

	test('updates a visible stop popup without closing it', async () => {
		const provider = await initializedProvider();
		provider.openStopMarker({ id: 'stop-1', name: 'Old stop', lat: 47.6, lon: -122.3 });
		const originalContent = provider.view.popup.content;

		provider.updatePopupContent(
			{ id: 'stop-1', name: 'New stop', lat: 47.6, lon: -122.3 },
			'12:34'
		);

		expect(provider.view.popup.close).not.toHaveBeenCalled();
		expect(provider.view.popup.content).not.toBe(originalContent);
	});

	test.each([undefined, { top: 10, right: 20, bottom: 300, left: 40 }])(
		'restores existing view padding after fitting with padding %j',
		async (padding) => {
			const provider = await initializedProvider();
			provider.polylines = [{}];
			const previousPadding = { top: 5, right: 6, bottom: 7, left: 8 };
			provider.view.padding = previousPadding;
			let finishFit;
			provider.view.goTo.mockImplementation(() => new Promise((resolve) => (finishFit = resolve)));

			const fitting = provider.fitToPolylines({ padding });
			expect(provider.view.padding).toEqual(
				padding ?? { top: 50, right: 50, bottom: 50, left: 50 }
			);
			finishFit();
			expect(await fitting).toBe(true);
			expect(provider.view.padding).toEqual(previousPadding);
		}
	);

	test.each([true, false])(
		'overlapping fits restore the baseline (older first: %s)',
		async (olderFirst) => {
			const provider = await initializedProvider();
			provider.polylines = [{}];
			provider.resetPadding();
			const baseline = { ...provider.view.padding };
			const finishes = [];
			provider.view.goTo.mockImplementation(() => new Promise((resolve) => finishes.push(resolve)));
			const older = provider.fitToPolylines({ padding: 30 });
			const newer = provider.fitToPolylines({ padding: 80 });
			if (olderFirst) {
				finishes[0]();
				expect(await older).toBe(false);
				expect(provider.view.padding).toEqual({ top: 80, right: 80, bottom: 80, left: 80 });
				finishes[1]();
				expect(await newer).toBe(true);
			} else {
				finishes[1]();
				expect(await newer).toBe(true);
				finishes[0]();
				expect(await older).toBe(false);
			}
			expect(provider.view.padding).toEqual(baseline);
		}
	);

	test.each([true, false])('preserves walking dashes with arrows %s', async (withArrow) => {
		const provider = await initializedProvider();
		const route = provider.createPolyline(SHAPE, {
			dashArray: '8, 12',
			withArrow,
			color: '#123456',
			weight: 5,
			opacity: 0.5
		});
		const layers = route.symbol.data.symbol.symbolLayers;
		expect(layers.find((layer) => layer.type === 'CIMSolidStroke')).toMatchObject({
			type: 'CIMSolidStroke',
			width: 5,
			color: [18, 52, 86, 127.5],
			effects: [{ type: 'CIMGeometricEffectDashes', dashTemplate: [8, 12] }]
		});
		expect(layers.find((layer) => layer.type === 'CIMVectorMarker').enable).toBe(withArrow);
	});

	test('keeps what was fitted in place when the padding goes', async () => {
		const provider = await initializedProvider();
		const middle = { longitude: -122.4, latitude: 47.6 };
		Object.assign(provider.view, { width: 1000, height: 800, toMap: vi.fn(() => middle) });
		provider.polylines = [{}];

		await provider.fitToPolylines({ padding: { top: 48, right: 48, bottom: 48, left: 448 } });

		expect(provider.view.toMap).toHaveBeenCalledWith({ x: 500, y: 400 });
		expect(provider.view.center).toBe(middle);
	});

	test('restores view padding when fitting fails', async () => {
		const provider = await initializedProvider();
		provider.polylines = [{}];
		provider.resetPadding();
		provider.view.goTo.mockRejectedValue(new Error('Fit interrupted'));

		expect(await provider.fitToPolylines()).toBe(false);
		expect(provider.view.padding).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
	});

	test('does not change padding when there are no polylines to fit', async () => {
		const provider = await initializedProvider();
		provider.resetPadding();
		const previousPadding = provider.view.padding;

		expect(await provider.fitToPolylines({ padding: 100 })).toBe(false);
		expect(provider.view.padding).toBe(previousPadding);
		expect(provider.view.goTo).not.toHaveBeenCalled();
	});

	test('returns null instead of a Null Island center when the view has no center', async () => {
		const provider = await initializedProvider();
		provider.view.center = null;
		expect(provider.getCenter()).toBeNull();
	});

	test('says how much is in view when that is more than the whole world', async () => {
		const provider = await initializedProvider();
		const world = 2 * Math.PI * 6378137;
		provider.view.extent = new Extent({
			xmin: -world,
			ymin: -1e7,
			xmax: world / 2,
			ymax: 1e7,
			spatialReference: { wkid: 102100 }
		});
		const { east, west } = provider.getBoundingBox();
		expect(east - west).toBeCloseTo(540);
	});

	test('converts real Web Mercator extents to WGS84 and handles unavailable bounds', async () => {
		const provider = await initializedProvider();
		const geographic = new Extent({
			xmin: -122.4,
			ymin: 47.5,
			xmax: -122.2,
			ymax: 47.7,
			spatialReference: { wkid: 4326 }
		});
		provider.view.extent = geographicToWebMercator(geographic);
		const bounds = provider.getBoundingBox();
		expect(bounds).not.toBeNull();
		expect(bounds.north).toBeCloseTo(47.7);
		expect(bounds.south).toBeCloseTo(47.5);
		expect(bounds.east).toBeCloseTo(-122.2);
		expect(bounds.west).toBeCloseTo(-122.4);
		expect(sdk.projection.project).not.toHaveBeenCalled();
		provider.view.extent = geographic;
		expect(provider.getBoundingBox()).toEqual({
			north: 47.7,
			south: 47.5,
			east: -122.2,
			west: -122.4
		});
		provider.view.extent = null;
		expect(provider.getBoundingBox()).toBeNull();
	});

	test.each([0, 0.5, 1])('SDK reads route opacity %s and arrow dimensions', async (opacity) => {
		const provider = await initializedProvider();
		const route = provider.createPolyline(SHAPE, { color: '#123456', opacity });
		const color = getCIMSymbolColor(route.symbol);
		expect(color.a).toBe(opacity);
		expect(getCIMSymbolSize(route.symbol)).toBeGreaterThan(0);
		const arrow = route.symbol.data.symbol.symbolLayers[0];
		expect(arrow).toMatchObject({
			type: 'CIMVectorMarker',
			enable: true,
			size: 12,
			frame: { xmin: -6, ymin: -6, xmax: 6, ymax: 6 },
			markerPlacement: { angleToLine: true }
		});
		expect(arrow.markerGraphics[0].geometry.rings[0]).toEqual([
			[6, 0],
			[-6, -6],
			[-6, 6],
			[6, 0]
		]);
		expect(arrow.markerGraphics[0].symbol.symbolLayers[0].color[3]).toBe(opacity * 255);
		const plain = provider.createPolyline(SHAPE, {
			color: '#123456',
			opacity,
			withArrow: false
		});
		expect(plain.symbol.color.toRgba()).toEqual([18, 52, 86, opacity]);
	});

	test('creates synchronous, WGS84-converted polylines with opacity and arrows', async () => {
		const provider = await initializedProvider();
		const polyline = provider.createPolyline(SHAPE, {
			color: '#112233',
			opacity: 0.5,
			weight: 7
		});
		expect(polyline).not.toBeInstanceOf(Promise);
		expect(polyline.geometry.paths[0][0]).toEqual([-120.2, 38.5]);
		expect(polyline.symbol.data.symbol.symbolLayers).toHaveLength(2);
		provider.removePolyline(polyline);
		expect(provider.getPolylinesCount()).toBe(0);
	});

	test('removes the casing with its lane, and never puts a cleared lane back', async () => {
		const provider = await initializedProvider();
		const line = provider.createPolyline(SHAPE, { lane: true, color: '#b02a37' });
		expect(provider.routeCasingLayer.graphics).toHaveLength(1);
		provider.clearAllPolylines();
		expect(provider.routeCasingLayer.graphics).toHaveLength(0);
		provider.setPolylineLayer(line, 'obaRoutePromoted');
		expect(provider.routePromotedLayer.graphics).toHaveLength(0);
	});

	test('recolors CIM polylines in place while preserving style, geometry, and layer', async () => {
		const provider = await initializedProvider();
		const polyline = provider.createPolyline(SHAPE, {
			color: '#112233',
			weight: 6,
			opacity: 0.5,
			withArrow: true,
			dashArray: '8, 12'
		});
		const expected = provider.createPolyline(SHAPE, {
			color: '#ff5500',
			weight: 6,
			opacity: 0.5,
			withArrow: true,
			dashArray: '8, 12'
		});
		const symbolBefore = polyline.symbol;
		const geometryBefore = polyline.geometry;
		const layerBefore = polyline._layer;

		provider.setPolylineColor(polyline, '#ff5500');

		expect(polyline.symbol).not.toBe(symbolBefore);
		expect(polyline.symbol.type).toBe('cim');
		expect(polyline.symbol.data).toEqual(expected.symbol.data);
		expect(
			polyline.symbol.data.symbol.symbolLayers.find((layer) => layer.type === 'CIMSolidStroke')
		).toMatchObject({
			width: 6,
			color: [255, 85, 0, 127.5],
			effects: [{ type: 'CIMGeometricEffectDashes', dashTemplate: [8, 12] }]
		});
		expect(
			polyline.symbol.data.symbol.symbolLayers.find((layer) => layer.type === 'CIMVectorMarker')
				.enable
		).toBe(true);
		expect(polyline.geometry).toBe(geometryBefore);
		expect(polyline._layer).toBe(layerBefore);
	});

	test('moves, widens, fades and recolors a lane, but vehicles keep to the true path', async () => {
		const provider = await initializedProvider();
		const line = provider.createPolyline(SHAPE, {
			color: '#b02a37',
			lane: true,
			weight: 7
		});
		const [truePath] = provider._getRoutePaths();
		const layers = () => line.symbol.data.symbol.symbolLayers;
		expect(layers()[0].enable).toBe(true);
		// Points, not pixels: lanes a set number of pixels apart must not overlap.
		expect(layers()[1].width).toBe(5.25);

		const path = [...truePath].reverse();
		provider.setLane(line, { path, weight: 8, opacity: 0.5 });
		expect(line.geometry.paths[0]).toEqual(path.map(({ lat, lng }) => [lng, lat]));
		expect(line._casing.geometry).toBe(line.geometry);
		expect(layers()[1]).toMatchObject({ width: 6, color: [176, 42, 55, 127.5] });
		expect(line._casing.symbol.width).toBe(7.5);
		expect(provider._getRoutePaths()).toEqual([truePath]);

		const { symbol } = line;
		provider.setLane(line, { path: truePath, weight: 8, opacity: 0.5 });
		expect(line.geometry.paths[0]).toEqual(truePath.map(({ lat, lng }) => [lng, lat]));
		expect(line.symbol).toBe(symbol);

		provider.setPolylineColor(line, '#1565c0');
		expect(layers()[1]).toMatchObject({ width: 6, color: [21, 101, 192, 127.5] });

		provider.setLane(line, { path, weight: 3, opacity: 1 });
		expect(layers()[0].enable).toBe(false);
	});

	test('stacks lines in the order given', async () => {
		const provider = await initializedProvider();
		const lines = [1, 2].map(() =>
			provider.createPolyline(SHAPE, { lane: true, color: '#b02a37' })
		);
		const reorder = vi.fn();
		provider.routeLineLayer.graphics.reorder = reorder;
		provider.stackPolylines([lines[1], lines[0]]);
		expect(reorder.mock.calls).toEqual([
			[lines[1], 1],
			[lines[0], 1]
		]);
	});

	test('gives its zoom on the scale the other maps use', async () => {
		const provider = await initializedProvider();
		provider.view.zoom = 16;
		provider.view.resolution = 156_543.034 / 2 ** 17;
		provider.view.spatialReference = { isWebMercator: true };
		expect(provider.getScaleZoom()).toBeCloseTo(17);

		// A state plane basemap, in feet, with level numbers of its own.
		provider.view.zoom = 5;
		provider.view.center = { x: 1_270_000, y: 230_000 };
		provider.view.spatialReference = { isWebMercator: false, metersPerUnit: 0.3048 };
		provider.view.resolution = ((156_543.034 / 2 ** 17) * Math.cos((60 * Math.PI) / 180)) / 0.3048;
		provider.projection = { project: vi.fn(() => ({ latitude: 60 })) };
		expect(provider.getScaleZoom()).toBeCloseTo(17);

		provider.view.resolution = undefined;
		expect(provider.getScaleZoom()).toBe(5);
	});

	test('recolors plain polylines in place and falls back to default color when falsy', async () => {
		const provider = await initializedProvider();
		const plain = provider.createPolyline(SHAPE, {
			color: '#112233',
			weight: 5,
			opacity: 0.8,
			withArrow: false
		});
		const defaultPlain = provider.createPolyline(SHAPE, { withArrow: false });

		provider.setPolylineColor(plain, '#22aa44');

		expect(plain.symbol.type).toBe('simple-line');
		expect(plain.symbol.color.toHex()).toBe('#22aa44');
		expect(plain.symbol.color.toRgba()[3]).toBeCloseTo(0.8);
		expect(plain.symbol.width).toBe(5);

		provider.setPolylineColor(plain, null);
		expect(plain.symbol.color.toHex()).toBe(defaultPlain.symbol.color.toHex());

		provider.setPolylineColor(plain, '');
		expect(plain.symbol.color.toHex()).toBe(defaultPlain.symbol.color.toHex());
	});

	test('ignores null polylines or uninitialized providers in setPolylineColor', async () => {
		const provider = await initializedProvider();
		const polyline = provider.createPolyline(SHAPE, { color: '#112233', withArrow: false });
		const uninitialized = new provider.constructor('test-key');

		expect(() => provider.setPolylineColor(null, '#ff5500')).not.toThrow();
		expect(() => provider.setPolylineColor(undefined, '#ff5500')).not.toThrow();
		expect(() => uninitialized.setPolylineColor(polyline, '#ff5500')).not.toThrow();
		expect(polyline.symbol.color.toHex()).toBe('#112233');
	});

	test('leaves a vehicle icon that looks the same alone, so its pulse does not start over', async () => {
		const provider = await initializedProvider();
		const vehicle = {
			vehicleId: 'vehicle-1',
			position: { lat: 47.6, lon: -122.3 },
			orientation: 0,
			predicted: true,
			lastUpdateTime: Date.now()
		};
		const marker = provider.addVehicleMarker(vehicle, {}, 3, 'selected');
		const drawn = marker.graphic.symbol;

		provider.updateVehicleMarker(marker, vehicle, {}, 3, 'selected');
		expect(marker.graphic.symbol).toBe(drawn);

		provider.updateVehicleMarker(marker, vehicle, {}, 3, 'faded');
		expect(marker.graphic.symbol).not.toBe(drawn);
	});

	test('uses the latest vehicle data for a shared hit-test popup and clears popup components on close', async () => {
		const provider = await initializedProvider();
		const marker = provider.addVehicleMarker(
			{
				vehicleId: 'vehicle-1',
				position: { lat: 47.6, lon: -122.3 },
				orientation: 0,
				predicted: true,
				lastUpdateTime: 1,
				nextStop: 'old-stop'
			},
			{ tripHeadsign: 'Old destination' },
			3
		);
		provider.updateVehicleMarker(
			marker,
			{
				vehicleId: 'vehicle-1',
				position: { lat: 47.61, lon: -122.31 },
				orientation: 90,
				predicted: true,
				lastUpdateTime: 2,
				nextStop: 'new-stop'
			},
			{ tripHeadsign: 'New destination' },
			3
		);
		expect(marker.vehicleData.nextDestination).toBe('New destination');

		const clickHandler = provider.view.on.mock.calls[0][1];
		provider.view.hitTest.mockResolvedValue({ results: [{ graphic: marker.graphic }] });
		await clickHandler({ x: -122.31, y: 47.61 });
		expect(provider.view.openPopup).toHaveBeenCalledWith(
			expect.objectContaining({ location: marker.graphic.geometry })
		);

		const popupWatch = sdk.reactiveUtils.watch.mock.calls[1][1];
		// The SDK reports `visible: false` when it first creates the popup; that
		// is not a close and must not unmount content that is about to be shown.
		popupWatch(false, undefined);
		expect(provider.activePopupComponent).not.toBeNull();
		popupWatch(false, true);
		expect(provider.activePopupComponent).toBeNull();
	});

	test('hands a picked or pointed-at vehicle to the caller', async () => {
		const provider = await initializedProvider();
		const onSelect = vi.fn();
		const onPoint = vi.fn();
		const marker = provider.addVehicleMarker(
			{ vehicleId: 'v1', position: { lat: 47.6, lon: -122.3 }, predicted: true },
			{},
			3,
			'normal',
			undefined,
			{ onSelect, onPoint }
		);
		const listener = (event) => provider.view.on.mock.calls.find(([name]) => name === event)[1];
		provider.view.hitTest.mockResolvedValue({ results: [{ graphic: marker.graphic }] });
		const onDisc = { x: -122.3, y: 47.6 };
		await listener('click')(onDisc);
		expect(onSelect).toHaveBeenCalledOnce();
		expect(provider.view.openPopup).not.toHaveBeenCalled();

		await listener('pointer-move')(onDisc);
		await listener('pointer-move')(onDisc);
		listener('pointer-leave')();
		await vi.waitFor(() => expect(onPoint.mock.calls).toEqual([[true], [false]]));
	});

	test('reports the pointer on a line that asks, under any vehicle, until it is removed', async () => {
		const provider = await initializedProvider();
		const onPoint = vi.fn();
		const line = provider.createPolyline(SHAPE, { lane: true, color: '#b02a37', onPoint });
		const move = provider.view.on.mock.calls.find(([name]) => name === 'pointer-move')[1];
		const at = { x: -122.3, y: 47.6 };

		provider.view.hitTest.mockResolvedValue({ results: [{ graphic: line }] });
		await move(at);
		expect(onPoint.mock.calls).toEqual([[true]]);
		expect(provider.view.container.style.cursor).toBe('');

		const marker = provider.addVehicleMarker(
			{ vehicleId: 'v1', position: { lat: 47.6, lon: -122.3 }, predicted: true },
			{},
			3
		);
		provider.view.hitTest.mockResolvedValue({
			results: [{ graphic: marker.graphic }, { graphic: line }]
		});
		await move(at);
		expect(onPoint.mock.calls).toEqual([[true], [false]]);
		expect(provider.view.container.style.cursor).toBe('pointer');

		provider.view.hitTest.mockResolvedValue({ results: [{ graphic: line }] });
		await move(at);
		provider.removePolyline(line);
		expect(onPoint.mock.calls).toEqual([[true], [false], [true], [false]]);
	});

	test('a press on the cone ahead of a vehicle goes to what is under it', async () => {
		const provider = await initializedProvider();
		const onSelect = vi.fn();
		const marker = provider.addVehicleMarker(
			{ vehicleId: 'v1', position: { lat: 47.6, lon: -122.3 }, predicted: true },
			{},
			3,
			'normal',
			undefined,
			{ onSelect }
		);
		const click = provider.view.on.mock.calls.find(([name]) => name === 'click')[1];
		provider.view.hitTest.mockResolvedValue({ results: [{ graphic: marker.graphic }] });
		await click({ x: -122.3 + 30, y: 47.6 });
		expect(onSelect).not.toHaveBeenCalled();
	});

	test('ends on the last place pointed at, however slow the hit tests are', async () => {
		const provider = await initializedProvider();
		const onPoint = vi.fn();
		const marker = provider.addVehicleMarker(
			{ vehicleId: 'v1', position: { lat: 47.6, lon: -122.3 }, predicted: true },
			{},
			3,
			'normal',
			undefined,
			{ onPoint }
		);
		const listener = (event) => provider.view.on.mock.calls.find(([name]) => name === event)[1];
		const onVehicle = { results: [{ graphic: marker.graphic }] };
		const pending = [];
		provider.view.hitTest.mockImplementation(() => new Promise((resolve) => pending.push(resolve)));

		// Off the vehicle before the first test is done.
		listener('pointer-move')({ x: -121, y: 47 });
		listener('pointer-move')({ x: -120, y: 47 });
		pending[0](onVehicle);
		await vi.waitFor(() => expect(pending).toHaveLength(2));
		pending[1]({ results: [] });
		await vi.waitFor(() => expect(onPoint.mock.calls).toEqual([[true], [false]]));

		// Off the map before the test is done.
		onPoint.mockClear();
		listener('pointer-move')({ x: -121, y: 47 });
		await vi.waitFor(() => expect(pending).toHaveLength(3));
		listener('pointer-leave')();
		pending[2](onVehicle);
		await vi.waitFor(() => expect(provider._isHitTesting).toBe(false));
		expect(onPoint).not.toHaveBeenCalled();
	});

	test('says when a vehicle card closes', async () => {
		const provider = await initializedProvider();
		const marker = provider.addVehicleMarker(
			{ vehicleId: 'v1', position: { lat: 47.6, lon: -122.3 }, predicted: true },
			{},
			3
		);
		const onClose = vi.fn();
		provider.openVehiclePopup(marker, { onClose });
		provider.removeVehicleMarker(marker);
		expect(onClose).toHaveBeenCalledOnce();
	});

	test('hides off-screen HTML markers, catches hit-test errors, and safely destroys twice', async () => {
		const provider = await initializedProvider();
		provider.eventListeners(provider, vi.fn());
		provider.enableContextMenu();
		const marker = provider.addMarker({
			stop: { id: 's1', name: 'Stop', routes: [] },
			position: { lat: 47.6, lng: -122.3 }
		});
		provider.view.toScreen.mockReturnValue(null);
		provider._updateMarkerPosition(marker);
		expect(marker.element.style.display).toBe('none');
		const clickHandler = provider.view.on.mock.calls[0][1];
		provider.view.hitTest.mockRejectedValue(new Error('destroyed'));
		await clickHandler({});
		expect(console.warn).toHaveBeenCalledWith('ArcGIS hitTest failed', expect.any(Error));
		const handles = [...provider.handles];
		provider.destroy();
		provider.destroy();
		expect(handles.every((handle) => handle.remove.mock.calls.length === 1)).toBe(true);
		expect(provider.viewportLoadHandle).toBeNull();
		expect(provider.contextMenuHandle).toBeNull();
		expect(provider.mapClickHandle).toBeNull();
	});
});

describe('ArcGISMapProvider polygons', () => {
	const geometry = square(-77.1, 38.8, -77.0, 38.9);

	test('adds zone graphics to a layer below the route layers', async () => {
		const provider = await initializedProvider();
		const graphic = provider.createPolygon(geometry, {
			color: '#78aa36',
			fillOpacity: 0.2,
			weight: 2,
			opacity: 1
		});
		const layers = provider.map.layers;
		// Only every route of the region at once, and its vehicles, go under the zones.
		expect(layers.slice(0, 3)).toEqual([
			provider.networkLayer,
			provider.networkVehicleLayer,
			provider.zoneLayer
		]);
		expect(layers.indexOf(provider.zoneLayer)).toBeLessThan(
			layers.indexOf(provider.routeCasingLayer)
		);
		expect(provider.zoneLayer.graphics).toContain(graphic);
	});

	test('orients the exterior ring clockwise and holes counter-clockwise', async () => {
		const provider = await initializedProvider();
		const counterClockwise = [
			[0, 0],
			[10, 0],
			[10, 10],
			[0, 10],
			[0, 0]
		];
		const hole = [
			[2, 2],
			[2, 4],
			[4, 4],
			[4, 2],
			[2, 2]
		];
		const graphic = provider.createPolygon(
			{ type: 'Polygon', coordinates: [counterClockwise, hole] },
			{ color: '#000000' }
		);
		expect(isClockwise(graphic.geometry.rings[0])).toBe(true);
		expect(isClockwise(graphic.geometry.rings[1])).toBe(false);
	});

	test('draws a halo graphic and removes it with the zone', async () => {
		const provider = await initializedProvider();
		const graphic = provider.createPolygon(geometry, {
			color: '#000000',
			halo: { weight: 6, opacity: 0.4 }
		});
		expect(provider.zoneLayer.graphics).toHaveLength(2);
		provider.removePolygon(graphic);
		expect(provider.zoneLayer.graphics).toHaveLength(0);
		expect(provider.polygons).toHaveLength(0);
	});

	test('setPolygonStyle replaces the symbol', async () => {
		const provider = await initializedProvider();
		const graphic = provider.createPolygon(geometry, { color: '#000000' });
		const before = graphic.symbol;
		provider.setPolygonStyle(graphic, { color: '#ff0000', weight: 4 });
		expect(graphic.symbol).not.toBe(before);
		expect(graphic.symbol.outline.width).toBe(4);
	});

	test('returns null for empty geometry', async () => {
		const provider = await initializedProvider();
		expect(provider.createPolygon({ type: 'Polygon', coordinates: [] })).toBeNull();
	});

	test('a click on an interactive zone calls onClick', async () => {
		const provider = await initializedProvider();
		const onClick = vi.fn();
		const graphic = provider.createPolygon(geometry, {
			color: '#000000',
			interactive: true,
			onClick
		});
		provider._handleHitTestResults([{ graphic }]);
		expect(onClick).toHaveBeenCalledTimes(1);
	});

	test('a non-interactive zone ignores clicks', async () => {
		const provider = await initializedProvider();
		const onClick = vi.fn();
		const graphic = provider.createPolygon(geometry, { color: '#000000', onClick });
		provider._handleHitTestResults([{ graphic }]);
		expect(onClick).not.toHaveBeenCalled();
	});

	test('a click is for a route searched for over a faded one on top of it', async () => {
		const provider = await initializedProvider();
		const faded = { _onClick: vi.fn(), _isFaded: true };
		const route = { _onClick: vi.fn(), _isFaded: false };
		provider._handleHitTestResults([{ graphic: faded }, { graphic: route }]);
		expect(route._onClick).toHaveBeenCalledTimes(1);
		expect(faded._onClick).not.toHaveBeenCalled();

		provider._handleHitTestResults([{ graphic: faded }]);
		expect(faded._onClick).toHaveBeenCalledTimes(1);
	});

	test('a click that closes the context menu opens no route', async () => {
		const provider = await initializedProvider();
		const route = { _onClick: vi.fn(), _isFaded: false };
		const close = vi.spyOn(provider, 'closeContextMenu');
		provider._handleHitTestResults([{ graphic: route }], { isClosingMenu: true });
		expect(close).toHaveBeenCalled();
		expect(route._onClick).not.toHaveBeenCalled();
	});

	test('the pointer shows that a route of the network can be picked', async () => {
		const provider = await initializedProvider();
		provider.networkLayer.removeAll = vi.fn();
		const graphic = { _onClick: vi.fn() };
		provider._networkLines.set('r1', graphic);
		provider.view.hitTest.mockResolvedValue({ results: [{ graphic }] });
		await provider._handlePointerMove({ x: 0, y: 0 });
		expect(provider.view.container.style.cursor).toBe('pointer');
		provider.clearNetwork();
		expect(provider.view.container.style.cursor).toBe('');
	});

	test('a right click, which opens the context menu, opens nothing else', async () => {
		const provider = await initializedProvider();
		const click = provider.view.on.mock.calls.find(([name]) => name === 'click')[1];
		await click({ x: 0, y: 0, button: 2 });
		expect(provider.view.hitTest).not.toHaveBeenCalled();
	});

	test('a stop hit wins over a zone hit', async () => {
		const provider = await initializedProvider();
		const onClick = vi.fn();
		const zone = provider.createPolygon(geometry, {
			color: '#000000',
			interactive: true,
			onClick
		});
		const stop = { id: 'stop-1', name: 'Stop', lat: 47.6, lon: -122.3 };
		provider.stopsMap.set(stop.id, stop);
		const openStop = vi.spyOn(provider, 'openStopMarker').mockImplementation(() => {});
		const stopGraphic = {
			layer: provider.routeStopLayer,
			attributes: { kind: 'route-stop', stopId: stop.id }
		};
		provider._handleHitTestResults([{ graphic: zone }, { graphic: stopGraphic }]);
		expect(openStop).toHaveBeenCalledWith(stop, null);
		expect(onClick).not.toHaveBeenCalled();
	});

	test('clearAllPolylines leaves polygons', async () => {
		const provider = await initializedProvider();
		provider.createPolygon(geometry, { color: '#000000' });
		provider.clearAllPolylines();
		expect(provider.polygons).toHaveLength(1);
		provider.clearAllPolygons();
		expect(provider.polygons).toHaveLength(0);
		expect(provider.zoneLayer.graphics).toHaveLength(0);
	});

	test('fitToBounds goes to the extent with the padding applied, then restores it', async () => {
		const provider = await initializedProvider();
		const previousPadding = { top: 5, right: 6, bottom: 7, left: 8 };
		provider.view.padding = previousPadding;
		const padding = { top: 10, right: 20, bottom: 300, left: 40 };
		let paddingDuringGoTo;
		provider.view.goTo.mockImplementation(async () => {
			paddingDuringGoTo = { ...provider.view.padding };
		});

		await provider.fitToBounds({ north: 48, south: 47, east: -122, west: -123 }, { padding });

		const [target] = provider.view.goTo.mock.calls[0];
		expect([target.xmin, target.ymin, target.xmax, target.ymax]).toEqual([-123, 47, -122, 48]);
		expect(paddingDuringGoTo).toEqual(padding);
		expect(provider.view.padding).toEqual(previousPadding);
	});

	test('fitToBounds restores padding when goTo fails', async () => {
		const provider = await initializedProvider();
		const previousPadding = { top: 5, right: 6, bottom: 7, left: 8 };
		provider.view.padding = previousPadding;
		provider.view.goTo.mockRejectedValue(new Error('interrupted'));
		await provider.fitToBounds({ north: 48, south: 47, east: -122, west: -123 }, { padding: 100 });
		expect(provider.view.padding).toEqual(previousPadding);
	});

	test('destroy clears polygons and the zone layer', async () => {
		const provider = await initializedProvider();
		provider.createPolygon(geometry, { color: '#000000' });
		provider.destroy();
		expect(provider.polygons).toHaveLength(0);
		expect(provider.zoneLayer).toBeNull();
	});
});
