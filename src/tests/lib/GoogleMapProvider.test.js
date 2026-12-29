/* eslint-disable no-restricted-syntax */
import { describe, test, expect, vi, beforeEach } from 'vitest';
import GoogleMapProvider from '$lib/Provider/GoogleMapProvider.svelte.js';
import ZoomControl from '$components/map/ZoomControl.svelte';
import { vehicleIconUrl } from '$lib/MapHelpers/vehicleIcon';
import { createMap, nightModeStyles } from '$lib/googleMaps';
import { polylineArrowColor } from '$lib/colorUtils';
import { isClockwise } from '$lib/MapHelpers/zoneGeometry.js';
import { square } from '../fixtures/onDemand.js';
import { mount, unmount } from 'svelte';

vi.mock('$components/map/StopMarker.svelte', () => ({ default: {} }));
vi.mock('$components/map/PopupContent.svelte', () => ({ default: {} }));
vi.mock('$components/map/VehicleCard.svelte', () => ({ default: {} }));
vi.mock('$components/map/ContextMenuPopup.svelte', () => ({ default: {} }));
vi.mock('$components/map/ZoomControl.svelte', () => ({ default: {} }));
vi.mock('$components/trip-planner/tripPlanPinMarker.svelte', () => ({ default: {} }));
vi.mock('$lib/MapHelpers/vehicleIcon', async (importOriginal) => {
	const actual = await importOriginal();
	return { ...actual, vehicleIconUrl: vi.fn(actual.vehicleIconUrl) };
});
vi.mock('$lib/MapHelpers/animateMarker', () => ({
	animateMarkerTo: vi.fn(),
	cancelMarkerAnimation: vi.fn()
}));
vi.mock('$lib/vehicleUtils', () => ({
	buildVehiclePopupData: vi.fn(() => ({}))
}));
vi.mock('svelte', async (importOriginal) => ({
	...(await importOriginal()),
	mount: vi.fn(() => ({ popup: true })),
	unmount: vi.fn()
}));

test('recolors a Google route and its arrows without replacing its geometry', () => {
	const provider = new GoogleMapProvider('test-key', vi.fn());
	global.google = { maps: { SymbolPath: { FORWARD_CLOSED_ARROW: 'arrow' } } };
	const icons = [
		{ icon: { path: 'arrow', scale: 2 }, repeat: '50px' },
		{ icon: { path: 'M 0,-1 0,1', scale: 5 }, repeat: '20px' }
	];
	const polyline = { get: vi.fn(() => icons), setOptions: vi.fn() };
	for (const color of ['#8099b3', '#003366']) {
		provider.setPolylineColor(polyline, color);
		expect(polyline.setOptions).toHaveBeenLastCalledWith({
			strokeColor: color,
			icons: [
				{
					...icons[0],
					icon: {
						...icons[0].icon,
						strokeColor: polylineArrowColor(color),
						fillColor: polylineArrowColor(color)
					}
				},
				{ ...icons[1], icon: { ...icons[1].icon, strokeColor: color, fillColor: color } }
			]
		});
	}
});
// nightModeStyles is the real implementation (not stubbed to []): the
// setBasemapDimmed/setTheme composition tests below need a genuinely
// non-empty base theme to prove _applyStyles actually merges theme + dim,
// rather than passing against an empty array regardless of composition.
vi.mock('$lib/googleMaps', async (importOriginal) => {
	const actual = await importOriginal();
	return {
		loadGoogleMapsLibrary: vi.fn(),
		createMap: vi.fn(),
		nightModeStyles: actual.nightModeStyles
	};
});
vi.mock('svelte', async (importOriginal) => {
	const actual = await importOriginal();
	return { ...actual, mount: vi.fn(), unmount: vi.fn() };
});

const STOP = { id: 'stop_1', name: 'Market & Main', lat: 47.6, lon: -122.3 };

function makeGoogleMarkerMock() {
	return vi.fn(function GoogleMarker(options) {
		this.options = options;
		this.listeners = {};
		this.addListener = vi.fn((event, handler) => {
			this.listeners[event] = handler;
		});
		this.setMap = vi.fn();
		this.setTitle = vi.fn();
		this.setIcon = vi.fn();
		this.setShape = vi.fn();
		this.setZIndex = vi.fn();
		this.getPosition = vi.fn(() => ({ lat: () => 47.6, lng: () => -122.3 }));
	});
}

function makeGoogleInfoWindowMock() {
	return vi.fn(function GoogleInfoWindow(options) {
		this.options = options;
		this.listeners = {};
		this.addListener = vi.fn((event, handler) => {
			this.listeners[event] = handler;
		});
		this.setContent = vi.fn();
		this.getContent = vi.fn();
		this.open = vi.fn();
		this.close = vi.fn();
	});
}

function setupGoogleMaps(MarkerMock) {
	global.google = {
		maps: {
			Marker: MarkerMock,
			InfoWindow: makeGoogleInfoWindowMock(),
			SymbolPath: { CIRCLE: 0 },
			Size: vi.fn(),
			Point: vi.fn()
		}
	};
}

