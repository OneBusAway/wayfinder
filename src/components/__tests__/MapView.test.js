/* eslint-disable no-restricted-syntax */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { get } from 'svelte/store';
import { notifications } from '$stores/notificationStore';
import { tick } from 'svelte';
import MapView from '$components/map/MapView.svelte';

vi.mock('$app/environment', () => ({ browser: true }));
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

let mapSource = 'osm';
vi.mock('$env/static/public', () => ({
	get PUBLIC_OBA_MAP_PROVIDER() {
		return mapSource;
	}
}));

function makeProvider() {
	return {
		initMap: vi.fn().mockResolvedValue(undefined),
		whenDrawn: vi.fn().mockResolvedValue(undefined),
		eventListeners: vi.fn(),
		enableContextMenu: vi.fn(),
		getBoundingBox: vi.fn(() => ({ north: 1, south: 0, east: 1, west: 0 })),
		getCenter: vi.fn(() => ({ lat: 0, lng: 0 })),
		getZoom: vi.fn(() => 15),
		getScaleZoom: vi.fn(() => 15),
		destroy: vi.fn(),
		map: { getZoom: () => 15 },
		hasMarker: vi.fn(() => false),
		getMarker: vi.fn(),
		removeMarker: vi.fn(),
		addMarker: vi.fn(),
		clearAllStopMarkers: vi.fn(),
		setStopEmphasis: vi.fn(),
		setStopInteractivity: vi.fn(),
		resetStopEmphasis: vi.fn(),
		setBasemapDimmed: vi.fn(),
		setTheme: vi.fn(),
		zoomBy: vi.fn()
	};
}

// One that remembers which stops it has markers for.
function makeTrackingProvider() {
	const markers = new Map();
	const mapProvider = makeProvider();
	mapProvider.hasMarker.mockImplementation((id) => markers.has(id));
	mapProvider.getMarker.mockImplementation((id) => markers.get(id));
	mapProvider.addMarker.mockImplementation(({ stop }) => markers.set(stop.id, { stop }));
	mapProvider.removeMarker.mockImplementation(({ stop }) => markers.delete(stop.id));
	return { mapProvider, markers };
}

// Flushes the requestAnimationFrame callback syncMarkers defers marker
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
		mapProvider.getBoundingBox.mockReturnValue({ north: 3, south: 2, east: 3, west: 2 });

		const debouncedLoadMarkers = mapProvider.eventListeners.mock.calls[0][1];
		debouncedLoadMarkers();

		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

		const requestUrl = new URL(fetch.mock.calls[1][0], 'http://localhost');
		expect(requestUrl.searchParams.get('lng')).toBe('-160');
		// A radius would override the visible area on the server.
		expect(requestUrl.searchParams.has('latSpan')).toBe(true);
		expect(requestUrl.searchParams.has('radius')).toBe(false);
	});
});

describe('first stop load', () => {
	beforeEach(() => {
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ data: { list: [], references: { routes: [] } } })
		});
	});

	async function firstRequest(mapProvider) {
		render(MapView, { props: { handleStopMarkerSelect: vi.fn(), mapProvider } });
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
		return new URL(fetch.mock.calls[0][0], 'http://localhost').searchParams;
	}

	test('asks for the visible area, so the zoom hint describes what is on screen', async () => {
		const params = await firstRequest(makeProvider());

		expect(params.has('latSpan')).toBe(true);
		expect(params.has('radius')).toBe(false);
	});

	test('asks for the stops around the start while the map has no extent', async () => {
		const mapProvider = makeProvider();
		mapProvider.getBoundingBox.mockReturnValue(null);

		const params = await firstRequest(mapProvider);

		expect(params.get('radius')).toBe('2500');
	});

	test('listens for moves before the stops arrive', async () => {
		global.fetch = vi.fn(() => new Promise(() => {}));
		const mapProvider = makeProvider();

		await firstRequest(mapProvider);

		expect(mapProvider.eventListeners).toHaveBeenCalledOnce();
	});
});

