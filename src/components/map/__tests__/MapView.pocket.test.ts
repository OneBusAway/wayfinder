import { render, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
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
let obtainLocation: (latitude: number, longitude: number) => void;
vi.mock('$lib/LocationButton/LocationButton.svelte', () => ({
	default: (_anchor: unknown, props: { handleLocationObtained: typeof obtainLocation }) => {
		obtainLocation = props.handleLocationObtained;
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
		setTheme: vi.fn(),
		clearNetwork: vi.fn(),
		drawNetwork: vi.fn(),
		drawNetworkVehicles: vi.fn(),
		whenDrawn: vi.fn().mockResolvedValue(undefined),
		reloadBasemap: vi.fn(),
		fitToBounds: vi.fn(),
		styleNetwork: vi.fn()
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

afterEach(() => vi.unstubAllGlobals());

test('opens in the region, with trip planning, and follows the map to another', async () => {
	const { mapProvider, settle } = await openMap();
	expect(mapProvider.initMap).toHaveBeenCalledWith(expect.anything(), SEATTLE.center);
	await waitFor(() => expect(mapProvider.enableContextMenu).toHaveBeenCalled());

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

describe('with the network narrowed down to some routes', () => {
	const settled = () => new Promise((resolve) => setTimeout(resolve, 400));
	const networkOf = (shown: Set<string> | null) => ({
		matched: null,
		pointed: null,
		shown,
		dark: false,
		getFitPadding: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
		onRouteSelect: vi.fn(),
		onVehicleCount: vi.fn()
	});

	beforeEach(() => {
		const answer = fetchMock.getMockImplementation()!;
		const routes = [{ id: 'r_1', color: null, isBus: true, lines: ['_p~iF~ps|U_ulLnnqC'] }];
		fetchMock.mockImplementation(async (url: string) => {
			if (url.startsWith('/api/pocket/network')) {
				return { ok: true, json: async () => ({ network: { routes } }) };
			}
			if (url.startsWith('/api/pocket/vehicles')) {
				return { ok: true, json: async () => ({ vehicles: [] }) };
			}
			return answer(url);
		});
	});

	test('keeps the region until the rider moves the map', async () => {
		const { mapProvider, rerender, settle } = await openMap();
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalled());

		// Moving to them leaves the middle of the map in another region.
		center = TAMPA.center;
		settle();
		await settled();
		expect(useCurrentRegion().id).toBe('wa-seattle');

		// Neither showing every route again nor closing the list is the rider going there.
		await rerender({ network: networkOf(null) });
		await settled();
		await rerender({ network: null });
		await settled();
		expect(useCurrentRegion().id).toBe('wa-seattle');

		center = { lat: TAMPA.center.lat + 0.01, lng: TAMPA.center.lng };
		settle();
		await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
	});

	test('keeps it through a second pick made as the map settles from the first', async () => {
		const { mapProvider, rerender, settle } = await openMap();
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalledTimes(1));
		settle();

		const { promise: moved, resolve: arrive } = Promise.withResolvers<void>();
		mapProvider.fitToBounds.mockReturnValue(moved);
		await rerender({ network: networkOf(new Set(['r_1'])) });
		expect(mapProvider.fitToBounds).toHaveBeenCalledTimes(2);
		center = { lat: 40, lng: -100 };
		await settled();
		center = TAMPA.center;
		arrive();
		await settled();

		await rerender({ network: null });
		await settled();
		expect(useCurrentRegion().id).toBe('wa-seattle');
	});

	test('does not take the shift of a resize for the rider moving the map', async () => {
		zoom = 10;
		const { mapProvider, rerender, settle } = await openMap();
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalled());
		center = TAMPA.center;
		await settled();

		// Half a pixel.
		center = { lat: TAMPA.center.lat - 0.0003, lng: TAMPA.center.lng + 0.0003 };
		settle();
		await settled();
		await rerender({ network: null });
		await settled();
		expect(useCurrentRegion().id).toBe('wa-seattle');
	});

	test('follows a zoom in on the middle of where a pick left the map', async () => {
		const { mapProvider, rerender, settle } = await openMap();
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalled());
		center = TAMPA.center;
		await settled();
		await rerender({ network: null });
		await settled();
		expect(useCurrentRegion().id).toBe('wa-seattle');

		zoom = 15;
		settle();
		await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
	});

	test('follows the rider back to where a pick once left the map', async () => {
		const { mapProvider, rerender, settle } = await openMap();
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalled());
		center = TAMPA.center;
		await settled();
		await rerender({ network: null });

		center = SEATTLE.center;
		settle();
		await settled();
		center = TAMPA.center;
		settle();
		await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
	});

	test('follows the rider who moves the map before a pick has', async () => {
		const { mapProvider, rerender, settle } = await openMap();
		// What ArcGIS's map answers when it is cut short.
		const { promise: moved, resolve: cutShort } = Promise.withResolvers<boolean>();
		mapProvider.fitToBounds.mockReturnValue(moved);
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalled());
		center = TAMPA.center;
		cutShort(false);
		settle();
		await settled();
		expect(useCurrentRegion().id).toBe('wa-seattle');

		await rerender({ network: null });
		await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
	});

	test('tells where a pick moved the map from where the rider takes it right after', async () => {
		const { mapProvider, rerender, settle } = await openMap();
		const { promise: moved, resolve: arrive } = Promise.withResolvers<boolean>();
		mapProvider.fitToBounds.mockReturnValue(moved);
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalled());
		center = { lat: 40, lng: -100 };
		arrive(true);
		await tick();
		// Before the map has settled there.
		center = TAMPA.center;
		settle();
		await settled();

		await rerender({ network: null });
		await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
	});

	test('keeps the region where a map that says when it is there was moved by a pick', async () => {
		const { mapProvider, rerender, settle } = await openMap();
		const { promise: moved, resolve: arrive } = Promise.withResolvers<boolean>();
		mapProvider.fitToBounds.mockReturnValue(moved);
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalled());
		const requests = regionRequests();
		center = TAMPA.center;
		arrive(true);
		settle();
		await settled();

		await rerender({ network: null });
		await settled();
		expect(regionRequests()).toBe(requests);
	});

	test('leaves a region picked before the map got to the routes alone until it gets there', async () => {
		const { mapProvider, rerender, settle } = await openMap();
		const { promise: moved, resolve: cutShort } = Promise.withResolvers<boolean>();
		mapProvider.fitToBounds.mockReturnValue(moved);
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalled());
		const requests = regionRequests();

		// Still over Seattle as it sets off for Tampa.
		setCurrentRegion(TAMPA);
		window.dispatchEvent(new CustomEvent('regionChosen'));
		await rerender({ network: null });
		cutShort(false);
		await settled();
		expect(regionRequests()).toBe(requests);
		expect(useCurrentRegion().id).toBe('fl-tampa');

		center = TAMPA.center;
		settle();
		await waitFor(() => expect(regionRequests()).toBe(requests + 1));
		expect(useCurrentRegion().id).toBe('fl-tampa');
	});

	test('follows the map to where the rider is found to be during a pick', async () => {
		const { mapProvider, rerender, settle } = await openMap();
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalled());
		obtainLocation(TAMPA.center.lat, TAMPA.center.lng);
		settle();
		await settled();
		expect(useCurrentRegion().id).toBe('wa-seattle');

		await rerender({ network: null });
		await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
	});

	test('gives the map back to the stops when a change of theme loses the streets', async () => {
		const logged = vi.spyOn(console, 'error').mockReturnValue(undefined);
		const { mapProvider, rerender } = await openMap();
		await rerender({ network: networkOf(null) });
		await waitFor(() => expect(mapProvider.drawNetwork).toHaveBeenCalled());
		expect(mapProvider.clearNetwork).not.toHaveBeenCalled();

		mapProvider.setTheme.mockReturnValue(true);
		mapProvider.whenDrawn.mockRejectedValue(new Error('no style'));
		window.dispatchEvent(new CustomEvent('themeChange', { detail: { darkMode: true } }));
		await waitFor(() => expect(mapProvider.clearNetwork).toHaveBeenCalled());
		logged.mockRestore();
	});

	test('follows the first move after a pick the map was already there for', async () => {
		const { mapProvider, rerender, settle } = await openMap();
		await rerender({ network: networkOf(new Set(['r_1'])) });
		await waitFor(() => expect(mapProvider.fitToBounds).toHaveBeenCalled());
		await settled();
		await rerender({ network: null });

		center = TAMPA.center;
		settle();
		await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
	});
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