describe('addStopRouteMarker — accessible name', () => {
	let provider;
	let MarkerMock;

	beforeEach(() => {
		MarkerMock = makeGoogleMarkerMock();
		setupGoogleMaps(MarkerMock);

		provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = {};
		vi.spyOn(provider, 'openStopMarker').mockImplementation(() => {});
	});

	test('sets title to stop name for screen reader and tooltip access', () => {
		provider.addStopRouteMarker(STOP);

		expect(MarkerMock).toHaveBeenCalledOnce();
		expect(MarkerMock.mock.calls[0][0]).toMatchObject({
			title: STOP.name,
			position: { lat: STOP.lat, lng: STOP.lon }
		});
	});
});

describe('removeVehicleMarker — marker tracking', () => {
	let provider;
	let MarkerMock;

	beforeEach(() => {
		MarkerMock = makeGoogleMarkerMock();
		setupGoogleMaps(MarkerMock);

		provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = {};

		mount.mockReset().mockReturnValue({ popup: true });
		unmount.mockReset();
	});

	function addVehicle() {
		return provider.addVehicleMarker(
			{
				position: { lat: 47.6, lon: -122.3 },
				predicted: true,
				orientation: 90
			},
			{ tripHeadsign: 'Northgate' },
			3
		);
	}

	test('removes the marker from vehicleMarkers after removal', () => {
		const marker = addVehicle();

		expect(provider.vehicleMarkers).toHaveLength(1);

		provider.removeVehicleMarker(marker);

		expect(marker.setMap).toHaveBeenCalledWith(null);
		expect(provider.vehicleMarkers).toHaveLength(0);
	});

	// The popup runs a timer while mounted, so a marker that never opens its
	// popup must not mount one, and removing a marker must tear down an open one.
	test('mounts the popup only while its info window is open', () => {
		const marker = addVehicle();
		expect(mount).not.toHaveBeenCalled();

		marker.listeners.click();
		expect(mount).toHaveBeenCalledOnce();
		expect(marker.infoWindow.setContent).toHaveBeenCalled();
		expect(marker.infoWindow.open).toHaveBeenCalled();

		const mounted = marker.popupComponent;
		marker.infoWindow.listeners.closeclick();
		expect(unmount).toHaveBeenCalledWith(mounted);
		expect(marker.popupComponent).toBeNull();
	});

	test('leaves a click and the pointer to the caller when it wants them', () => {
		const onSelect = vi.fn();
		const onPoint = vi.fn();
		const marker = provider.addVehicleMarker(
			{ position: { lat: 47.6, lon: -122.3 }, predicted: true },
			{},
			3,
			'normal',
			undefined,
			{ onSelect, onPoint }
		);
		marker.listeners.click();
		expect(onSelect).toHaveBeenCalledOnce();
		expect(mount).not.toHaveBeenCalled();
		marker.listeners.mouseover();
		marker.listeners.mouseout();
		expect(onPoint.mock.calls).toEqual([[true], [false]]);
	});

	test('shows one card at a time and says when each closes', () => {
		const [first, second] = [addVehicle(), addVehicle()];
		const onClose = vi.fn();
		provider.openVehiclePopup(first, { onClose });
		provider.openVehiclePopup(second);
		expect(first.popupComponent).toBeNull();
		expect(onClose).toHaveBeenCalledOnce();
		expect(second.popupComponent).not.toBeNull();
	});

	test.each([
		['removeVehicleMarker', (provider, marker) => provider.removeVehicleMarker(marker)],
		['clearVehicleMarkers', (provider) => provider.clearVehicleMarkers()]
	])('%s unmounts an open vehicle popup', (_name, remove) => {
		const marker = addVehicle();
		marker.listeners.click();
		const mounted = marker.popupComponent;
		expect(mounted).not.toBeNull();

		expect(provider.hasVehicleMarker(marker)).toBe(true);
		remove(provider, marker);

		expect(provider.hasVehicleMarker(marker)).toBe(false);
		expect(unmount).toHaveBeenCalledWith(mounted);
		expect(marker.popupComponent).toBeNull();
		expect(marker.infoWindow.close).toHaveBeenCalled();
	});

	test('does not unmount twice when a removed marker is cleared again', () => {
		const marker = addVehicle();
		marker.listeners.click();

		provider.removeVehicleMarker(marker);
		provider.clearVehicleMarkers();

		expect(unmount).toHaveBeenCalledOnce();
	});
});