test('a short pan while zoomed in asks for the stops in the new view', async () => {
	global.fetch = vi.fn().mockResolvedValue({
		ok: true,
		json: async () => ({ data: { list: [], references: { routes: [] } } })
	});
	const mapProvider = makeProvider();
	const view = { north: 47.603, south: 47.601, east: -122.301, west: -122.303 };
	mapProvider.getBoundingBox.mockReturnValue(view);
	render(MapView, { props: { handleStopMarkerSelect: vi.fn(), mapProvider } });
	await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());

	mapProvider.getBoundingBox.mockReturnValue({ ...view, north: 47.6045, south: 47.6025 });
	mapProvider.eventListeners.mock.calls[0][1]();

	await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
});

test("redraws the open stop's pin once its routes are known", async () => {
	global.fetch = vi.fn().mockResolvedValue({
		ok: true,
		json: async () => ({ data: { list: [], references: { routes: [] } } })
	});
	const { mapProvider, markers } = makeTrackingProvider();
	const favorite = { id: '1_1', name: 'Ferry dock', lat: 47.6, lon: -122.3 };
	const { rerender } = render(MapView, {
		props: { handleStopMarkerSelect: vi.fn(), mapProvider, stop: favorite }
	});
	await vi.waitFor(() => expect(markers.get('1_1')?.stop.routes).toBeUndefined());
	await vi.waitFor(() => expect(markers.has('1_1')).toBe(true));

	const routes = [{ id: '1_10', type: 4 }];
	await rerender({ stop: { ...favorite, routes } });

	await vi.waitFor(() => expect(markers.get('1_1')?.stop.routes).toEqual(routes));
});

test("redraws a closed stop's pin once its routes are known", async () => {
	let finishRequest;
	global.fetch = vi.fn(() => new Promise((resolve) => (finishRequest = resolve)));
	const { mapProvider, markers } = makeTrackingProvider();
	mapProvider.getBoundingBox.mockReturnValue({ north: 48, south: 47, east: -122, west: -123 });
	const favorite = { id: '1_1', name: 'Ferry dock', lat: 47.6, lon: -122.3 };
	const { rerender } = render(MapView, {
		props: { handleStopMarkerSelect: vi.fn(), mapProvider, stop: favorite }
	});
	await vi.waitFor(() => expect(markers.has('1_1')).toBe(true));

	await rerender({ stop: null });
	const routes = [{ id: '1_10', type: 4 }];
	finishRequest({
		ok: true,
		json: async () => ({
			data: { list: [{ ...favorite, routeIds: ['1_10'] }], references: { routes } }
		})
	});

	await vi.waitFor(() => expect(markers.get('1_1')?.stop.routes).toEqual(routes));
});

test('pins a stop opened from the Plan tab, and hides stops again once it closes', async () => {
	global.fetch = vi.fn().mockResolvedValue({
		ok: true,
		json: async () => ({ data: { list: [], references: { routes: [] } } })
	});
	const mapProvider = makeProvider();
	const { rerender } = render(MapView, {
		props: { handleStopMarkerSelect: vi.fn(), mapProvider, startInTripPlanMode: true }
	});
	await vi.waitFor(() => expect(mapProvider.eventListeners).toHaveBeenCalledOnce());

	const favorite = { id: '1_1', name: 'Ferry dock', lat: 47.6, lon: -122.3 };
	await rerender({ stop: favorite });

	await vi.waitFor(() =>
		expect(mapProvider.addMarker).toHaveBeenCalledWith(
			expect.objectContaining({ stop: favorite, isHighlighted: true })
		)
	);

	mapProvider.clearAllStopMarkers.mockClear();
	await rerender({ stop: null });

	await vi.waitFor(() => expect(mapProvider.clearAllStopMarkers).toHaveBeenCalled());
});

