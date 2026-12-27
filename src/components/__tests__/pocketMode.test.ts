import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { writable } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
	clearRegionCookie,
	EVERETT,
	pageData,
	regionResponse,
	SEATTLE,
	TAMPA
} from '../../tests/lib/pocket/fixtures';

const pageStore = vi.hoisted(() => ({ current: null as unknown }));

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	goto: vi.fn(),
	preloadData: vi.fn(),
	pushState: vi.fn(),
	replaceState: vi.fn()
}));
vi.mock('$app/stores', () => ({
	page: { subscribe: (fn: never) => (pageStore.current as typeof page).subscribe(fn) }
}));
vi.mock('$env/dynamic/public', async () => ({
	env: (await import('../../tests/lib/pocket/fixtures')).POCKET_ENV
}));
vi.mock('svelte-i18n', async () => {
	const { readable } = await import('svelte/store');
	return {
		t: readable((key: string) => key),
		isLoading: readable(false),
		locale: readable('en')
	};
});

let mapProps: Record<string, unknown> | null = null;
let isMapMade = true;
let searchProps: {
	handleRouteSelected: (route: unknown) => void;
	handleTripPlan: (result: unknown) => void;
	handleViewAllRoutes: () => void;
} | null = null;
let closeRoute: (() => void) | null = null;
const provider = {
	cleanupInfoWindow: vi.fn(),
	clearAllPolylines: vi.fn(),
	clearVehicleMarkers: vi.fn(),
	flyTo: vi.fn(),
	getCenter: () => ({ lat: 47.6, lng: -122.3 }),
	highlightMarker: vi.fn(),
	removeStopMarkers: vi.fn(),
	resetStopEmphasis: vi.fn(),
	setBasemapDimmed: vi.fn(),
	unHighlightMarker: vi.fn()
};
vi.mock('$components/MapContainer.svelte', () => ({
	default: (_anchor: unknown, props: Record<string, unknown>) => {
		mapProps = props;
		if (isMapMade) {
			props.mapProvider = provider;
			(props.onMapReady as () => void)();
		}
		return {};
	}
}));
vi.mock('$components/search/SearchPane.svelte', () => ({
	default: (_anchor: unknown, props: typeof searchProps) => {
		searchProps = props;
		return {};
	}
}));
vi.mock('$components/trip-planner/TripPlanModal.svelte', () => ({ default: () => ({}) }));
vi.mock('$components/routes/RouteModal.svelte', () => ({
	default: (_anchor: unknown, props: { closePane: () => void }) => {
		closeRoute = props.closePane;
		return {};
	}
}));
vi.mock('$components/favorites/FavoritesFloatingControl.svelte', () => ({ default: () => ({}) }));
vi.mock('$components/stops/StopBottomSheet.svelte', () => ({ default: () => ({}) }));
vi.mock('$components/navigation/AlertsModal.svelte', () => ({ default: () => ({}) }));

import MapExperience from '../MapExperience.svelte';
import SearchField from '../search/SearchField.svelte';
import ViewAllRoutesModal from '../routes/ViewAllRoutesModal.svelte';
import ItineraryDetails from '../trip-planner/ItineraryDetails.svelte';
import TripPlan from '../trip-planner/TripPlan.svelte';
import {
	resetCurrentRegionForTesting,
	setCurrentRegion,
	useCurrentRegion
} from '$lib/pocket/currentRegion.svelte';
import { fetchServicesForViewport, onDemandState } from '$lib/onDemand/onDemandState.svelte.js';
import { loadSurveys } from '$lib/Surveys/surveyUtils';

const page = writable<Record<string, unknown>>();
pageStore.current = page;
const fetchMock = vi.fn();

function requests(path: string): string[] {
	return fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith(path));
}

function openPage(url = 'https://example.com/', state = {}) {
	page.set({ data: { pocket: pageData(SEATTLE) }, params: {}, state, url: new URL(url) });
}

beforeEach(() => {
	vi.clearAllMocks();
	mapProps = null;
	isMapMade = true;
	fetchMock.mockReset().mockResolvedValue({ ok: false, status: 204, json: async () => ({}) });
	vi.stubGlobal('fetch', fetchMock);
	clearRegionCookie();
	resetCurrentRegionForTesting();
	openPage();
});