describe('addVehicleMarker — route color', () => {
	let provider;

	beforeEach(() => {
		setupGoogleMaps(makeGoogleMarkerMock());
		provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = {};
		vehicleIconUrl.mockClear();
	});

	test('passes the route color to the icon for a predicted vehicle', () => {
		provider.addVehicleMarker(
			{ position: { lat: 47.6, lon: -122.3 }, predicted: true, orientation: 90 },
			{ tripHeadsign: 'Northgate' },
			3,
			'normal',
			'#0a4ea2'
		);
		expect(vehicleIconUrl).toHaveBeenCalledWith(
			{ orientation: 90, color: '#0a4ea2', routeType: 3, emphasis: 'normal', isStale: false },
			false
		);
	});

	test('gray override still wins for a non-predicted vehicle', () => {
		provider.addVehicleMarker(
			{ position: { lat: 47.6, lon: -122.3 }, predicted: false, orientation: 90 },
			{ tripHeadsign: 'Northgate' },
			3,
			'normal',
			'#0a4ea2'
		);
		expect(vehicleIconUrl).toHaveBeenCalledWith(
			{ orientation: 90, color: '#808080', routeType: 3, emphasis: 'normal', isStale: false },
			false
		);
	});

	test('null route color falls back to the icon default (no null paint)', () => {
		provider.addVehicleMarker(
			{ position: { lat: 47.6, lon: -122.3 }, predicted: true, orientation: 90 },
			{ tripHeadsign: 'Northgate' },
			3,
			'normal',
			null
		);
		expect(vehicleIconUrl).toHaveBeenCalledWith(
			{ orientation: 90, color: undefined, routeType: 3, emphasis: 'normal', isStale: false },
			false
		);
	});

	test('passes the current dark-map state to the icon', () => {
		provider._darkTheme = true;
		provider.addVehicleMarker(
			{ position: { lat: 47.6, lon: -122.3 }, predicted: true, orientation: 90 },
			{ tripHeadsign: 'Northgate' },
			3
		);
		expect(vehicleIconUrl).toHaveBeenCalledWith(
			{ orientation: 90, color: undefined, routeType: 3, emphasis: 'normal', isStale: false },
			true
		);
	});
});

describe('flyTo — vertical offset for the bottom sheet', () => {
	let provider;

	beforeEach(() => {
		provider = new GoogleMapProvider('test-key', vi.fn());
	});

	function makeMap() {
		return {
			setZoom: vi.fn(),
			setCenter: vi.fn(),
			panBy: vi.fn(),
			getDiv: vi.fn(() => ({ offsetWidth: 1000, offsetHeight: 800 }))
		};
	}

	test('centers on the raw coordinates when no offset is given', () => {
		provider.map = makeMap();

		provider.flyTo(47.6, -122.3, 16);

		expect(provider.map.setCenter).toHaveBeenCalledWith({ lat: 47.6, lng: -122.3 });
		expect(provider.map.panBy).not.toHaveBeenCalled();
	});

	test('does nothing when the map failed to start', () => {
		expect(() => provider.flyTo(47.6, -122.3, 16)).not.toThrow();
	});

	test('offsetY pans the map down by a fraction of the map height', () => {
		provider.map = makeMap();

		provider.flyTo(47.6, -122.3, 16, { offsetY: 0.25 });

		expect(provider.map.setCenter).toHaveBeenCalledWith({ lat: 47.6, lng: -122.3 });
		// 800px map * 0.25 = 200px southward pan → marker rises to ~25% from the top.
		expect(provider.map.panBy).toHaveBeenCalledWith(0, 200);
	});

	test('offsetX pans the map left by a fraction of the map width', () => {
		provider.map = makeMap();
		provider.flyTo(47.6, -122.3, 16, { offsetX: 0.2 });
		expect(provider.map.panBy).toHaveBeenCalledWith(-200, 0);
	});

	test('a stop no longer open loses its highlight', () => {
		const marker = { props: {} };
		provider.markersMap.set('stop_1', marker);
		provider.highlightMarker('stop_1');
		expect(marker.props.isHighlighted).toBe(true);
		provider.unHighlightMarker('stop_1');
		expect(marker.props.isHighlighted).toBe(false);
	});
});

describe('addUserLocationMarker — one marker, repositioned', () => {
	let provider;
	let MarkerMock;

	beforeEach(() => {
		MarkerMock = vi.fn(function GoogleMarker(options) {
			this.options = options;
			this.setMap = vi.fn();
			this.setPosition = vi.fn();
		});
		setupGoogleMaps(MarkerMock);
		provider = new GoogleMapProvider('key', vi.fn());
		provider.map = {};
	});

	test('creates the marker on the first call', () => {
		const marker = provider.addUserLocationMarker({ lat: 47.6, lng: -122.3 });

		expect(MarkerMock).toHaveBeenCalledOnce();
		expect(marker.options.position).toEqual({ lat: 47.6, lng: -122.3 });
		expect(provider.userLocationMarker).toBe(marker);
	});

	test('moves the existing marker instead of stacking a second one', () => {
		const first = provider.addUserLocationMarker({ lat: 47.6, lng: -122.3 });
		const second = provider.addUserLocationMarker({ lat: 47.5, lng: -122.4 });

		expect(MarkerMock).toHaveBeenCalledOnce();
		expect(second).toBe(first);
		expect(first.setPosition).toHaveBeenCalledWith({ lat: 47.5, lng: -122.4 });
	});

	test('removeUserLocationMarker detaches the marker and clears the reference', () => {
		const marker = provider.addUserLocationMarker({ lat: 47.6, lng: -122.3 });

		provider.removeUserLocationMarker();

		expect(marker.setMap).toHaveBeenCalledWith(null);
		expect(provider.userLocationMarker).toBeNull();
	});

	test('removeUserLocationMarker is a no-op when no marker exists', () => {
		expect(() => provider.removeUserLocationMarker()).not.toThrow();
	});
});