test('says where the map is once a trip plan or route that moved it is closed', async () => {
	const mapProvider = makeProvider();
	global.fetch = vi.fn().mockResolvedValue({
		ok: true,
		json: async () => ({ data: { list: [], references: { routes: [] } } })
	});
	const onViewSettled = vi.fn();
	const { rerender } = render(MapView, {
		props: { handleStopMarkerSelect: vi.fn(), mapProvider, onViewSettled }
	});
	await vi.waitFor(() => expect(onViewSettled).toHaveBeenLastCalledWith({ lat: 0, lng: 0 }));

	await rerender({ showRouteMap: true });
	await vi.waitFor(() => expect(mapProvider.clearAllStopMarkers).toHaveBeenCalled());
	mapProvider.getCenter.mockReturnValue({ lat: 47.6, lng: 200 });
	await rerender({ showRouteMap: false });

	await vi.waitFor(() =>
		expect(onViewSettled).toHaveBeenLastCalledWith({ lat: expect.closeTo(47.6), lng: -160 })
	);
});

test.each([
	['up close, on a basemap that numbers its levels otherwise', 16, { lat: 47.6, lng: -122.3 }],
	['zoomed out', 9, null]
])('says where the map is %s', async (_, scaleZoom, expected) => {
	const mapProvider = makeProvider();
	mapProvider.getZoom.mockReturnValue(-1);
	mapProvider.getScaleZoom.mockReturnValue(scaleZoom);
	mapProvider.getCenter.mockReturnValue({ lat: 47.6, lng: -122.3 });
	global.fetch = vi.fn().mockResolvedValue({
		ok: true,
		json: async () => ({ data: { list: [], references: { routes: [] } } })
	});
	const onViewSettled = vi.fn();
	render(MapView, { props: { handleStopMarkerSelect: vi.fn(), mapProvider, onViewSettled } });
	await vi.waitFor(() => expect(onViewSettled).toHaveBeenCalled());
	if (expected) {
		const { lat, lng } = onViewSettled.mock.lastCall[0];
		expect(lat).toBeCloseTo(expected.lat);
		expect(lng).toBeCloseTo(expected.lng);
	} else {
		expect(onViewSettled).toHaveBeenLastCalledWith(null);
	}
});

