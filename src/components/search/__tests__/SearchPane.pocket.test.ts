import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pageData, SEATTLE, TAMPA } from '../../../tests/lib/pocket/fixtures';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), pushState: vi.fn(), replaceState: vi.fn() }));
const address = vi.hoisted(() => ({ current: 'https://example.com/' }));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	const { pageData, SEATTLE } = await import('../../../tests/lib/pocket/fixtures');
	return {
		page: {
			subscribe: (run: never) =>
				readable({
					data: { pocket: pageData(SEATTLE) },
					state: {},
					url: new URL(address.current)
				}).subscribe(run)
		}
	};
});
vi.mock('$env/dynamic/public', async () => ({
	env: (await import('../../../tests/lib/pocket/fixtures')).POCKET_ENV
}));
vi.mock('svelte-i18n', async () => {
	const { readable } = await import('svelte/store');
	return { locale: readable('en'), t: readable((key: string) => key) };
});

import SearchPane from '../SearchPane.svelte';
import { adoptPageData, resetCurrentRegionForTesting } from '$lib/pocket/currentRegion.svelte';
import { clearVehicleMarkersMap } from '$lib/vehicleUtils';
import { isMapLoaded } from '$src/stores/mapStore';

const ROUTE = { id: 'wa-seattle_7', shortName: '7', type: 3 };
const VEHICLE = { id: 'marker' };

const provider = {
	addStopRouteMarker: vi.fn(),
	addVehicleMarker: vi.fn(() => VEHICLE),
	clearAllPolylines: vi.fn(),
	clearVehicleMarkers: vi.fn(),
	removePolyline: vi.fn(),
	createPolyline: vi.fn(async () => ({})),
	fitToPolylines: vi.fn(async () => true),
	removeStopMarkers: vi.fn(),
	removeVehicleMarker: vi.fn()
};

const json = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

beforeEach(() => {
	vi.clearAllMocks();
	address.current = 'https://example.com/';
	isMapLoaded.set(false);
	clearVehicleMarkersMap();
	resetCurrentRegionForTesting();
	adoptPageData(pageData(SEATTLE));
});

afterEach(() => vi.unstubAllGlobals());

test('picking a region drops a route that is still loading', async () => {
	isMapLoaded.set(true);
	let answerVehicles!: (response: unknown) => void;
	const fetchMock = vi.fn(async (url: string) => {
		if (url.startsWith('/api/pocket/alerts')) return json({ alerts: [] });
		if (url.startsWith('/api/oba/search')) return json({ routes: [ROUTE], stops: [], query: '7' });
		if (url.startsWith('/api/oba/stops-for-route')) {
			const stops = [{ id: 'wa-seattle_1', name: 'Pine St', lat: 47.6, lon: -122.3, routeIds: [] }];
			return json({
				data: {
					entry: { polylines: [{ points: 'abc' }], stopGroupings: [] },
					references: { stops, routes: [ROUTE] }
				}
			});
		}
		return new Promise((resolve) => (answerVehicles = resolve));
	});
	vi.stubGlobal('fetch', fetchMock);

	const handleRouteSelected = vi.fn();
	render(SearchPane, {
		mapProvider: provider,
		handleRouteSelected,
		handleViewAllRoutes: vi.fn(),
		handleViewFavorites: vi.fn(),
		handleStopMarkerSelect: vi.fn(),
		clearTripItineraries: vi.fn(),
		childContent: vi.fn()
	} as never);

	await fireEvent.input(screen.getByRole('textbox'), { target: { value: '7' } });
	await fireEvent.click(screen.getByRole('button', { name: 'search.search' }));
	await fireEvent.click(await screen.findByRole('button', { name: /^7/ }));
	await waitFor(() => expect(answerVehicles).toBeDefined());
	provider.removeStopMarkers.mockClear();

	window.dispatchEvent(
		new CustomEvent('regionChosen', { cancelable: true, detail: { region: TAMPA } })
	);
	// What the route had drawn so far goes with it.
	expect(provider.removePolyline).toHaveBeenCalledTimes(1);
	expect(provider.removeStopMarkers).toHaveBeenCalled();

	const status = { activeTripId: 'wa-seattle_t1', vehicleId: 'wa-seattle_v1' };
	const trips = [{ id: 'wa-seattle_t1', routeId: ROUTE.id }];
	answerVehicles(json({ data: { list: [{ status }], references: { trips } } }));

	// Long enough for the answer to be read: its buses must not be drawn now.
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(provider.addVehicleMarker).not.toHaveBeenCalled();
	expect(handleRouteSelected).not.toHaveBeenCalled();
});

test.each([
	['opens when the map is ready', false, 1],
	['stays closed when a region was picked first', true, 0]
])('a shared trip %s', async (_name, isRegionPicked, opened) => {
	address.current = 'https://example.com/?from=nonsense&to=nonsense';
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => json(url.startsWith('/api/pocket/alerts') ? { alerts: [] } : {}))
	);
	const planTabOpened = vi.fn();
	window.addEventListener('planTripTabClicked', planTabOpened);
	render(SearchPane, {
		mapProvider: provider,
		handleRouteSelected: vi.fn(),
		handleViewAllRoutes: vi.fn(),
		handleViewFavorites: vi.fn(),
		handleStopMarkerSelect: vi.fn(),
		clearTripItineraries: vi.fn(),
		childContent: vi.fn()
	} as never);
	if (isRegionPicked) {
		window.dispatchEvent(
			new CustomEvent('regionChosen', { cancelable: true, detail: { region: TAMPA } })
		);
	}
	isMapLoaded.set(true);
	await new Promise((resolve) => setTimeout(resolve, 20));
	window.removeEventListener('planTripTabClicked', planTabOpened);
	expect(planTabOpened).toHaveBeenCalledTimes(opened);
});