describe('stop emphasis', () => {
	function providerWithMarkers(entries) {
		const provider = new GoogleMapProvider('test-key', vi.fn());
		provider.markersMap = new Map(entries);
		return provider;
	}

	test('applies per-stop emphasis and the default to everything else', () => {
		const a = { props: { emphasis: 'full', dotColor: null } };
		const b = { props: { emphasis: 'full', dotColor: null } };
		const provider = providerWithMarkers([
			['stop_a', a],
			['stop_b', b]
		]);

		provider.setStopEmphasis(
			new Map([['stop_a', { emphasis: 'routeDot', dotColor: '#b02a37' }]]),
			'hidden',
			null
		);

		expect(a.props.emphasis).toBe('routeDot');
		expect(a.props.dotColor).toBe('#b02a37');
		expect(b.props.emphasis).toBe('hidden');
		expect(b.props.dotColor).toBeNull();
	});

	// The selected stop is served by the drawn trips, so it is always in the
	// ring-dot map. Forcing 'full' here keeps the invariant in one place rather
	// than at every call site.
	test('forces the selected stop to full even when it is in the ring-dot map', () => {
		const selected = { props: { emphasis: 'full', dotColor: null } };
		const provider = providerWithMarkers([['stop_sel', selected]]);

		provider.setStopEmphasis(
			new Map([['stop_sel', { emphasis: 'routeDot', dotColor: '#b02a37' }]]),
			'hidden',
			'stop_sel'
		);

		expect(selected.props.emphasis).toBe('full');
	});

	// Defensive: markersMap entries are expected to always carry a reactive
	// props object; skip gracefully rather than throw if that ever changes.
	test('skips markers with no props', () => {
		const provider = providerWithMarkers([['stop_a', { noProps: true }]]);
		expect(() => provider.setStopEmphasis(new Map(), 'hidden', null)).not.toThrow();
	});

	test('resetStopEmphasis returns every marker to full', () => {
		const a = { props: { emphasis: 'hidden', dotColor: '#b02a37' } };
		const provider = providerWithMarkers([['stop_a', a]]);
		provider.resetStopEmphasis();
		expect(a.props.emphasis).toBe('full');
		expect(a.props.dotColor).toBeNull();
	});
});

describe('addStopRouteMarker — does not clobber an existing stop-emphasis handle', () => {
	let provider;

	beforeEach(() => {
		global.google = {
			maps: {
				Marker: makeGoogleMarkerMock(),
				InfoWindow: makeGoogleInfoWindowMock(),
				OverlayView: vi.fn(function OverlayView() {
					this.setMap = vi.fn();
					this.getPanes = vi.fn(() => ({
						overlayMouseTarget: document.createElement('div')
					}));
				}),
				SymbolPath: { CIRCLE: 0 },
				Size: vi.fn(),
				Point: vi.fn()
			}
		};

		provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = { getZoom: vi.fn(() => 10) };
	});

	// addMarker's StopMarker handle (with its reactive `props`) is what
	// setStopEmphasis/highlightMarker/etc. mutate. If addStopRouteMarker
	// overwrites that markersMap entry with a bare google.maps.Marker (no
	// props), emphasis silently becomes a no-op for that stop.
	test('a stop already tracked via addMarker keeps its emphasis handle after its route is drawn', () => {
		const markerObj = provider.addMarker({
			stop: STOP,
			position: { lat: STOP.lat, lng: STOP.lon }
		});

		provider.addStopRouteMarker(STOP);

		provider.setStopEmphasis(
			new Map([[STOP.id, { emphasis: 'routeDot', dotColor: '#b02a37' }]]),
			'hidden',
			null
		);

		expect(markerObj.props.emphasis).toBe('routeDot');
		expect(markerObj.props.dotColor).toBe('#b02a37');
	});

	test.each(['removeMarker', 'clearAllStopMarkers'])('%s unmounts the stop it drew', (method) => {
		const component = {};
		mount.mockReturnValueOnce(component);
		unmount.mockClear();
		const markerObj = provider.addMarker({
			stop: STOP,
			position: { lat: STOP.lat, lng: STOP.lon }
		});

		provider[method](markerObj);

		expect(unmount).toHaveBeenCalledOnce();
		expect(unmount).toHaveBeenCalledWith(component);
		expect(provider.hasMarker(STOP.id)).toBe(false);
	});
});

