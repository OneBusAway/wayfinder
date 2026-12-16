/* eslint-disable no-restricted-syntax */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import MapView from '$components/map/MapView.svelte';

vi.mock('$components/map/RouteMap.svelte', () => ({ default: () => null }));
let capturedLocationButtonProps = null;
vi.mock('$lib/LocationButton/LocationButton.svelte', () => ({
	default: function LocationButton(anchor, props) {
		capturedLocationButtonProps = props;
		return {};
	}
}));

// StopRoutesLayer is unit-tested on its own (its tests cover shape-fetch
// races, redraw signatures, vehicle polling). But MapView's own job is the
// wiring to it — which props reach it, and whether the routeStopIds binding it
// exposes is actually live — so unlike a bare stub, this mock captures the props
// (mirroring the MapContainer/SearchPane pattern in MapExperience.test.js).
// Assigning onto the captured props object exercises the same setter a real
// bind: would, letting a test drive the bindable props back into MapView.
let capturedStopRoutesLayerProps = null;
vi.mock('$components/map/StopRoutesLayer.svelte', () => ({
	default: function StopRoutesLayer(anchor, props) {
		capturedStopRoutesLayerProps = props;
		return {};
	}
}));

// Renderless; the real layer would fetch on-demand zones from the network.
vi.mock('$components/map/OnDemandZonesLayer.svelte', () => ({ default: () => null }));

// The global vitest-setup mock omits the region-center coords MapView reads at
// module init (see MapExperience.test.js for the same override).
let mapSource = 'osm';
vi.mock('$env/static/public', () => ({
	get PUBLIC_OBA_MAP_PROVIDER() {
		return mapSource;
	},
	PUBLIC_OBA_REGION_NAME: 'Test Region',
	PUBLIC_OBA_REGION_CENTER_LAT: '47.6',
	PUBLIC_OBA_REGION_CENTER_LNG: '-122.3'
}));

function makeProvider() {
	return {
		initMap: vi.fn().mockResolvedValue(undefined),
		eventListeners: vi.fn(),
		enableContextMenu: vi.fn(),
		getBoundingBox: vi.fn(() => ({ north: 1, south: 0, east: 1, west: 0 })),
		getCenter: vi.fn(() => ({ lat: 0, lng: 0 })),
		getZoom: vi.fn(() => 15),
		destroy: vi.fn(),
		map: { getZoom: () => 15 },
		hasMarker: vi.fn(() => false),
		addMarker: vi.fn(),
		clearAllStopMarkers: vi.fn(),
		setStopEmphasis: vi.fn(),
		setStopInteractivity: vi.fn(),
		resetStopEmphasis: vi.fn(),
		setBasemapDimmed: vi.fn(),
		setTheme: vi.fn()
	};
}

// Flushes the requestAnimationFrame callback batchAddMarkers defers marker
// creation into. A bare timer (setTimeout/vi.advanceTimersByTime) would be
// flushing the wrong queue — jsdom's rAF is real, not timer-backed here.
function flushRaf() {
	return new Promise((resolve) => requestAnimationFrame(resolve));
}

const ROUTE_C = { id: 'r_c', shortName: 'C Line', type: 3, tripId: 't_c', gtfsColor: 'b02a37' };
const ROUTE_COLORS = new Map([['r_c', { line: '#b02a37', badgeBg: 'b02a37', badgeFg: 'ffffff' }]]);

describe('location button placement', () => {
	afterEach(() => {
		mapSource = 'osm';
	});

	test.each([
		{ raised: true, source: 'arcgis' },
		{ raised: true, source: 'google' },
		{ raised: false, source: 'osm' },
		{ raised: false, source: 'OSM' }
	])('raised is $raised for $source', ({ raised, source }) => {
		mapSource = source;

		render(MapView, { props: { handleStopMarkerSelect: vi.fn() } });

		expect(Boolean(capturedLocationButtonProps.class)).toBe(raised);
	});
});

describe('stop loading', () => {
	test('wraps an out-of-range center longitude before requesting stops', async () => {
		const mapProvider = makeProvider();

		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ data: { list: [], references: { routes: [] } } })
		});

		render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider
			}
		});

		await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());

		mapProvider.getCenter.mockReturnValue({ lat: 47.6, lng: 200 });

		const debouncedLoadMarkers = mapProvider.eventListeners.mock.calls[0][1];
		debouncedLoadMarkers();

		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

		const requestUrl = new URL(fetch.mock.calls[1][0], 'http://localhost');
		expect(requestUrl.searchParams.get('lng')).toBe('-160');
	});
});

