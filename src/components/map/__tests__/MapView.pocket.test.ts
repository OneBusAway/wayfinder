import { render, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
	resetCurrentRegionForTesting,
	setCurrentRegion,
	useCurrentRegion
} from '$lib/pocket/currentRegion.svelte';
import {
	clearRegionCookie,
	regionResponse,
	SEATTLE,
	TAMPA
} from '../../../tests/lib/pocket/fixtures';
import MapView from '../MapView.svelte';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$env/dynamic/public', async () => ({
	env: (await import('../../../tests/lib/pocket/fixtures')).POCKET_ENV
}));
let locate: (lat: number, lng: number) => void;
vi.mock('$lib/LocationButton/LocationButton.svelte', () => ({
	default: (_: unknown, props: { handleLocationObtained: typeof locate }) => {
		locate = props.handleLocationObtained;
		return {};
	}
}));
vi.mock('$components/map/OnDemandZonesLayer.svelte', () => ({ default: () => ({}) }));

const fetchMock = vi.fn();
let center: { lat: number; lng: number };
let zoom: number;

function makeProvider() {
	return {
		addMarker: vi.fn(),
		addUserLocationMarker: vi.fn(),
		clearAllStopMarkers: vi.fn(),
		destroy: vi.fn(),
		enableContextMenu: vi.fn(),
		eventListeners: vi.fn(),
		getBoundingBox: () => ({ north: 1, south: 0, east: 1, west: 0 }),
		getCenter: () => center,
		getZoom: () => zoom,
		getScaleZoom: () => zoom,
		hasMarker: () => false,
		initMap: vi.fn().mockResolvedValue(undefined),
		resetStopEmphasis: vi.fn(),
		setBasemapDimmed: vi.fn(),
		setCenter: vi.fn((to: { lat: number; lng: number }) => {
			center = to;
		}),
		setTheme: vi.fn()
	};
}

async function openMap(followRegion = true) {
	const mapProvider = makeProvider();
	const view = render(MapView, {
		followRegion,
		handleStopMarkerSelect: vi.fn(),
		mapProvider: mapProvider as never
	});
	await waitFor(() => expect(mapProvider.eventListeners).toHaveBeenCalled());
	const settle = mapProvider.eventListeners.mock.calls[0][1] as () => void;
	return { ...view, mapProvider, settle };
}

function regionRequests() {
	return fetchMock.mock.calls.filter(([url]) => url.startsWith('/api/pocket/region')).length;
}

function lastAskedLng() {
	const url = fetchMock.mock.calls.findLast(([url]) => url.startsWith('/api/pocket/region'))![0];
	return Number(new URL(url, 'http://localhost').searchParams.get('lng'));
}

/** A panel over the first 400 of 1200 pixels. */
function coverWithPanel() {
	vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
		this: HTMLElement
	) {
		return this.id === 'map' ? new DOMRect(0, 0, 1200, 800) : new DOMRect(400, 0, 800, 800);
	});
}