describe('setBasemapDimmed / setTheme composition', () => {
	function makeProvider() {
		const provider = new GoogleMapProvider('test-key', vi.fn());
		return provider;
	}

	test('setBasemapDimmed applies a desaturating style', () => {
		const provider = makeProvider();
		const setOptions = vi.fn();
		provider.map = { setOptions };

		provider.setBasemapDimmed(true);

		const styles = setOptions.mock.calls.at(-1)[0].styles;
		expect(styles.some((s) => s.stylers?.some((v) => 'saturation' in v))).toBe(true);
	});

	test('setBasemapDimmed(false) clears the dim style', () => {
		const provider = makeProvider();
		const setOptions = vi.fn();
		provider.map = { setOptions };

		provider.setBasemapDimmed(true);
		provider.setBasemapDimmed(false);

		const styles = setOptions.mock.calls.at(-1)[0].styles;
		expect(styles).toBeNull();
	});

	// Parity with OSM's `if (!browser || !this.map) return;` guard. The provider
	// is constructed with this.map = null, and MapView.initMap swallows init
	// failures in a try/catch, so a Google map that failed to initialize must
	// no-op here rather than throw on this.map.setOptions.
	test('no-ops when the map has not been initialized', () => {
		const provider = makeProvider();
		expect(provider.map).toBeNull();

		// Both callers pass through _applyStyles, whose null-map guard must keep
		// either one from dereferencing this.map.setOptions after a failed init.
		expect(() => provider.setBasemapDimmed(true)).not.toThrow();
		expect(() => provider.setTheme('dark')).not.toThrow();
	});

	// Google replaces the whole `styles` array on setOptions, so theme and dim
	// must be composed together — otherwise a theme toggle silently drops the dim.
	// nightModeStyles() is the real (non-empty) implementation here, so this only
	// passes if _applyStyles genuinely concatenates theme + dim, not just if a
	// lone dim entry happens to satisfy a loose "some styler has saturation"
	// check against an empty base.
	test('a theme change preserves the basemap dim', () => {
		const provider = makeProvider();
		const setOptions = vi.fn();
		provider.map = { setOptions };

		provider.setBasemapDimmed(true);
		provider.setTheme('dark');

		const lastStyles = setOptions.mock.calls.at(-1)[0].styles;
		const base = nightModeStyles();
		expect(base.length).toBeGreaterThan(0);
		expect(lastStyles).toHaveLength(base.length + 1);
		expect(lastStyles.slice(0, base.length)).toEqual(base);
		expect(lastStyles.at(-1).stylers.some((v) => 'saturation' in v)).toBe(true);
	});

	// Distinct from the test above: theme applied first, dim toggled after.
	// Before nightModeStyles() was de-stubbed this was byte-identical to
	// 'setBasemapDimmed applies a desaturating style' (empty base both times) and
	// asserted nothing about composition; with a real base it now genuinely
	// checks that toggling the dim doesn't drop the theme's entries.
	test('a dim toggle preserves the current theme', () => {
		const provider = makeProvider();
		const setOptions = vi.fn();
		provider.map = { setOptions };

		provider.setTheme('dark');
		setOptions.mockClear();
		provider.setBasemapDimmed(true);

		const lastStyles = setOptions.mock.calls.at(-1)[0].styles;
		const base = nightModeStyles();
		expect(base.length).toBeGreaterThan(0);
		expect(lastStyles).toHaveLength(base.length + 1);
		expect(lastStyles.slice(0, base.length)).toEqual(base);
		expect(lastStyles.at(-1).stylers.some((v) => 'saturation' in v)).toBe(true);
	});

	test('dims toward the theme: lighter on a light map, darker on a dark one', () => {
		const provider = makeProvider();
		const setOptions = vi.fn();
		provider.map = { setOptions };
		const dimLightness = () =>
			setOptions.mock.lastCall[0].styles.at(-1).stylers.find((v) => 'lightness' in v).lightness;

		provider.setBasemapDimmed(true);
		expect(dimLightness()).toBeGreaterThan(0);
		provider.setTheme('dark');
		expect(dimLightness()).toBeLessThan(0);
	});

	test('refreshes the rendered vehicle SVG in both theme directions', async () => {
		const provider = makeProvider();
		provider.map = { setOptions: vi.fn() };
		setupGoogleMaps(makeGoogleMarkerMock());
		const marker = {
			vehicleIconOptions: {
				orientation: 90,
				color: '#dddddd',
				routeType: 3,
				emphasis: 'selected'
			},
			setIcon: vi.fn(),
			setShape: vi.fn()
		};
		provider.vehicleMarkers = [marker];

		for (const theme of ['dark', 'light']) {
			provider.setTheme(theme);
			const url = marker.setIcon.mock.calls.at(-1)[0].url;
			const svg = new DOMParser().parseFromString(
				decodeURIComponent(url.split(',')[1]),
				'image/svg+xml'
			);
			expect(svg.querySelector('#ground stop').getAttribute('stop-color')).toBe(
				theme === 'dark' ? '#1d2125' : '#f2f3f0'
			);
		}
	});
});