describe('MapView map mode', () => {
	beforeEach(() => {
		capturedStopRoutesLayerProps = null;
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ data: { list: [], references: { routes: [] } } })
		});
	});

	test.each([
		['zero latSpan', { north: 1, south: 1, east: 1, west: 0 }],
		['zero lngSpan', { north: 1, south: 0, east: 1, west: 1 }],
		['antimeridian viewport (east < west)', { north: 1, south: 0, west: 170, east: -170 }]
	])('still fetches stops for a %s', async (_description, boundingBox) => {
		const mapProvider = makeProvider();
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		render(MapView, {
			props: { handleStopMarkerSelect: vi.fn(), mapProvider }
		});

		await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
		await vi.waitFor(() => expect(mapProvider.eventListeners).toHaveBeenCalledOnce());
		mapProvider.getBoundingBox.mockReturnValue(boundingBox);

		const onViewportChange = mapProvider.eventListeners.mock.calls[0][1];
		onViewportChange();
		await new Promise((resolve) => setTimeout(resolve, 350));

		expect(fetch).toHaveBeenCalledTimes(2);
		expect(consoleError).not.toHaveBeenCalled();
		consoleError.mockRestore();
	});

	test('uses a positive lngSpan for an antimeridian viewport', async () => {
		const mapProvider = makeProvider();
		render(MapView, {
			props: { handleStopMarkerSelect: vi.fn(), mapProvider }
		});

		await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
		await vi.waitFor(() => expect(mapProvider.eventListeners).toHaveBeenCalledOnce());

		mapProvider.getBoundingBox.mockReturnValue({
			north: 1,
			south: 0,
			west: 170,
			east: -170
		});

		const onViewportChange = mapProvider.eventListeners.mock.calls[0][1];
		onViewportChange();

		await new Promise((resolve) => setTimeout(resolve, 350));

		const requestUrl = new URL(fetch.mock.calls[1][0], 'http://localhost');
		expect(requestUrl.searchParams.get('lngSpan')).toBe('20');
	});

	test('does not clear stop markers when a trip is expanded inside a stop selection', async () => {
		const mapProvider = makeProvider();
		render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider,
				stop: { id: 'stop_1', lat: 47.6, lon: -122.3 },
				selectedTrip: { tripId: 'trip_1' },
				isRouteSelected: true,
				showRouteMap: true
			}
		});
		await vi.waitFor(() => expect(mapProvider.initMap).toHaveBeenCalled());
		// Use tick() to deterministically flush pending reactive updates and effects,
		// ensuring the effect chain completes before the negative assertion.
		await tick();
		expect(mapProvider.clearAllStopMarkers).not.toHaveBeenCalled();
	});

	test('still clears stop markers for a route selection with no stop', async () => {
		const mapProvider = makeProvider();
		render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider,
				stop: null,
				selectedRoute: { id: 'route_1' },
				isRouteSelected: true
			}
		});
		await vi.waitFor(() => expect(mapProvider.clearAllStopMarkers).toHaveBeenCalled());
	});
});