afterEach(() => vi.unstubAllGlobals());

describe('the map page', () => {
	test("is named after the region, and loads each region's alert once", async () => {
		render(MapExperience);
		await waitFor(() => expect(document.title).toBe('Seattle'));
		setCurrentRegion(TAMPA);
		await waitFor(() => expect(document.title).toBe('Tampa Bay'));
		setCurrentRegion(SEATTLE);
		await tick();
		// Each names its region: another tab's choice in the cookie doesn't answer for it.
		expect(requests('/api/oba/alerts')).toEqual([
			'/api/oba/alerts?region=wa-seattle',
			'/api/oba/alerts?region=fl-tampa'
		]);
		expect(requests('/api/oba/surveys')).toHaveLength(0);
	});

	test("loads a region's alert again when the rider left before it arrived", async () => {
		let answerFirst!: (response: unknown) => void;
		fetchMock.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
		render(MapExperience);
		await waitFor(() => expect(requests('/api/oba/alerts')).toHaveLength(1));
		setCurrentRegion(TAMPA);
		await waitFor(() => expect(requests('/api/oba/alerts')).toHaveLength(2));
		answerFirst({ ok: true, status: 200, json: async () => ({ headerText: {} }) });
		await tick();

		setCurrentRegion(SEATTLE);
		await waitFor(() => expect(requests('/api/oba/alerts')).toHaveLength(3));
	});

	test('opens at coordinates in the address, however far they are', () => {
		openPage('https://example.com/?lat=27.9&lng=-82.4');
		render(MapExperience);
		expect(mapProps?.initialCoords).toEqual({ lat: 27.9, lng: -82.4 });
	});

	test('goes to a chosen region, snapping there when it is far away', () => {
		render(MapExperience);
		const choose = (region: typeof SEATTLE) =>
			window.dispatchEvent(
				new CustomEvent('regionChosen', { cancelable: true, detail: { region } })
			);
		expect(choose(TAMPA)).toBe(false);
		expect(provider.flyTo).toHaveBeenLastCalledWith(27.77, -82.67, 13, { animate: false });
		choose(EVERETT);
		expect(provider.flyTo).toHaveBeenLastCalledWith(47.98, -122.2, 13, { animate: true });
	});

	test('an open stop makes its region current and keeps the map from changing it', async () => {
		fetchMock.mockImplementation(async (url: string) =>
			url.startsWith('/api/pocket/region') ? regionResponse(TAMPA) : { ok: false, status: 204 }
		);
		render(MapExperience);
		expect(mapProps?.followRegion).toBe(true);
		openPage('https://example.com/', {
			stopData: { id: 'fl-tampa_h12', lat: 27.9, lon: -82.4, name: 'Marion' }
		});
		await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
		expect(mapProps?.followRegion).toBe(false);
	});

	test('a region chosen before there is a map is where it opens', async () => {
		isMapMade = false;
		openPage('https://example.com/?lat=47.6&lng=-122.3');
		render(MapExperience);
		expect(mapProps?.initialCoords).toEqual({ lat: 47.6, lng: -122.3 });
		const event = new CustomEvent('regionChosen', { cancelable: true, detail: { region: TAMPA } });
		expect(window.dispatchEvent(event)).toBe(true);
		expect(mapProps?.initialCoords).toBeNull();
	});

	test("a trip planned under an open stop leaves the stop's region until it closes", async () => {
		const pointRequests = () => requests('/api/pocket/region?lat=');
		fetchMock.mockImplementation(async (url: string) =>
			url.startsWith('/api/pocket/region') ? regionResponse(TAMPA) : { ok: false, status: 204 }
		);
		render(MapExperience);
		const stopData = { id: 'wa-seattle_1', lat: 47.6, lon: -122.3, name: 'Pine' };
		openPage('https://example.com/', { stopData });
		await tick();
		const from = { lat: 27.9, lon: -82.4 };
		searchProps?.handleTripPlan({ data: { plan: { itineraries: [{ legs: [{ from }] }] } } });
		await tick();
		expect(pointRequests()).toHaveLength(0);
		expect(useCurrentRegion().id).toBe('wa-seattle');

		openPage();
		await waitFor(() => expect(useCurrentRegion().id).toBe('fl-tampa'));
		expect(pointRequests()).toHaveLength(1);
	});

	test('the region follows the map again once a route opened over a trip is closed', async () => {
		render(MapExperience);
		const from = { lat: 47.6, lon: -122.3 };
		searchProps?.handleTripPlan({ data: { plan: { itineraries: [{ legs: [{ from }] }] } } });
		await tick();
		expect(mapProps?.followRegion).toBe(false);
		// A favorite route: the trip's results give way to it, and don't come back.
		searchProps?.handleRouteSelected({
			route: { id: 'wa-seattle_7' },
			polylines: [],
			stops: [],
			currentIntervalId: null
		});
		await tick();
		expect(mapProps?.followRegion).toBe(false);
		closeRoute?.();
		await tick();
		expect(mapProps?.followRegion).toBe(true);
	});

	test('a route from the list that never opens leaves the region following the map', async () => {
		fetchMock.mockImplementation(async (url: string) =>
			url.startsWith('/api/oba/routes')
				? { ok: true, json: async () => ({ routes: [{ id: 'wa-seattle_7', shortName: '7' }] }) }
				: { ok: false, status: 204 }
		);
		render(MapExperience);
		searchProps?.handleViewAllRoutes();
		await fireEvent.click(await screen.findByText(/7/));
		expect(mapProps?.isRouteSelected).toBe(true);
		expect(mapProps?.followRegion).toBe(true);
	});

	test('the region follows the map again once an open route gives way without being closed', async () => {
		fetchMock.mockImplementation(async (url: string) =>
			url.startsWith('/api/oba/routes')
				? { ok: true, json: async () => ({ routes: [{ id: 'wa-seattle_7', shortName: '7' }] }) }
				: { ok: false, status: 204 }
		);
		render(MapExperience);
		const openRoute = async () => {
			searchProps?.handleRouteSelected({
				route: { id: 'wa-seattle_44' },
				polylines: [],
				stops: [],
				currentIntervalId: null
			});
			await tick();
			expect(mapProps?.followRegion).toBe(false);
		};
		// A favorite opened from the Plan tab, which the rider then leaves.
		await openRoute();
		window.dispatchEvent(new CustomEvent('tabSwitched'));
		await tick();
		expect(mapProps?.followRegion).toBe(true);

		// Another route picked from the list, which can't be loaded.
		await openRoute();
		searchProps?.handleViewAllRoutes();
		await fireEvent.click(await screen.findByText(/7/));
		expect(mapProps?.followRegion).toBe(true);
	});
});