// Shared by both the createPolyline and setPolylineLayer suites below, since
// setPolylineLayer's tests also need to createPolyline() first to have
// something to re-pane.
function setupGoogleMapsForPolylines() {
	const PolylineMock = vi.fn(function GooglePolyline(options) {
		this.options = options;
		this.setMap = vi.fn();
		this.setOptions = vi.fn((nextOptions) => Object.assign(this.options, nextOptions));
		this.get = (key) => this.options[key];
	});
	global.google = {
		maps: {
			geometry: {
				encoding: {
					decodePath: vi.fn(() => [
						{ lat: () => 47.6, lng: () => -122.3 },
						{ lat: () => 47.61, lng: () => -122.31 }
					])
				}
			},
			importLibrary: vi.fn(async () => {}),
			Polyline: PolylineMock,
			SymbolPath: { FORWARD_CLOSED_ARROW: 1 }
		}
	};
	return { PolylineMock };
}

describe('zoom control', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	test('mounts above the attribution bar and unmounts once on destroy', () => {
		const component = {};
		mount.mockReturnValueOnce(component);
		const div = document.createElement('div');
		const provider = new GoogleMapProvider('key', vi.fn());
		provider.map = { getDiv: () => div };

		provider.addZoomControl();

		expect(div.children).toHaveLength(1);
		expect(mount).toHaveBeenCalledWith(ZoomControl, {
			target: div.children[0],
			props: { mapProvider: provider }
		});

		provider.destroy();
		provider.destroy();

		expect(unmount).toHaveBeenCalledOnce();
		expect(unmount).toHaveBeenCalledWith(component);
	});

	test('leaves zooming unrestricted until Google has loaded the map type', () => {
		const provider = new GoogleMapProvider('key', vi.fn());
		provider.map = { getMapTypeId: () => undefined, mapTypes: { get: () => undefined } };

		expect(provider.getMinZoom()).toBe(0);
		expect(provider.getMaxZoom()).toBe(Infinity);
	});

	test('reports a change once Google has loaded the map type', () => {
		const listeners = new Map();
		const provider = new GoogleMapProvider('key', vi.fn());
		provider.map = {
			addListener: (event, handler) => {
				listeners.set(event, handler);
				return { remove: () => listeners.delete(event) };
			}
		};
		const callback = vi.fn();

		const stop = provider.onZoomChange(callback);
		listeners.get('projection_changed')();
		expect(callback).toHaveBeenCalledOnce();

		stop();
		expect(listeners.size).toBe(0);
	});
});

describe('initMap', () => {
	const options = { lat: 47.6, lng: -122.3 };

	function makeMap() {
		return {
			addListener: vi.fn(),
			setOptions: vi.fn(),
			getDiv: () => document.createElement('div')
		};
	}

	beforeEach(() => {
		vi.clearAllMocks();
		global.google = {
			maps: {
				importLibrary: vi.fn(async () => {})
			}
		};
	});

	test('mounts nothing when destroyed while the map is loading', async () => {
		const { promise, resolve } = Promise.withResolvers();
		createMap.mockReturnValueOnce(promise);
		const provider = new GoogleMapProvider('key', vi.fn());

		const initialized = provider.initMap(document.createElement('div'), options);
		await vi.waitFor(() => expect(createMap).toHaveBeenCalled());
		provider.destroy();
		resolve(makeMap());
		await initialized;

		expect(provider.map).toBeNull();
		expect(mount).not.toHaveBeenCalled();
	});

	test('stops quietly when destroyed while the geometry library is loading', async () => {
		const { promise, resolve } = Promise.withResolvers();
		createMap.mockResolvedValueOnce(makeMap());
		google.maps.importLibrary.mockReturnValueOnce(promise);
		const provider = new GoogleMapProvider('key', vi.fn());

		const initialized = provider.initMap(document.createElement('div'), options);
		await vi.waitFor(() => expect(google.maps.importLibrary).toHaveBeenCalled());
		provider.destroy();
		resolve();

		await expect(initialized).resolves.toBeUndefined();
	});
});