describe('stop selection layer', () => {
	beforeEach(() => {
		capturedStopRoutesLayerProps = null;
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ data: { list: [], references: { routes: [] } } })
		});
	});

	test('tiers markers when routes are drawn: route stops ring, everything else muted', async () => {
		const mapProvider = makeProvider();
		render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider,
				stop: { id: 'stop_sel', lat: 47.6, lon: -122.3 },
				activeRoutes: [ROUTE_C],
				routeColors: ROUTE_COLORS
			}
		});

		await vi.waitFor(() => expect(mapProvider.setStopEmphasis).toHaveBeenCalled());
		const [, defaultEmphasis, selectedStopId] = mapProvider.setStopEmphasis.mock.calls.at(-1);
		expect(defaultEmphasis).toBe('muted');
		expect(selectedStopId).toBe('stop_sel');
	});

	test('does not tier or dim when there are no active routes', async () => {
		const mapProvider = makeProvider();
		render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider,
				stop: { id: 'stop_sel', lat: 47.6, lon: -122.3 },
				activeRoutes: [],
				routeColors: new Map()
			}
		});

		await vi.waitFor(() => expect(mapProvider.initMap).toHaveBeenCalled());
		expect(mapProvider.setStopEmphasis).not.toHaveBeenCalled();
		expect(mapProvider.setBasemapDimmed).not.toHaveBeenCalledWith(true);
	});

	// Finding 3: the else branch of the lifecycle effect (resetStopEmphasis +
	// setBasemapDimmed(false)) previously had nothing asserting it fires at all —
	// only tests proving it wasn't called on the *other* branch. Drive the actual
	// transition (routes drawn -> selection cleared) and assert the reset happens.
	test('resets emphasis and undims the basemap once the selection goes away', async () => {
		const mapProvider = makeProvider();
		const { rerender } = render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider,
				stop: { id: 'stop_sel', lat: 47.6, lon: -122.3 },
				activeRoutes: [ROUTE_C],
				routeColors: ROUTE_COLORS
			}
		});

		await vi.waitFor(() => expect(mapProvider.setBasemapDimmed).toHaveBeenCalledWith(true));
		expect(mapProvider.resetStopEmphasis).not.toHaveBeenCalled();

		await rerender({
			handleStopMarkerSelect: vi.fn(),
			mapProvider,
			stop: null,
			activeRoutes: [],
			routeColors: new Map()
		});

		await vi.waitFor(() => expect(mapProvider.resetStopEmphasis).toHaveBeenCalled());
		expect(mapProvider.setBasemapDimmed).toHaveBeenCalledWith(false);
	});
});

// MapView is the integration point between the stop selection and
// StopRoutesLayer. These tests exist to catch a broken bind: or a
// mis-wired prop, which a bare `() => null` stub can never surface.
describe('StopRoutesLayer integration', () => {
	beforeEach(() => {
		capturedStopRoutesLayerProps = null;
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ data: { list: [], references: { routes: [] } } })
		});
	});

	test('StopRoutesLayer receives the live map instance, activeRoutes, and routeColors', async () => {
		const mapProvider = makeProvider();
		render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider,
				stop: { id: 'stop_sel', lat: 47.6, lon: -122.3 },
				activeRoutes: [ROUTE_C],
				routeColors: ROUTE_COLORS
			}
		});

		await vi.waitFor(() => expect(capturedStopRoutesLayerProps).not.toBeNull());

		// MapView wraps the mapProvider prop in $state (mapInstance = mapProvider),
		// so the object StopRoutesLayer receives is Svelte's reactive proxy around
		// it, not the exact same object reference the test holds — toBe on the
		// container fails even though it's the live instance. Compare a method
		// reference instead: Svelte's state proxy forwards function properties
		// untouched, so this is only true if it's the same underlying instance.
		expect(capturedStopRoutesLayerProps.mapProvider.setStopEmphasis).toBe(
			mapProvider.setStopEmphasis
		);
		expect(capturedStopRoutesLayerProps.activeRoutes).toEqual([ROUTE_C]);
		expect(capturedStopRoutesLayerProps.routeColors).toBe(ROUTE_COLORS);
	});

	test.each([
		['the selected vehicle', { vehicleId: 'v1', frequency: { headway: 600 } }, 't1', 'v1'],
		['by trip alone before a vehicle is assigned', { vehicleId: '' }, 't1', ''],
		[
			'nothing for a headway row with no vehicle',
			{ vehicleId: '', frequency: { headway: 600 } },
			null,
			''
		]
	])('StopRoutesLayer highlights %s', async (_description, trip, tripId, vehicleId) => {
		render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider: makeProvider(),
				stop: { id: 'stop_sel', lat: 47.6, lon: -122.3 },
				activeRoutes: [ROUTE_C],
				routeColors: ROUTE_COLORS,
				selectedTrip: { tripId: 't1', ...trip }
			}
		});

		await vi.waitFor(() => expect(capturedStopRoutesLayerProps).not.toBeNull());

		expect(capturedStopRoutesLayerProps.highlightedTripId).toBe(tripId);
		expect(capturedStopRoutesLayerProps.highlightedVehicleId).toBe(vehicleId);
	});

	// The bindable that drives the whole ring-dot tier: routeStopIds flows out of
	// StopRoutesLayer, into emphasisByStopId, and back down through
	// setStopEmphasis. Assert the wire is live end to end, not merely present.
	test('the routeStopIds binding is live: setting it drives setStopEmphasis with the routeDot tier', async () => {
		const mapProvider = makeProvider();
		render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider,
				stop: { id: 'stop_sel', lat: 47.6, lon: -122.3 },
				activeRoutes: [ROUTE_C],
				routeColors: ROUTE_COLORS
			}
		});

		await vi.waitFor(() => expect(capturedStopRoutesLayerProps).not.toBeNull());

		capturedStopRoutesLayerProps.routeStopIds = new Map([['stop_a', '#b02a37']]);

		await vi.waitFor(() => {
			const lastCall = mapProvider.setStopEmphasis.mock.calls.at(-1);
			expect(lastCall).toBeDefined();
			expect(lastCall[0].get('stop_a')).toEqual({ emphasis: 'routeDot', dotColor: '#b02a37' });
		});
	});
});