test('the list of routes is reloaded for a new region, dropping a late answer', async () => {
	let answerFirst!: (response: unknown) => void;
	const routes = (id: string) => ({
		ok: true,
		json: async () => ({ routes: [{ id, shortName: id, type: 3 }] })
	});
	useCurrentRegion();
	fetchMock
		.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
		.mockResolvedValueOnce(routes('fl-tampa_T1'));
	render(ViewAllRoutesModal, { closePane: vi.fn(), handleModalRouteClick: vi.fn() });
	await tick();
	setCurrentRegion(TAMPA);
	expect(await screen.findByText(/T1/)).toBeInTheDocument();
	answerFirst(routes('wa-seattle_S1'));
	await tick();
	expect(screen.queryByText(/S1/)).not.toBeInTheDocument();
	expect(screen.getByText(/T1/)).toBeInTheDocument();
	expect(requests('/api/oba/routes')).toEqual([
		'/api/oba/routes?region=wa-seattle',
		'/api/oba/routes?region=fl-tampa'
	]);
});

test('a search under way when the region changes is asked again', async () => {
	useCurrentRegion();
	const handleSearchResults = vi.fn();
	fetchMock.mockReturnValueOnce(new Promise(vi.fn()));
	render(SearchField, { handleSearchResults });
	const user = userEvent.setup();
	await user.type(screen.getByRole('textbox'), 'main{Enter}');
	fetchMock.mockResolvedValue({ ok: true, json: async () => ({ query: 'main' }) });
	setCurrentRegion(TAMPA);
	await waitFor(() => expect(handleSearchResults).toHaveBeenCalledWith({ query: 'main' }));
	expect(requests('/api/oba/search')).toEqual([
		'/api/oba/search?query=main&region=wa-seattle',
		'/api/oba/search?query=main&region=fl-tampa'
	]);
});