beforeEach(() => {
	center = SEATTLE.center;
	zoom = 14;
	fetchMock
		.mockReset()
		.mockImplementation(async (url: string) =>
			url.startsWith('/api/pocket/region')
				? regionResponse(center.lat < 40 ? TAMPA : SEATTLE)
				: { ok: true, json: async () => ({ data: { list: [], references: { routes: [] } } }) }
		);
	vi.stubGlobal('fetch', fetchMock);
	clearRegionCookie();
	resetCurrentRegionForTesting();
	setCurrentRegion(SEATTLE);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

test('opens in the region, with trip planning, and follows the map to another', async () => {
	const { mapProvider, settle } = await openMap();
	expect(mapProvider.initMap).toHaveBeenCalledWith(expect.anything(), SEATTLE.center);
	expect(mapProvider.enableContextMenu).toHaveBeenCalled();

	center = TAMPA.center;
	settle();
	await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
});

test('waits while a stop is open, and catches up when it closes', async () => {
	const { rerender, settle } = await openMap(false);
	center = TAMPA.center;
	settle();
	await new Promise((resolve) => setTimeout(resolve, 400));
	expect(regionRequests()).toBe(0);

	await rerender({ followRegion: true });
	await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
});

test('a rider put clear of the panel is in their own region, not that of the middle of the map', async () => {
	zoom = 9;
	coverWithPanel();
	const rider = TAMPA.center;
	const { settle } = await openMap();
	locate(rider.lat, rider.lng);
	expect(center.lng).toBeLessThan(rider.lng - 0.5);
	settle();
	await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
	expect(lastAskedLng()).toBeCloseTo(rider.lng);

	// Panned away from them, it's the map that counts again.
	center = { lat: center.lat, lng: center.lng - 3 };
	settle();
	await waitFor(() => expect(lastAskedLng()).toBeCloseTo(center.lng));
});

test('zoomed in on the middle of the map, with the rider left out of view, it is the map that counts', async () => {
	zoom = 9;
	coverWithPanel();
	const { settle } = await openMap();
	locate(TAMPA.center.lat, TAMPA.center.lng);
	settle();
	await waitFor(() => expect(lastAskedLng()).toBeCloseTo(TAMPA.center.lng));

	zoom = 14;
	settle();
	await waitFor(() => expect(lastAskedLng()).toBeCloseTo(center.lng));
});

test('closing a stop for a picked region leaves the pick alone until the map gets there', async () => {
	const { rerender, settle } = await openMap(false);
	await tick();
	// The rider picks Tampa: the stop closes with the map still over Seattle.
	setCurrentRegion(TAMPA);
	window.dispatchEvent(new CustomEvent('regionChosen'));
	await rerender({ followRegion: true });
	await tick();
	expect(regionRequests()).toBe(0);
	expect(useCurrentRegion().id).toBe('fl-tampa');

	center = TAMPA.center;
	settle();
	await waitFor(() => expect(regionRequests()).toBe(1));
	expect(useCurrentRegion().id).toBe('fl-tampa');

	center = SEATTLE.center;
	settle();
	await waitFor(() => expect(useCurrentRegion().id).toBe('wa-seattle'));
});

test('a region picked while the first stops load is kept, and its stops load', async () => {
	const isStops = (url: string) => url.startsWith('/api/oba/stops-for-location');
	const { promise: firstLoad, resolve: finishFirstLoad } = Promise.withResolvers<void>();
	const answer = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url: string) => {
		if (isStops(url) && url.includes(`lat=${SEATTLE.center.lat}&`)) {
			await firstLoad;
		}
		return answer(url);
	});
	const { rerender, settle } = await openMap(false);
	setCurrentRegion(TAMPA);
	window.dispatchEvent(new CustomEvent('regionChosen'));
	await rerender({ followRegion: true });
	await tick();
	expect(regionRequests()).toBe(0);
	expect(useCurrentRegion().id).toBe('fl-tampa');

	center = TAMPA.center;
	settle();
	await waitFor(() =>
		expect(
			fetchMock.mock.calls.some(([url]) => isStops(url) && url.includes(`lat=${TAMPA.center.lat}&`))
		).toBe(true)
	);
	finishFirstLoad();
});

test('a region picked before the map is ready is where it opens', async () => {
	const mapProvider = makeProvider();
	const { promise: mapMade, resolve: finishMap } = Promise.withResolvers<void>();
	mapProvider.initMap.mockReturnValue(mapMade);
	render(MapView, { handleStopMarkerSelect: vi.fn(), mapProvider: mapProvider as never });
	await waitFor(() => expect(mapProvider.initMap).toHaveBeenCalled());
	setCurrentRegion(TAMPA);
	window.dispatchEvent(new CustomEvent('regionChosen'));
	finishMap();
	await waitFor(() => expect(mapProvider.setCenter).toHaveBeenCalledWith(TAMPA.center));
	await waitFor(() => expect(regionRequests()).toBe(1));
	expect(useCurrentRegion().id).toBe('fl-tampa');
});

test('a region picked before a shared trip opens gets its stops', async () => {
	const mapProvider = makeProvider();
	const { promise: mapMade, resolve: finishMap } = Promise.withResolvers<void>();
	mapProvider.initMap.mockReturnValue(mapMade);
	render(MapView, {
		handleStopMarkerSelect: vi.fn(),
		mapProvider: mapProvider as never,
		startInTripPlanMode: true
	});
	await waitFor(() => expect(mapProvider.initMap).toHaveBeenCalled());
	setCurrentRegion(TAMPA);
	window.dispatchEvent(new CustomEvent('regionChosen'));
	finishMap();
	await waitFor(() =>
		expect(
			fetchMock.mock.calls.some(
				([url]) =>
					url.startsWith('/api/oba/stops-for-location') && url.includes(`lat=${TAMPA.center.lat}&`)
			)
		).toBe(true)
	);
});

test('ignores where a zoomed-out map is centered', async () => {
	zoom = 5;
	const { settle } = await openMap();
	settle();
	await new Promise((resolve) => setTimeout(resolve, 400));
	expect(regionRequests()).toBe(0);
});