// Finding 2: every other test's fetch mock returns an empty stop list, so
// allStops never populates and addMarker's emphasis-seeding logic never runs.
// Feed it a real stop list and assert the seeded emphasis/dotColor for all
// three tiers addMarker can produce.
describe('addMarker emphasis seeding', () => {
	beforeEach(() => {
		capturedStopRoutesLayerProps = null;
	});

	test('seeds routeDot, muted, and full emphasis onto newly created markers', async () => {
		const mapProvider = makeProvider();
		let resolveFetch;
		global.fetch = vi.fn(
			() =>
				new Promise((resolve) => {
					resolveFetch = resolve;
				})
		);

		render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider,
				stop: { id: 'stop_sel', lat: 47.6, lon: -122.3 },
				activeRoutes: [ROUTE_C],
				routeColors: ROUTE_COLORS
			}
		});

		// Wire the ring-dot map before the stop list lands, so batchAddMarkers'
		// rAF-deferred addMarker calls see it — exactly the ordering addMarker's
		// own comment (about seeding at creation time, not patching after) exists
		// to protect against.
		await vi.waitFor(() => expect(capturedStopRoutesLayerProps).not.toBeNull());
		capturedStopRoutesLayerProps.routeStopIds = new Map([['stop_ring', '#b02a37']]);
		await tick();

		resolveFetch({
			ok: true,
			json: async () => ({
				data: {
					list: [
						{ id: 'stop_ring', lat: 47.601, lon: -122.301, routeIds: [] },
						{ id: 'stop_other', lat: 47.602, lon: -122.302, routeIds: [] },
						{ id: 'stop_sel', lat: 47.6, lon: -122.3, routeIds: [] }
					],
					references: { routes: [] }
				}
			})
		});

		await tick();
		await flushRaf();
		await tick();

		await vi.waitFor(() =>
			expect(mapProvider.addMarker.mock.calls.length).toBeGreaterThanOrEqual(3)
		);

		const calls = mapProvider.addMarker.mock.calls.map(([arg]) => arg);
		const ring = calls.find((c) => c.stop.id === 'stop_ring');
		const other = calls.find((c) => c.stop.id === 'stop_other');
		const selected = calls.find((c) => c.stop.id === 'stop_sel');

		expect(ring.emphasis).toBe('routeDot');
		expect(ring.dotColor).toBe('#b02a37');

		expect(other.emphasis).toBe('muted');
		expect(other.dotColor).toBeNull();

		expect(selected.emphasis).toBe('full');
		expect(selected.isHighlighted).toBe(true);
		expect(selected.dotColor).toBeNull();
	});
});

describe('MapView teardown', () => {
	test('does not register listeners after an initial stop request completes after unmount', async () => {
		let finishRequest;
		global.fetch = vi.fn(
			() =>
				new Promise((resolve) => {
					finishRequest = resolve;
				})
		);
		const mapProvider = makeProvider();
		const { unmount } = render(MapView, {
			props: { mapProvider, handleStopMarkerSelect: vi.fn() }
		});
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
		await unmount();
		finishRequest({
			ok: true,
			json: async () => ({ data: { list: [], references: { routes: [] } } })
		});
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(mapProvider.destroy).toHaveBeenCalledOnce();
		expect(mapProvider.eventListeners).not.toHaveBeenCalled();
		expect(mapProvider.enableContextMenu).not.toHaveBeenCalled();
		window.dispatchEvent(new CustomEvent('themeChange', { detail: { darkMode: true } }));
		expect(mapProvider.setTheme).not.toHaveBeenCalled();
	});
});