describe('createPolyline casing', () => {
	function makeProvider() {
		const provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = {};
		return provider;
	}

	test('draws a wider, darker casing under the colored stroke, below every line', () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		const line = provider.createPolyline('encoded', {
			color: '#b02a37',
			lane: true,
			weight: 6,
			pane: 'obaRoute'
		});

		expect(line._casing.options.strokeColor).not.toBe(line.options.strokeColor);
		expect(line._casing.options.strokeWeight).toBeGreaterThan(line.options.strokeWeight);
		expect(line.options.zIndex).toBe(200);
		expect(line._casing.options.zIndex).toBe(100);
	});

	test('reports the pointer coming onto a line and leaving it', () => {
		const { PolylineMock } = setupGoogleMapsForPolylines();
		const listeners = {};
		PolylineMock.prototype.addListener = (event, listener) => (listeners[event] = listener);
		const onPoint = vi.fn();
		makeProvider().createPolyline('encoded', { color: '#b02a37', lane: true, onPoint });
		listeners.mouseover();
		listeners.mouseout();
		expect(onPoint.mock.calls).toEqual([[true], [false]]);
	});

	// The casing must stay out of this.polylines or fitToPolylines,
	// getPolylinesCount, and _getRoutePaths all double-count it.
	test('does not track the casing in this.polylines', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		await provider.createPolyline('encoded', { color: '#b02a37', lane: true });

		expect(provider.getPolylinesCount()).toBe(1);
	});

	test('moves, widens, fades and recolors a lane, but vehicles keep to the true path', async () => {
		setupGoogleMapsForPolylines();
		const provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = {};
		const line = provider.createPolyline('encoded', {
			color: '#b02a37',
			lane: true,
			weight: 8
		});
		const truePath = [
			{ lat: 47.6, lng: -122.3 },
			{ lat: 47.61, lng: -122.31 }
		];
		expect(line.options.icons).toHaveLength(1);

		const path = [...truePath].reverse();
		provider.setLane(line, { path, weight: 9, opacity: 0.32 });
		expect(line.options).toMatchObject({ path, strokeWeight: 9, strokeOpacity: 0.32 });
		expect(line.options.icons[0].icon.strokeOpacity).toBe(0.32);
		expect(line._casing.options).toMatchObject({ path, strokeWeight: 11, strokeOpacity: 0.32 });
		expect(provider._getRoutePaths()).toEqual([truePath]);

		const casingBefore = line._casing.options.strokeColor;
		provider.setPolylineColor(line, '#ffee58');
		expect(line.options.strokeColor).toBe('#ffee58');
		expect(line.options.icons[0].icon.strokeColor).toBe('#1c1c1e');
		expect(line._casing.options.strokeColor).not.toBe(casingBefore);

		provider.setLane(line, { path, weight: 3, opacity: 1 });
		expect(line.options.icons).toEqual([]);
	});

	test('leaves a lane alone once it is cleared off the map', () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();
		const line = provider.createPolyline('encoded', { color: '#b02a37', lane: true });
		provider.clearAllPolylines();

		expect(() => provider.setLane(line, { path: [], weight: 6, opacity: 1 })).not.toThrow();
		expect(line.setOptions).not.toHaveBeenCalled();
	});

	test('stacks lines in the order given, below the promoted layer', () => {
		setupGoogleMapsForPolylines();
		const provider = new GoogleMapProvider('test-key', vi.fn());
		const lines = Array.from({ length: 14 }, () => ({ setOptions: vi.fn() }));
		provider.stackPolylines(lines);
		const order = lines.map((line) => line.setOptions.mock.lastCall[0].zIndex);
		expect(order[1]).toBeGreaterThan(order[0]);
		expect(order).toEqual([...order].sort((a, b) => a - b));
		expect(new Set(order).size).toBe(lines.length);
		expect(order.at(-1)).toBeLessThan(300);
	});

	test('keeps any number of lines under the opened route', () => {
		setupGoogleMapsForPolylines();
		const provider = new GoogleMapProvider('test-key', vi.fn());
		const lines = Array.from({ length: 150 }, () => ({ setOptions: vi.fn() }));
		provider.stackPolylines(lines);
		const order = lines.map((line) => line.setOptions.mock.lastCall[0].zIndex);
		expect(Math.max(...order)).toBeLessThan(300);
	});

	test('removes the casing with its polyline', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		const line = await provider.createPolyline('encoded', { color: '#b02a37', lane: true });
		const casing = line._casing;

		await provider.removePolyline(line);

		expect(casing.setMap).toHaveBeenCalledWith(null);
	});

	test('clearAllPolylines removes casings too', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		const line = await provider.createPolyline('encoded', { color: '#b02a37', lane: true });
		const casing = line._casing;

		provider.clearAllPolylines();

		expect(casing.setMap).toHaveBeenCalledWith(null);
	});
});

describe('setPolylineLayer', () => {
	function makeProvider() {
		const provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = {};
		return provider;
	}

	// Google orders polylines purely by zIndex, so — unlike OSM, which must
	// detach/reattach to change Leaflet panes — this is a single option update.
	test('sets the zIndex for the given pane', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();
		const line = await provider.createPolyline('encoded', {
			color: '#b02a37',
			pane: 'obaRoute'
		});

		provider.setPolylineLayer(line, 'obaRoutePromoted');

		expect(line.setOptions).toHaveBeenCalledWith({ zIndex: 300 });
		expect(line.options.zIndex).toBe(300);
	});

	test('is a no-op with no map', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();
		const line = await provider.createPolyline('encoded', { color: '#b02a37', pane: 'obaRoute' });
		provider.map = null;

		expect(() => provider.setPolylineLayer(line, 'obaRoutePromoted')).not.toThrow();
		expect(line.setOptions).not.toHaveBeenCalled();
	});

	test('is a no-op with no polyline', () => {
		const provider = makeProvider();
		expect(() => provider.setPolylineLayer(null, 'obaRoutePromoted')).not.toThrow();
	});
});

