/* eslint-disable no-restricted-syntax */
import { describe, test, expect, vi, beforeEach } from 'vitest';
import GoogleMapProvider from '$lib/Provider/GoogleMapProvider.svelte.js';
import { createVehicleIconSvg } from '$lib/MapHelpers/generateVehicleIcon';
import { nightModeStyles } from '$lib/googleMaps';
import { polylineArrowColor } from '$lib/colorUtils';
import { isClockwise } from '$lib/MapHelpers/zoneGeometry.js';
import { square } from '../fixtures/onDemand.js';
import { mount, unmount } from 'svelte';

vi.mock('$components/map/StopMarker.svelte', () => ({ default: {} }));
vi.mock('$components/map/PopupContent.svelte', () => ({ default: {} }));
vi.mock('$components/map/VehiclePopupContent.svelte', () => ({ default: {} }));
vi.mock('$components/map/ContextMenuPopup.svelte', () => ({ default: {} }));
vi.mock('$components/trip-planner/tripPlanPinMarker.svelte', () => ({ default: {} }));
vi.mock('$lib/MapHelpers/generateVehicleIcon', () => ({
	createVehicleIconSvg: vi.fn(() => '<svg></svg>'),
	iconHeight: 40,
	iconWidth: 40
}));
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

	test.each([
		['removeVehicleMarker', (provider, marker) => provider.removeVehicleMarker(marker)],
		['clearVehicleMarkers', (provider) => provider.clearVehicleMarkers()]
	])('%s unmounts an open vehicle popup', (_name, remove) => {
		const marker = addVehicle();
		marker.listeners.click();
		const mounted = marker.popupComponent;
		expect(mounted).not.toBeNull();

		remove(provider, marker);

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
		createVehicleIconSvg.mockClear();
	});

	test('passes the route color to the icon for a predicted vehicle', () => {
		provider.addVehicleMarker(
			{ position: { lat: 47.6, lon: -122.3 }, predicted: true, orientation: 90 },
			{ tripHeadsign: 'Northgate' },
			3,
			false,
			'#0a4ea2'
		);
		expect(createVehicleIconSvg).toHaveBeenCalledWith(90, '#0a4ea2', 3, false, false);
	});

	test('gray override still wins for a non-predicted vehicle', () => {
		provider.addVehicleMarker(
			{ position: { lat: 47.6, lon: -122.3 }, predicted: false, orientation: 90 },
			{ tripHeadsign: 'Northgate' },
			3,
			false,
			'#0a4ea2'
		);
		expect(createVehicleIconSvg).toHaveBeenCalledWith(90, '#808080', 3, false, false);
	});

	test('null route color falls back to the icon default (no null paint)', () => {
		provider.addVehicleMarker(
			{ position: { lat: 47.6, lon: -122.3 }, predicted: true, orientation: 90 },
			{ tripHeadsign: 'Northgate' },
			3,
			false,
			null
		);
		expect(createVehicleIconSvg).toHaveBeenCalledWith(90, undefined, 3, false, false);
	});

	test('passes the current dark-map state to the icon', () => {
		provider._darkTheme = true;
		provider.addVehicleMarker(
			{ position: { lat: 47.6, lon: -122.3 }, predicted: true, orientation: 90 },
			{ tripHeadsign: 'Northgate' },
			3
		);
		expect(createVehicleIconSvg).toHaveBeenCalledWith(90, undefined, 3, false, true);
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
			getDiv: vi.fn(() => ({ offsetHeight: 800 }))
		};
	}

	test('centers on the raw coordinates when no offset is given', () => {
		provider.map = makeMap();

		provider.flyTo(47.6, -122.3, 16);

		expect(provider.map.setCenter).toHaveBeenCalledWith({ lat: 47.6, lng: -122.3 });
		expect(provider.map.panBy).not.toHaveBeenCalled();
	});

	test('offsetY pans the map down by a fraction of the map height', () => {
		provider.map = makeMap();

		provider.flyTo(47.6, -122.3, 16, { offsetY: 0.25 });

		expect(provider.map.setCenter).toHaveBeenCalledWith({ lat: 47.6, lng: -122.3 });
		// 800px map * 0.25 = 200px southward pan → marker rises to ~25% from the top.
		expect(provider.map.panBy).toHaveBeenCalledWith(0, 200);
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
			'muted',
			null
		);

		expect(a.props.emphasis).toBe('routeDot');
		expect(a.props.dotColor).toBe('#b02a37');
		expect(b.props.emphasis).toBe('muted');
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
			'muted',
			'stop_sel'
		);

		expect(selected.props.emphasis).toBe('full');
	});

	// Defensive: markersMap entries are expected to always carry a reactive
	// props object; skip gracefully rather than throw if that ever changes.
	test('skips markers with no props', () => {
		const provider = providerWithMarkers([['stop_a', { noProps: true }]]);
		expect(() => provider.setStopEmphasis(new Map(), 'muted', null)).not.toThrow();
	});

	test('resetStopEmphasis returns every marker to full', () => {
		const a = { props: { emphasis: 'muted', dotColor: '#b02a37' } };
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
			'muted',
			null
		);

		expect(markerObj.props.emphasis).toBe('routeDot');
		expect(markerObj.props.dotColor).toBe('#b02a37');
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

	test('refreshes the rendered vehicle SVG in both theme directions', async () => {
		const provider = makeProvider();
		provider.map = { setOptions: vi.fn() };
		setupGoogleMaps(makeGoogleMarkerMock());
		const marker = {
			vehicleIconOptions: {
				orientation: 90,
				color: '#dddddd',
				routeType: 3,
				isHighlighted: true
			},
			setIcon: vi.fn()
		};
		provider.vehicleMarkers = [marker];

		const actual = await vi.importActual('$lib/MapHelpers/generateVehicleIcon');
		createVehicleIconSvg.mockImplementation(actual.createVehicleIconSvg);
		try {
			for (const theme of ['dark', 'light']) {
				provider.setTheme(theme);
				const url = marker.setIcon.mock.calls.at(-1)[0].url;
				const svg = new DOMParser().parseFromString(
					decodeURIComponent(url.split(',')[1]),
					'image/svg+xml'
				);
				expect(svg.querySelector('circle[r="13"]').getAttribute('fill')).toBe('#000000');
				expect(svg.querySelector('circle[r="16"]').getAttribute('fill')).toBe(
					theme === 'dark' ? '#ffffff' : '#000000'
				);
				expect(svg.querySelector('filter')).not.toBeNull();
			}
		} finally {
			createVehicleIconSvg.mockImplementation(() => '<svg></svg>');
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

		// GPS tracking methods
		this.setPath = vi.fn((nextPath) => {
			this.options.path = nextPath;
		});

		this.setOptions = vi.fn((nextOptions) => Object.assign(this.options, nextOptions));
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
describe('user tracking polyline', () => {
	let provider;
	let PolylineMock;

	const points = [
		{ lat: 47.6, lng: -122.3 },
		{ lat: 47.61, lng: -122.31 }
	];

	beforeEach(() => {
		({ PolylineMock } = setupGoogleMapsForPolylines());

		provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = {};
	});

	test('creates a tracking polyline', () => {
		const line = provider.createUserTrackingPolyline(points);

		expect(PolylineMock).toHaveBeenCalledOnce();
		expect(line.options.path).toEqual(points);
		expect(line.options.map).toBe(provider.map);
		expect(provider.userTrackingPolyline).toBe(line);
		expect(provider.polylines).toHaveLength(0);
	});

	test('updates the existing tracking polyline', () => {
		const line = provider.createUserTrackingPolyline(points);
		const nextPoints = [...points, { lat: 47.62, lng: -122.32 }];

		provider.updateUserTrackingPolyline(nextPoints);

		expect(line.setPath).toHaveBeenCalledWith(nextPoints);
		expect(PolylineMock).toHaveBeenCalledOnce();
	});

	test('reuses existing polyline when create is called again', () => {
		const line = provider.createUserTrackingPolyline(points);
		const nextPoints = [...points, { lat: 47.62, lng: -122.32 }];

		expect(provider.createUserTrackingPolyline(nextPoints)).toBe(line);
		expect(line.setPath).toHaveBeenCalledWith(nextPoints);
		expect(PolylineMock).toHaveBeenCalledOnce();
	});

	test('updates existing tracking segments when the theme changes', () => {
		vi.spyOn(provider, '_applyStyles').mockImplementation(() => {});
		vi.spyOn(provider, '_refreshVehicleMarkerIcons').mockImplementation(() => {});

		provider.createUserTrackingPolyline([
			points,
			[
				{ lat: 47.62, lng: -122.32 },
				{ lat: 47.63, lng: -122.33 }
			]
		]);

		provider.setTheme('dark');
		provider.userTrackingPolylines.forEach((line) => {
			expect(line.setOptions).toHaveBeenCalledWith({ strokeColor: '#60A5FA' });
		});

		provider.setTheme('light');
		provider.userTrackingPolylines.forEach((line) => {
			expect(line.setOptions).toHaveBeenLastCalledWith({ strokeColor: '#007BFF' });
		});
	});

	test('removes the tracking polyline', () => {
		const line = provider.createUserTrackingPolyline(points);

		provider.removeUserTrackingPolyline();

		expect(line.setMap).toHaveBeenCalledWith(null);
		expect(provider.userTrackingPolyline).toBeNull();
	});
	test('creates separate polylines for independent tracking segments', () => {
		const firstSegment = points;
		const secondSegment = [
			{ lat: 47.62, lng: -122.32 },
			{ lat: 47.63, lng: -122.33 }
		];

		provider.createUserTrackingPolyline([firstSegment, secondSegment]);

		expect(PolylineMock).toHaveBeenCalledTimes(2);
		expect(PolylineMock.mock.calls[0][0].path).toEqual(firstSegment);
		expect(PolylineMock.mock.calls[1][0].path).toEqual(secondSegment);
		expect(provider.userTrackingPolylines).toHaveLength(2);
		expect(provider.userTrackingPolyline).toBe(provider.userTrackingPolylines[0]);
	});

	test('updates existing independent tracking segments', () => {
		const firstSegment = points;
		const secondSegment = [
			{ lat: 47.62, lng: -122.32 },
			{ lat: 47.63, lng: -122.33 }
		];

		provider.createUserTrackingPolyline([firstSegment, secondSegment]);

		const updatedFirstSegment = [...firstSegment, { lat: 47.61, lng: -122.31 }];
		const updatedSecondSegment = [...secondSegment, { lat: 47.64, lng: -122.34 }];

		provider.updateUserTrackingPolyline([updatedFirstSegment, updatedSecondSegment]);

		expect(provider.userTrackingPolylines[0].setPath).toHaveBeenCalledWith(updatedFirstSegment);
		expect(provider.userTrackingPolylines[1].setPath).toHaveBeenCalledWith(updatedSecondSegment);
		expect(PolylineMock).toHaveBeenCalledTimes(2);
	});

	test('removes all independent tracking polylines', () => {
		provider.createUserTrackingPolyline([
			points,
			[
				{ lat: 47.62, lng: -122.32 },
				{ lat: 47.63, lng: -122.33 }
			]
		]);

		const lines = [...provider.userTrackingPolylines];

		provider.removeUserTrackingPolyline();

		expect(lines).toHaveLength(2);
		lines.forEach((line) => {
			expect(line.setMap).toHaveBeenCalledWith(null);
		});
		expect(provider.userTrackingPolylines).toEqual([]);
		expect(provider.userTrackingPolyline).toBeNull();
	});

	test('rejects fewer than two points', () => {
		expect(provider.createUserTrackingPolyline([points[0]])).toBeNull();
		expect(PolylineMock).not.toHaveBeenCalled();
	});

	test('does not add tracking line to transit polylines', () => {
		provider.createUserTrackingPolyline(points);

		expect(provider.polylines).toHaveLength(0);
	});
});
describe('createPolyline casing', () => {
	function makeProvider() {
		const provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = {};
		return provider;
	}

	test('draws a wider white casing under the colored stroke', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		const line = await provider.createPolyline('encoded', {
			color: '#b02a37',
			casing: true,
			weight: 5
		});

		expect(line._casing).toBeTruthy();
		expect(line._casing.options.strokeColor).toBe('#ffffff');
		expect(line._casing.options.strokeWeight).toBeGreaterThan(line.options.strokeWeight);
	});

	test('gives the polyline and its casing the zIndex layer it was asked for', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		const line = await provider.createPolyline('encoded', {
			color: '#b02a37',
			casing: true,
			pane: 'obaRoute',
			casingPane: 'obaRouteCasing'
		});

		expect(line.options.zIndex).toBe(20);
		expect(line._casing.options.zIndex).toBe(10);
	});

	// A casing always gets an explicit zIndex, even with no pane (falls back to
	// ROUTE_LAYER_Z_INDEX[CASING]). Without a matching explicit zIndex on the
	// line, Google has no documented default for PolylineOptions.zIndex, so the
	// casing's explicit 10 would beat the line's unset zIndex and paint the
	// white casing on top of the colored route.
	test('keeps the colored line above its casing when no pane is given', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		const line = await provider.createPolyline('encoded', {
			color: '#b02a37',
			casing: true
		});

		expect(line.options.zIndex).not.toBeUndefined();
		expect(line.options.zIndex).toBeGreaterThan(line._casing.options.zIndex);
	});

	test('keeps the colored line above its casing when an explicit pane is given', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		const line = await provider.createPolyline('encoded', {
			color: '#b02a37',
			casing: true,
			pane: 'obaRoute',
			casingPane: 'obaRouteCasing'
		});

		expect(line.options.zIndex).toBeGreaterThan(line._casing.options.zIndex);
	});

	// The casing must stay out of this.polylines or fitToPolylines,
	// getPolylinesCount, and _getRoutePaths all double-count it.
	test('does not track the casing in this.polylines', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		await provider.createPolyline('encoded', { color: '#b02a37', casing: true });

		expect(provider.getPolylinesCount()).toBe(1);
	});

	test('removes the casing with its polyline', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		const line = await provider.createPolyline('encoded', { color: '#b02a37', casing: true });
		const casing = line._casing;

		await provider.removePolyline(line);

		expect(casing.setMap).toHaveBeenCalledWith(null);
	});

	test('clearAllPolylines removes casings too', async () => {
		setupGoogleMapsForPolylines();
		const provider = makeProvider();

		const line = await provider.createPolyline('encoded', { color: '#b02a37', casing: true });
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

		expect(line.setOptions).toHaveBeenCalledWith({ zIndex: 30 });
		expect(line.options.zIndex).toBe(30);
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
		expect(zIndex).toBeLessThan(10);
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