describe('with a sheet over the bottom of the map', () => {
	const SEATTLE = { lat: 47.6, lng: -122.3 };

	beforeEach(() => {
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ data: { list: [], references: { routes: [] } } })
		});
		// The map is 400 by 800, and the sheet covers the lower half.
		vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
			const isWhole = this.id === 'map';
			return new DOMRect(0, 0, 400, isWhole ? 800 : 400);
		});
	});
	afterEach(() => {
		document.documentElement.removeAttribute('dir');
		vi.restoreAllMocks();
	});

	async function renderMap() {
		const mapProvider = makeProvider();
		mapProvider.getCenter.mockReturnValue(SEATTLE);
		const onViewSettled = vi.fn();
		const props = { handleStopMarkerSelect: vi.fn(), mapProvider, onViewSettled };
		const { rerender } = render(MapView, { props });
		await vi.waitFor(() => expect(onViewSettled).toHaveBeenCalled());
		return { mapProvider, onViewSettled, rerender };
	}

	test('says what is in the middle of the part in view', async () => {
		const { onViewSettled } = await renderMap();
		const { lat, lng } = onViewSettled.mock.lastCall[0];
		expect(lng).toBeCloseTo(SEATTLE.lng);
		// 200 pixels up, each of 360 / (256 * 2^15) degrees at the equator.
		const degrees = ((200 * 360) / (256 * 2 ** 15)) * Math.cos((SEATTLE.lat * Math.PI) / 180);
		expect(lat - SEATTLE.lat).toBeCloseTo(degrees, 4);
	});

	test('says so again once the home sheet is resized, but not for another panel', async () => {
		let resize;
		vi.mocked(ResizeObserver).mockImplementation((callback) => {
			resize = (height) => callback([{ contentRect: { height } }]);
			return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
		});
		const { onViewSettled, rerender } = await renderMap();
		const reports = onViewSettled.mock.calls.length;
		await rerender({ isHome: false });
		resize(300);
		await new Promise((resolve) => setTimeout(resolve, 350));
		expect(onViewSettled).toHaveBeenCalledTimes(reports);
		await rerender({ isHome: true });
		resize(400);
		await vi.waitFor(() => expect(onViewSettled).toHaveBeenCalledTimes(reports + 1));
	});

	test('says so back home after another panel was resized, though home is just as high', async () => {
		let resize;
		vi.mocked(ResizeObserver).mockImplementation((callback) => {
			resize = (height) => callback([{ contentRect: { height } }]);
			return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
		});
		const { onViewSettled, rerender } = await renderMap();
		const reports = onViewSettled.mock.calls.length;
		await rerender({ isHome: false });
		resize(300);
		await new Promise((resolve) => setTimeout(resolve, 350));
		expect(onViewSettled).toHaveBeenCalledTimes(reports);
		await rerender({ isHome: true });
		await vi.waitFor(() => expect(onViewSettled).toHaveBeenCalledTimes(reports + 1));
	});

	test('under a sheet that covers the map, only says so for another region', async () => {
		let resize;
		vi.mocked(ResizeObserver).mockImplementation((callback) => {
			resize = (height) => callback([{ contentRect: { height } }]);
			return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
		});
		const { mapProvider, onViewSettled } = await renderMap();
		const settle = mapProvider.eventListeners.mock.calls[0][1];
		const reports = onViewSettled.mock.calls.length;
		resize(0);
		settle();
		await new Promise((resolve) => setTimeout(resolve, 400));
		expect(onViewSettled).toHaveBeenCalledTimes(reports);

		window.dispatchEvent(new CustomEvent('regionChosen'));
		mapProvider.getCenter.mockReturnValue({ lat: 27.9, lng: -82.5 });
		settle();
		await vi.waitFor(() => expect(onViewSettled).toHaveBeenCalledTimes(reports + 1));
		// The middle of the whole map, not of the sliver that's left.
		expect(onViewSettled).toHaveBeenLastCalledWith({
			lat: expect.closeTo(27.9),
			lng: expect.closeTo(-82.5)
		});
	});

	test('under such a sheet, a load that ends on the way to a region is not the last word', async () => {
		let resize;
		vi.mocked(ResizeObserver).mockImplementation((callback) => {
			resize = (height) => callback([{ contentRect: { height } }]);
			return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
		});
		const { mapProvider, onViewSettled, rerender } = await renderMap();
		const settle = mapProvider.eventListeners.mock.calls[0][1];
		await rerender({ showRouteMap: true });
		await vi.waitFor(() => expect(mapProvider.clearAllStopMarkers).toHaveBeenCalled());
		resize(0);
		const reports = onViewSettled.mock.calls.length;

		// Picking a region closes the route, which loads the stops wherever the map is by then.
		window.dispatchEvent(new CustomEvent('regionChosen'));
		await rerender({ showRouteMap: false });
		await vi.waitFor(() => expect(onViewSettled).toHaveBeenCalledTimes(reports + 1));

		mapProvider.getCenter.mockReturnValue({ lat: 27.9, lng: -82.5 });
		settle();
		await vi.waitFor(() =>
			expect(onViewSettled).toHaveBeenLastCalledWith({
				lat: expect.closeTo(27.9),
				lng: expect.closeTo(-82.5)
			})
		);
	});

	test('still follows the sheet after the region the map is at is picked again', async () => {
		let resize;
		vi.mocked(ResizeObserver).mockImplementation((callback) => {
			resize = (height) => callback([{ contentRect: { height } }]);
			return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
		});
		const { onViewSettled } = await renderMap();
		const reports = onViewSettled.mock.calls.length;
		window.dispatchEvent(new CustomEvent('regionChosen'));
		resize(300);
		await vi.waitFor(() => expect(onViewSettled).toHaveBeenCalledTimes(reports + 1));
	});

	test('keeps its word when a sheet covers the map after that region is picked again', async () => {
		let resize;
		vi.mocked(ResizeObserver).mockImplementation((callback) => {
			resize = (height) => callback([{ contentRect: { height } }]);
			return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
		});
		const { onViewSettled } = await renderMap();
		const reports = onViewSettled.mock.calls.length;
		window.dispatchEvent(new CustomEvent('regionChosen'));
		resize(0);
		await new Promise((resolve) => setTimeout(resolve, 350));
		expect(onViewSettled).toHaveBeenCalledTimes(reports);
	});

	test('says so again when a change of language moves the panel to the other side', async () => {
		const { onViewSettled } = await renderMap();
		const reports = onViewSettled.mock.calls.length;
		document.documentElement.dir = 'rtl';
		await vi.waitFor(() => expect(onViewSettled).toHaveBeenCalledTimes(reports + 1));
	});

	test('marks that place only when asked to', async () => {
		const { rerender } = await renderMap();
		const mark = screen.getByTestId('map-center-mark');
		expect(mark).toHaveAttribute('data-shown', 'false');
		await rerender({ isCenterMarked: true });
		expect(mark).toHaveAttribute('data-shown', 'true');
	});
});