describe('fitToPolylines padding', () => {
	test('forwards an object padding to map.fitBounds unchanged', async () => {
		const fitBounds = vi.fn();
		const addListenerOnce = vi.fn((target, event, handler) => {
			if (event === 'idle') queueMicrotask(handler);
			return {};
		});
		const removeListener = vi.fn();
		global.google = {
			maps: {
				LatLngBounds: vi.fn(function Bounds() {
					this.extend = vi.fn();
					this.isEmpty = vi.fn(() => false);
				}),
				event: { addListenerOnce, removeListener }
			}
		};

		const provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = {
			fitBounds,
			getZoom: vi.fn(() => 14),
			setZoom: vi.fn()
		};
		provider.polylines = [
			{
				getPath: () => ({
					forEach: (fn) => fn({ lat: () => 47.6, lng: () => -122.3 })
				})
			}
		];

		const padding = { top: 10, right: 20, bottom: 300, left: 40 };
		await provider.fitToPolylines({ padding });

		expect(fitBounds).toHaveBeenCalledWith(expect.any(Object), padding);
	});
});

describe('polygons', () => {
	let provider;
	beforeEach(() => {
		global.google = {
			maps: {
				Polygon: vi.fn(function GooglePolygon(options) {
					this.options = options;
					this.setOptions = vi.fn();
					this.setMap = vi.fn();
					this.addListener = vi.fn();
				}),
				LatLngBounds: vi.fn(function GoogleLatLngBounds(sw, ne) {
					this.sw = sw;
					this.ne = ne;
				})
			}
		};
		provider = new GoogleMapProvider('key', vi.fn());
		provider.map = { fitBounds: vi.fn() };
	});
	const outer = square(-77.1, 38.8, -77.0, 38.9);
	// Wound opposite to square()'s counter-clockwise ring, as a GeoJSON hole is.
	const hole = square(-77.06, 38.84, -77.04, 38.86).coordinates[0].reverse();
	const geometry = { ...outer, coordinates: [...outer.coordinates, hole] };

	test('draws exterior and hole paths with opposite winding below the routes', () => {
		const polygon = provider.createPolygon(geometry, {
			color: '#78aa36',
			fillOpacity: 0.2,
			weight: 2,
			opacity: 1
		});
		const { paths, zIndex, clickable } = polygon.options;
		expect(paths).toHaveLength(2);
		const clockwise = (path) => isClockwise(path.map(({ lat, lng }) => [lng, lat]));
		expect(clockwise(paths[0])).not.toBe(clockwise(paths[1]));
		expect(zIndex).toBeLessThan(100);
		expect(clickable).toBe(false);
	});

	test('clearAllPolylines leaves polygons; clearAllPolygons removes them and halos', () => {
		const polygon = provider.createPolygon(geometry, {
			color: '#000000',
			halo: { weight: 10, opacity: 0.25 }
		});
		provider.clearAllPolylines();
		expect(polygon.setMap).not.toHaveBeenCalledWith(null);
		provider.clearAllPolygons();
		expect(polygon.setMap).toHaveBeenCalledWith(null);
		expect(polygon._halo.setMap).toHaveBeenCalledWith(null);
	});

	test('an interactive polygon registers its click handler', () => {
		const onClick = vi.fn();
		const polygon = provider.createPolygon(geometry, { color: '#000', interactive: true, onClick });
		expect(polygon.options.clickable).toBe(true);
		polygon.addListener.mock.calls[0][1]();
		expect(polygon.addListener).toHaveBeenCalledWith('click', expect.any(Function));
		expect(onClick).toHaveBeenCalled();
	});

	test('a non-interactive polygon registers no click listener', () => {
		const polygon = provider.createPolygon(geometry, { color: '#000', onClick: vi.fn() });
		expect(polygon.addListener).not.toHaveBeenCalled();
	});

	test('fitToBounds passes padding through', () => {
		provider.fitToBounds({ north: 38.9, south: 38.8, east: -77.0, west: -77.1 }, { padding: 40 });
		expect(provider.map.fitBounds).toHaveBeenCalledWith(expect.anything(), 40);
	});
});

describe('getBoundingBox', () => {
	test('returns null before the map has rendered its bounds', () => {
		const provider = new GoogleMapProvider('key', vi.fn());
		provider.map = { getBounds: () => undefined };
		expect(provider.getBoundingBox()).toBeNull();
	});

	test('returns null without a map', () => {
		expect(new GoogleMapProvider('key', vi.fn()).getBoundingBox()).toBeNull();
	});
});

test('looks for stops again when the map is resized, which leaves its center alone', () => {
	const provider = new GoogleMapProvider('test-key', vi.fn());
	const map = { addListener: vi.fn() };
	const onMove = vi.fn();
	provider.eventListeners(map, onMove);
	expect(map.addListener).toHaveBeenCalledWith('bounds_changed', onMove);
});

describe('a map that could not be loaded', () => {
	test('has no pins, stops or center, and leaves nothing on the page', () => {
		const provider = new GoogleMapProvider('test-key', vi.fn());
		const elementCount = document.body.childElementCount;

		expect(provider.addPinMarker({ lat: 47.6, lng: -122.3 }, 'From')).toBeNull();
		expect(() => provider.addStopRouteMarker(STOP)).not.toThrow();
		expect(provider.getCenter()).toBeNull();
		expect(document.body.childElementCount).toBe(elementCount);
	});
});