test("the trip planner looks places up in the tab's region", async () => {
	useCurrentRegion();
	// Another tab's choice: not what this one is looking at.
	document.cookie = 'wf_region=fl-tampa; path=/';
	const place = { name: 'Pike St (#1)', displayText: 'Pike St (#1)' };
	fetchMock.mockImplementation(async (url: string) => ({
		ok: true,
		json: async () =>
			url.startsWith('/api/oba/place-suggestions')
				? { suggestions: [place] }
				: { location: { geometry: { location: { lat: 47.6, lng: -122.3 } } } }
	}));
	render(TripPlan, {
		clearTripItineraries: vi.fn(),
		handleTripPlan: vi.fn(),
		mapProvider: { addPinMarker: vi.fn(() => ({})), removePinMarker: vi.fn() },
		tripPlanAttempted: false
	} as never);

	const [from] = screen.getAllByRole('combobox');
	await fireEvent.input(from, { target: { value: 'pike' } });
	await fireEvent.click(await screen.findByRole('option', { name: place.name }, { timeout: 2000 }));
	await waitFor(() => expect(requests('/api/oba/geocode-location')).toHaveLength(1));

	expect(requests('/api/oba/place-suggestions')).toEqual([
		'/api/oba/place-suggestions?query=pike&region=wa-seattle'
	]);
	expect(requests('/api/oba/geocode-location')).toEqual([
		`/api/oba/geocode-location?query=${encodeURIComponent(place.name)}&region=wa-seattle`
	]);
});

test('picking a region drops a trip still being planned, even once its form is gone', async () => {
	useCurrentRegion();
	const { promise: planned, resolve: finishPlan } = Promise.withResolvers<unknown>();
	fetchMock.mockReturnValue(planned);
	const handleTripPlan = vi.fn();
	const { unmount } = render(TripPlan, {
		clearTripItineraries: vi.fn(),
		handleTripPlan,
		mapProvider: {
			addPinMarker: vi.fn(() => ({})),
			clearAllPolylines: vi.fn(),
			removePinMarker: vi.fn()
		},
		tripPlanAttempted: false
	} as never);
	const place = { lat: 47.6, lng: -122.3 };
	window.dispatchEvent(
		new CustomEvent('loadSharedTrip', {
			detail: { selectedFrom: place, selectedTo: place, fromPlace: 'A', toPlace: 'B' }
		})
	);
	expect(requests('/api/otp/plan')).toHaveLength(1);
	// On a phone, a stop opened meanwhile takes the form's place.
	unmount();
	window.dispatchEvent(new CustomEvent('regionChosen', { detail: { region: TAMPA } }));
	finishPlan({ ok: true, json: async () => ({ plan: { itineraries: [] } }) });
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(handleTripPlan).not.toHaveBeenCalled();
});

test('times follow the region', async () => {
	useCurrentRegion();
	const startTime = Date.UTC(2026, 0, 15, 20, 0);
	const { container } = render(ItineraryDetails, {
		expandedSteps: {},
		itinerary: { duration: 600, startTime, endTime: startTime + 600_000, legs: [] },
		toggleSteps: vi.fn()
	} as never);
	expect(container).toHaveTextContent('12:00');
	setCurrentRegion(TAMPA);
	await tick();
	expect(container).toHaveTextContent('3:00');
});

test('surveys and on-demand services are never asked for', async () => {
	await loadSurveys();
	expect(await fetchServicesForViewport({ lat: 1, lon: 1, latSpan: 1, lonSpan: 1 })).toBeNull();
	expect(onDemandState.support).toBe('unsupported');
	expect(fetchMock).not.toHaveBeenCalled();
});