describe('incomplete and failed stop loads', () => {
	const stopsResponse = (data) => ({
		ok: true,
		json: async () => ({ data: { list: [], references: { routes: [] }, ...data } })
	});
	const ZOOM_HINT = 'map.zoom_in_for_all_stops';

	beforeEach(() => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	afterEach(() => {
		notifications.dismiss();
		vi.restoreAllMocks();
	});

	test('offers to zoom in when the server left stops out', async () => {
		const mapProvider = makeProvider();
		mapProvider.getZoom.mockReturnValue(11);
		global.fetch = vi.fn().mockResolvedValue(stopsResponse({ limitExceeded: true }));
		render(MapView, { props: { handleStopMarkerSelect: vi.fn(), mapProvider } });

		await userEvent.click(await screen.findByRole('button', { name: ZOOM_HINT }));

		expect(mapProvider.zoomBy).toHaveBeenCalledWith(3);
	});

	test('drops the zoom hint once every stop is shown', async () => {
		const mapProvider = makeProvider();
		global.fetch = vi
			.fn()
			.mockResolvedValueOnce(stopsResponse({ limitExceeded: true }))
			.mockResolvedValue(stopsResponse({ limitExceeded: false }));
		render(MapView, { props: { handleStopMarkerSelect: vi.fn(), mapProvider } });
		await screen.findByRole('button', { name: ZOOM_HINT });

		mapProvider.getBoundingBox.mockReturnValue({ north: 3, south: 2, east: 3, west: 2 });
		mapProvider.eventListeners.mock.calls[0][1]();

		await vi.waitFor(() =>
			expect(screen.queryByRole('button', { name: ZOOM_HINT })).not.toBeInTheDocument()
		);
	});

	test('a failed first load offers a retry and leaves the map working', async () => {
		const mapProvider = makeProvider();
		global.fetch = vi.fn().mockResolvedValueOnce({ ok: false });
		render(MapView, { props: { handleStopMarkerSelect: vi.fn(), mapProvider } });

		await vi.waitFor(() =>
			expect(get(notifications)?.message).toBe('notifications.stops_load_failed')
		);
		// Moving the map must still load stops.
		await vi.waitFor(() => expect(mapProvider.eventListeners).toHaveBeenCalledOnce());

		global.fetch.mockResolvedValue(stopsResponse({}));
		get(notifications).onRetry();

		await vi.waitFor(() => expect(get(notifications)).toBeNull());
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	test('holds the failure back while a stop is open', async () => {
		const mapProvider = makeProvider();
		global.fetch = vi.fn().mockResolvedValue({ ok: false });
		const { rerender } = render(MapView, {
			props: { handleStopMarkerSelect: vi.fn(), mapProvider, followRegion: false }
		});
		await vi.waitFor(() => expect(mapProvider.eventListeners).toHaveBeenCalledOnce());
		expect(get(notifications)).toBeNull();

		await rerender({ followRegion: true });

		expect(get(notifications)?.message).toBe('notifications.stops_load_failed');
	});

	test("keeps another failed load's retry on screen", async () => {
		const mapProvider = makeProvider();
		global.fetch = vi.fn().mockResolvedValue({ ok: false });
		notifications.show({ message: 'route failed', onRetry: vi.fn() });
		render(MapView, { props: { handleStopMarkerSelect: vi.fn(), mapProvider } });

		await vi.waitFor(() =>
			expect(console.error).toHaveBeenCalledWith('Error loading stops:', expect.any(Error))
		);
		await tick();

		expect(get(notifications)?.message).toBe('route failed');
	});

	test('does not repeat an old failure while reloading after a trip plan', async () => {
		const mapProvider = makeProvider();
		global.fetch = vi.fn().mockResolvedValueOnce({ ok: false });
		render(MapView, { props: { handleStopMarkerSelect: vi.fn(), mapProvider } });
		await vi.waitFor(() =>
			expect(get(notifications)?.message).toBe('notifications.stops_load_failed')
		);
		await tick();
		window.dispatchEvent(new CustomEvent('planTripTabClicked'));
		await vi.waitFor(() => expect(get(notifications)).toBeNull());

		global.fetch.mockReturnValue(new Promise(() => {}));
		window.dispatchEvent(new CustomEvent('tabSwitched'));
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

		expect(get(notifications)).toBeNull();
	});

	test('pins the open stop even when it is missing from the loaded stops', async () => {
		const mapProvider = makeProvider();
		global.fetch = vi.fn().mockResolvedValue(stopsResponse({ limitExceeded: true }));
		const stop = { id: '1_1', lat: 47.6, lon: -122.3, name: 'Pine St' };
		render(MapView, { props: { handleStopMarkerSelect: vi.fn(), mapProvider, stop } });

		await vi.waitFor(() =>
			expect(mapProvider.addMarker).toHaveBeenCalledWith(
				expect.objectContaining({ stop, isHighlighted: true })
			)
		);
	});

	test.each([
		['is ready and drawn', {}, { ready: 1, shown: 1, failed: 0 }],
		[
			'could not start',
			{ initMap: () => Promise.reject(new Error('no map')) },
			{ ready: 0, shown: 0, failed: 1 }
		],
		[
			'has no streets to show',
			{ whenDrawn: () => Promise.reject(new Error('no style')) },
			{ ready: 1, shown: 0, failed: 1 }
		]
	])('says when the map %s', async (_description, overrides, expected) => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		global.fetch = vi.fn().mockResolvedValue(stopsResponse({}));
		const onMapReady = vi.fn();
		const onMapShown = vi.fn();
		const onMapFailed = vi.fn();
		const mapProvider = { ...makeProvider(), ...overrides };
		render(MapView, {
			props: { handleStopMarkerSelect: vi.fn(), mapProvider, onMapReady, onMapShown, onMapFailed }
		});
		await vi.waitFor(() =>
			expect({
				ready: onMapReady.mock.calls.length,
				shown: onMapShown.mock.calls.length,
				failed: onMapFailed.mock.calls.length
			}).toEqual(expected)
		);
	});
});

test('asks for missing streets again without starting the map over', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	global.fetch = vi.fn().mockResolvedValue({
		ok: true,
		json: async () => ({ data: { list: [], references: { routes: [] } } })
	});
	const mapProvider = {
		...makeProvider(),
		whenDrawn: vi.fn().mockRejectedValue(new Error('no style')),
		reloadBasemap: vi.fn()
	};
	const onMapShown = vi.fn();
	const onMapFailed = vi.fn();
	render(MapView, {
		props: { handleStopMarkerSelect: vi.fn(), mapProvider, onMapShown, onMapFailed }
	});
	await vi.waitFor(() => expect(onMapFailed).toHaveBeenCalledOnce());

	// Still missing, and then not.
	onMapFailed.mock.lastCall[0]();
	await vi.waitFor(() => expect(onMapFailed).toHaveBeenCalledTimes(2));
	mapProvider.whenDrawn.mockResolvedValue(undefined);
	onMapFailed.mock.lastCall[0]();
	await vi.waitFor(() => expect(onMapShown).toHaveBeenCalledOnce());
	expect(mapProvider.reloadBasemap).toHaveBeenCalledTimes(2);
	expect(mapProvider.initMap).toHaveBeenCalledOnce();
});

test('shows a map without streets once a change of theme brings them', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	global.fetch = vi.fn().mockResolvedValue({
		ok: true,
		json: async () => ({ data: { list: [], references: { routes: [] } } })
	});
	const mapProvider = {
		...makeProvider(),
		whenDrawn: vi.fn().mockRejectedValue(new Error('no style')),
		reloadBasemap: vi.fn()
	};
	const onMapShown = vi.fn();
	const onMapFailed = vi.fn();
	render(MapView, {
		props: { handleStopMarkerSelect: vi.fn(), mapProvider, onMapShown, onMapFailed }
	});
	// The theme sent once the map is set up is the one it already has.
	await vi.waitFor(() => expect(mapProvider.setTheme).toHaveBeenCalledOnce());
	expect(onMapFailed).toHaveBeenCalledOnce();
	expect(mapProvider.whenDrawn).toHaveBeenCalledOnce();

	mapProvider.setTheme.mockReturnValue(true);
	mapProvider.whenDrawn.mockResolvedValue(undefined);
	window.dispatchEvent(new CustomEvent('themeChange', { detail: { darkMode: true } }));
	await vi.waitFor(() => expect(onMapShown).toHaveBeenCalledOnce());
});

test('says so when a change of theme loses the streets', async () => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
	global.fetch = vi.fn().mockResolvedValue({
		ok: true,
		json: async () => ({ data: { list: [], references: { routes: [] } } })
	});
	const mapProvider = {
		...makeProvider(),
		whenDrawn: vi.fn().mockResolvedValue(undefined),
		reloadBasemap: vi.fn()
	};
	const onMapShown = vi.fn();
	const onMapFailed = vi.fn();
	render(MapView, {
		props: { handleStopMarkerSelect: vi.fn(), mapProvider, onMapShown, onMapFailed }
	});
	await vi.waitFor(() => expect(mapProvider.setTheme).toHaveBeenCalledOnce());
	await vi.waitFor(() => expect(onMapShown).toHaveBeenCalledOnce());

	mapProvider.setTheme.mockReturnValue(true);
	mapProvider.whenDrawn.mockRejectedValue(new Error('no style'));
	window.dispatchEvent(new CustomEvent('themeChange', { detail: { darkMode: true } }));
	await vi.waitFor(() => expect(onMapFailed).toHaveBeenCalledWith(expect.any(Function)));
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

	test('keeps the pin that search drew for a stop opened over a route', async () => {
		const { mapProvider, markers } = makeTrackingProvider();
		mapProvider.clearAllStopMarkers = vi.fn(() => markers.clear());
		const { rerender } = render(MapView, {
			props: {
				handleStopMarkerSelect: vi.fn(),
				mapProvider,
				selectedRoute: { id: 'route_1' },
				isRouteSelected: true
			}
		});
		await vi.waitFor(() => expect(mapProvider.clearAllStopMarkers).toHaveBeenCalled());
		await vi.waitFor(() => expect(mapProvider.eventListeners).toHaveBeenCalled());
		await tick();

		const stop = { id: 'stop_1', name: 'Pine St', lat: 47.6, lon: -122.3 };
		mapProvider.addMarker({ stop });
		await rerender({ stop, selectedRoute: null, isRouteSelected: false });
		expect(markers.has(stop.id)).toBe(true);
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

	test('tiers markers when routes are drawn: route stops ring, everything else hidden', async () => {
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
		expect(defaultEmphasis).toBe('hidden');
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
		// Its vehicle can change while the arrival is open.
		['by trip alone when only one vehicle makes it', { vehicleId: 'v1' }, 't1', null],
		['by trip alone before a vehicle is assigned', { vehicleId: '' }, 't1', null],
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

	test("a stop whose routes haven't loaded doesn't show the last stop's", async () => {
		const mapProvider = makeProvider();
		const props = { handleStopMarkerSelect: vi.fn(), mapProvider, routeColors: ROUTE_COLORS };
		const { rerender } = render(MapView, {
			props: {
				...props,
				stop: { id: 'stop_sel', lat: 47.6, lon: -122.3 },
				activeRoutes: [ROUTE_C]
			}
		});
		await vi.waitFor(() => expect(capturedStopRoutesLayerProps).not.toBeNull());
		capturedStopRoutesLayerProps.routeStopIds = new Map([['stop_a', '#b02a37']]);
		await vi.waitFor(() => expect(mapProvider.setStopEmphasis.mock.calls.at(-1)?.[0].size).toBe(1));

		await rerender({ ...props, stop: null, activeRoutes: [] });
		await rerender({ ...props, stop: { id: 'stop_b', lat: 47.6, lon: -122.3 }, activeRoutes: [] });

		const [byStopId, , selectedStopId] = mapProvider.setStopEmphasis.mock.calls.at(-1);
		expect(selectedStopId).toBe('stop_b');
		expect(byStopId.size).toBe(0);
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

	test('seeds routeDot, hidden, and full emphasis onto newly created markers', async () => {
		const mapProvider = makeProvider();
		mapProvider.getBoundingBox.mockReturnValue({ north: 48, south: 47, east: -122, west: -123 });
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

		// Wire the ring-dot map before the stop list lands, so syncMarkers'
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

		expect(other.emphasis).toBe('hidden');
		expect(other.dotColor).toBeNull();

		expect(selected.emphasis).toBe('full');
		expect(selected.isHighlighted).toBe(true);
		expect(selected.dotColor).toBeNull();
	});
});

describe('stops the rider has left behind', () => {
	const SEATTLE = { id: '1_1', name: 'Pine St', lat: 47.6, lon: -122.3, routeIds: [] };
	const TACOMA = { id: '3_1', name: 'Pacific Ave', lat: 47.25, lon: -122.44, routeIds: [] };
	const SEATTLE_VIEW = { north: 47.61, south: 47.59, east: -122.29, west: -122.31 };
	const TACOMA_VIEW = { north: 47.26, south: 47.24, east: -122.43, west: -122.45 };

	async function openSeattle() {
		const { mapProvider, markers } = makeTrackingProvider();
		mapProvider.getBoundingBox.mockReturnValue(SEATTLE_VIEW);
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ data: { list: [SEATTLE, TACOMA], references: { routes: [] } } })
		});
		const view = render(MapView, { props: { handleStopMarkerSelect: vi.fn(), mapProvider } });
		await vi.waitFor(() => expect([...markers.keys()]).toEqual([SEATTLE.id]));
		const moveTo = (bounds) => {
			mapProvider.getBoundingBox.mockReturnValue(bounds);
			mapProvider.eventListeners.mock.calls[0][1]();
		};
		return { ...view, markers, moveTo };
	}

	test('are taken off the map, and come back with it, without waiting for the server', async () => {
		const { markers, moveTo } = await openSeattle();
		global.fetch = vi.fn(() => new Promise(() => {}));

		moveTo(TACOMA_VIEW);
		await vi.waitFor(() => expect([...markers.keys()]).toEqual([TACOMA.id]));

		moveTo(SEATTLE_VIEW);
		await vi.waitFor(() => expect([...markers.keys()]).toEqual([SEATTLE.id]));
	});

	test('stay while they are open', async () => {
		const { markers, moveTo, rerender } = await openSeattle();
		await rerender({ stop: SEATTLE });

		moveTo(TACOMA_VIEW);
		await vi.waitFor(() => expect(markers.has(TACOMA.id)).toBe(true));
		expect(markers.has(SEATTLE.id)).toBe(true);

		await rerender({ stop: null });
		await vi.waitFor(() => expect(markers.has(SEATTLE.id)).toBe(false));
	});

	test('are not drawn late by a frame asked for before the map moved on', async () => {
		const { markers, moveTo } = await openSeattle();
		moveTo(TACOMA_VIEW);
		moveTo({ north: 1, south: 0, east: 1, west: 0 });
		await flushRaf();
		await flushRaf();
		expect(markers.size).toBe(0);
	});
});

describe('MapView teardown', () => {
	test('ignores moves and skips setup when the first stops arrive after unmount', async () => {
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
		mapProvider.getBoundingBox.mockClear();
		mapProvider.eventListeners.mock.calls[0][1]();
		await new Promise((resolve) => setTimeout(resolve, 350));
		expect(mapProvider.getBoundingBox).not.toHaveBeenCalled();
		expect(fetch).toHaveBeenCalledOnce();
		expect(mapProvider.enableContextMenu).not.toHaveBeenCalled();
		window.dispatchEvent(new CustomEvent('themeChange', { detail: { darkMode: true } }));
		expect(mapProvider.setTheme).not.toHaveBeenCalled();
	});
});
