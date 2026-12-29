/* eslint-disable no-restricted-syntax */
import { describe, test, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

// Stub the heavy children so MapExperience mounts in jsdom. MapContainer's
// mock captures the props MapExperience passes it (incl. handleStopMarkerSelect)
// so the DataCloneError regression test below can invoke the handler directly.
let capturedMapContainerProps = null;
let mapStartsReady = true;
vi.mock('$components/MapContainer.svelte', () => ({
	default: function MapContainer(anchor, props) {
		capturedMapContainerProps = props;
		// The real MapContainer initializes a map provider on mount and binds it back
		// to the parent (bind:mapProvider). MapExperience's framing effect no-ops until
		// mapProvider is set, so supply a default stub here — tests that care about a
		// specific call can still override capturedMapContainerProps.mapProvider after
		// render.
		props.mapProvider = {
			flyTo: vi.fn(),
			fitToBounds: vi.fn(),
			highlightMarker: vi.fn(),
			unHighlightMarker: vi.fn(),
			resetStopEmphasis: vi.fn(),
			setBasemapDimmed: vi.fn(),
			cleanupInfoWindow: vi.fn(),
			clearVehicleMarkers: vi.fn(),
			clearAllPolylines: vi.fn(),
			removeStopMarkers: vi.fn()
		};
		if (mapStartsReady) {
			props.onMapReady();
			props.isMapShown = true;
		}
		return {};
	}
}));

// Captures the props MapExperience passes down (incl. handleRouteSelected) so the
// route-flag-reset regression test below can invoke it the way the app does.
let capturedSearchPaneProps = null;
const searchPaneInstance = {
	cancelRouteLoad: vi.fn(),
	collapse: vi.fn()
};
vi.mock('$components/search/SearchPane.svelte', () => ({
	default: function SearchPane(anchor, props) {
		capturedSearchPaneProps = props;
		return searchPaneInstance;
	}
}));

let capturedRouteModalProps = null;
vi.mock('$components/routes/RouteModal.svelte', () => ({
	default: function RouteModal(anchor, props) {
		capturedRouteModalProps = props;
		return {};
	}
}));
let capturedAllRoutesProps = null;
vi.mock('$components/routes/ViewAllRoutesModal.svelte', () => ({
	default: function ViewAllRoutesModal(anchor, props) {
		capturedAllRoutesProps = props;
		return {};
	}
}));
let capturedTripPlanModalProps = null;
vi.mock('$components/trip-planner/TripPlanModal.svelte', () => ({
	default: function TripPlanModal(anchor, props) {
		capturedTripPlanModalProps = props;
		return {};
	}
}));
vi.mock('$components/surveys/SurveyModal.svelte', () => ({ default: () => ({}) }));
vi.mock('$components/surveys/SurveyLauncher.svelte', () => ({ default: () => ({}) }));

// Captures the props MapExperience passes down so the null-alert regression
// tests below can tell whether the modal was rendered at all.
let capturedAlertsModalProps = null;
vi.mock('$components/navigation/AlertsModal.svelte', () => ({
	default: function AlertsModal(anchor, props) {
		capturedAlertsModalProps = props;
		return {};
	}
}));

// The one child whose presence we assert on.
let capturedSheetProps = null;
const sheetInstance = { openArrivalOf: vi.fn() };
vi.mock('$components/stops/StopBottomSheet.svelte', () => ({
	default: function StopBottomSheet(anchor, props) {
		capturedSheetProps = props;
		const el = document.createElement('div');
		el.setAttribute('data-testid', 'stop-bottom-sheet');
		anchor.before(el);
		return sheetInstance;
	}
}));

let capturedOnDemandSheetProps = null;
vi.mock('$components/ondemand/OnDemandServiceSheet.svelte', () => ({
	default: function OnDemandServiceSheet(anchor, props) {
		capturedOnDemandSheetProps = props;
		const el = document.createElement('div');
		el.setAttribute('data-testid', 'ondemand-sheet');
		anchor.before(el);
		return {};
	}
}));

// The desktop sheet-snap rule is gated on `browser`, which the global setup mocks false.
vi.mock('$app/environment', () => ({
	browser: true,
	dev: false,
	building: false,
	version: 'test'
}));

vi.mock('$lib/vehicleUtils.js', () => ({ clearVehicleMarkersMap: vi.fn() }));

vi.mock('$app/navigation', () => ({
	pushState: vi.fn(),
	replaceState: vi.fn(),
	afterNavigate: vi.fn(),
	preloadData: vi.fn()
}));

// Captures onStopClick so the favorites tests below can open a saved stop the way
// the favorites panel does.
let capturedFavoritesProps = null;
vi.mock('$components/favorites/FavoritesSheet.svelte', () => ({
	default: function FavoritesSheet(anchor, props) {
		capturedFavoritesProps = props;
		return {};
	}
}));

// The global vitest-setup svelte-i18n mock omits isLoading, which MapExperience's
// template subscribes to; false means "loaded" so the map UI renders.
vi.mock('svelte-i18n', () => ({
	isLoading: {
		subscribe: (fn) => {
			fn(false);
			return () => {};
		}
	},
	t: {
		subscribe: (fn) => {
			fn((key) => key);
			return () => {};
		}
	},
	_: (key) => key,
	addMessages: vi.fn(),
	init: vi.fn(),
	getLocaleFromNavigator: () => 'en',
	locale: {
		subscribe: (fn) => {
			fn('en');
			return () => {};
		}
	}
}));

// Per-test controllable page store (overrides the global vitest-setup mock).
// A real writable, not a one-shot subscribe, so a test can simulate navigating
// away from a stop after render — which is how the teardown path is reached.
import { writable } from 'svelte/store';

const pageStore = writable(undefined);
vi.mock('$app/stores', () => ({
	page: { subscribe: (fn) => pageStore.subscribe(fn) }
}));

function setPage(next) {
	pageStore.set(next);
}

const defaultFetchImpl = async () => ({ ok: false, status: 204 }); // loadAlerts no-op
global.fetch = vi.fn(defaultFetchImpl);

import { tick } from 'svelte';
import { get } from 'svelte/store';
import { pushState, replaceState, preloadData } from '$app/navigation';
import MapExperience from '$components/MapExperience.svelte';
import { createReactiveStop } from './support/reactiveStop.svelte.js';
import { clearVehicleMarkersMap } from '$lib/vehicleUtils.js';
import analytics from '$lib/Insights';
import { surveyStore } from '$stores/surveyStore';
import { userLocation } from '$src/stores/userLocationStore.js';
import { env } from '$env/dynamic/public';

const STOP = { id: '1_75403', lat: 47.6, lon: -122.3, name: 'Pine St & 3rd Ave' };
const STOP_B = { id: '1_99999', lat: 47.61, lon: -122.31, name: 'Other St & 4th Ave' };

// Builds a realistic /arrivals-and-departures-for-stop response. `routes` is a list
// of { id, shortName, etaMin } arrival entries (one per array element, so a route can
// appear more than once to exercise soonest-wins dedup).
function arrivalsPayload(stopId, routes) {
	const now = Date.now();
	return {
		data: {
			entry: {
				stopId,
				arrivalsAndDepartures: routes.map((r) => ({
					routeId: r.id,
					routeShortName: r.shortName,
					tripId: `trip_${r.id}_${r.etaMin}`,
					predicted: true,
					predictedArrivalTime: now + r.etaMin * 60000,
					scheduledArrivalTime: now + r.etaMin * 60000
				}))
			},
			references: {
				routes: [...new Map(routes.map((r) => [r.id, r])).values()].map((r) => ({
					id: r.id,
					shortName: r.shortName,
					type: 3,
					color: r.color ?? null
				})),
				situations: []
			}
		}
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	global.fetch.mockImplementation(defaultFetchImpl);
	surveyStore.set(null);
	userLocation.set({ lat: null, lng: null });
	capturedTripPlanModalProps = null;
	capturedRouteModalProps = null;
	capturedAlertsModalProps = null;
	capturedFavoritesProps = null;
});

test('reports distance using current userLocation when stop is opened after mount', async () => {
	const reportStopViewedSpy = vi.spyOn(analytics, 'reportStopViewed').mockResolvedValue(undefined);

	setPage({
		url: new URL('https://example.com/'),
		params: {},
		route: { id: '/(map)' },
		state: {},
		data: {}
	});

	render(MapExperience);

	// Simulate geolocation resolving after mount
	userLocation.set({ lat: 47.6, lng: -122.3 });
	await tick();

	// Open a stop after mount
	setPage({
		url: new URL('https://example.com/map/stops/1_75403'),
		params: {},
		route: { id: '/(map)' },
		state: { stopData: STOP },
		data: {}
	});
	await tick();

	expect(reportStopViewedSpy).toHaveBeenCalledWith('1_75403', 'User Distance: 00000-00050m');
});

test('reports stop view without distance when userLocation is null', async () => {
	const reportStopViewedSpy = vi.spyOn(analytics, 'reportStopViewed').mockResolvedValue(undefined);

	setPage({
		url: new URL('https://example.com/map/stops/1_75403'),
		params: {},
		route: { id: '/(map)' },
		state: { stopData: STOP },
		data: {}
	});

	render(MapExperience);
	await tick();

	expect(reportStopViewedSpy).toHaveBeenCalledWith('1_75403', undefined);
});

test('does not render AlertsModal before an alert loads (null-alert SSR crash regression)', async () => {
	setPage({
		url: new URL('https://example.com/'),
		params: {},
		route: { id: '/(map)' },
		state: {},
		data: {}
	});
	render(MapExperience);
	await tick();

	expect(capturedAlertsModalProps).toBeNull();
});

test('renders AlertsModal open once an alert loads', async () => {
	const ALERT = { headerText: { translation: [{ language: 'en', text: 'Detour' }] } };
	global.fetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ALERT });
	setPage({
		url: new URL('https://example.com/'),
		params: {},
		route: { id: '/(map)' },
		state: {},
		data: {}
	});
	render(MapExperience);

	await vi.waitFor(() => expect(capturedAlertsModalProps).not.toBeNull());
	expect(capturedAlertsModalProps.alert).toEqual(ALERT);
	expect(capturedAlertsModalProps.open).toBe(true);
});

test('renders the stop sheet when the URL is a /map/stops path', () => {
	setPage({
		url: new URL('https://example.com/map/stops/1_75403'),
		params: {},
		route: { id: '/(map)' },
		state: { stopData: STOP },
		data: {}
	});
	const { queryByTestId } = render(MapExperience);
	expect(queryByTestId('stop-bottom-sheet')).not.toBeNull();
});

test('does not render the stop sheet on /', () => {
	setPage({
		url: new URL('https://example.com/'),
		params: {},
		route: { id: '/(map)' },
		state: {},
		data: {}
	});
	const { queryByTestId } = render(MapExperience);
	expect(queryByTestId('stop-bottom-sheet')).toBeNull();
});

test('handleStopMarkerSelect snapshots reactive stopData before pushState (DataCloneError regression)', () => {
	setPage({
		url: new URL('https://example.com/'),
		params: {},
		route: { id: '/(map)' },
		state: {},
		data: {}
	});
	render(MapExperience);

	// The marker hands handleStopMarkerSelect a $state reactive proxy, not a
	// plain object. pushState structured-clones its state arg, which throws
	// DataCloneError on a proxy in real browsers (jsdom doesn't enforce this,
	// which is why the bug shipped despite passing tests).
	const reactiveStop = createReactiveStop({ ...STOP });

	capturedMapContainerProps.handleStopMarkerSelect(reactiveStop);

	expect(pushState).toHaveBeenCalledTimes(1);
	const [, state] = pushState.mock.calls[0];
	// Snapshotted: same values, but not the same reactive proxy reference.
	expect(state.stopData).toEqual(STOP);
	expect(state.stopData).not.toBe(reactiveStop);
});

test('a map marker tap does not replace an open stop', () => {
	setPage(pageWithStop());
	render(MapExperience);

	capturedMapContainerProps.handleStopMarkerSelect(STOP_B);

	expect(pushState).not.toHaveBeenCalled();
});

test('tapping the marker a search result dropped does not replace an open stop', () => {
	setPage(pageWithStop());
	render(MapExperience);

	capturedSearchPaneProps.handleMapStopMarkerSelect(STOP_B);

	expect(pushState).not.toHaveBeenCalled();
});

test('picking a stop from search still replaces an open stop', () => {
	setPage(pageWithStop());
	render(MapExperience);

	capturedSearchPaneProps.handleStopMarkerSelect(STOP_B);

	expect(pushState).toHaveBeenCalledTimes(1);
	expect(pushState.mock.calls[0][1].stopData).toEqual(STOP_B);
});

function pageWithStop() {
	return {
		url: new URL('https://example.com/map/stops/1_75403'),
		params: {},
		route: { id: '/(map)' },
		state: { stopData: STOP },
		data: {}
	};
}

function pageWithoutStop() {
	return {
		url: new URL('https://example.com/'),
		params: {},
		route: { id: '/(map)' },
		state: {},
		data: {}
	};
}

test('clearing the selection resets the route flags an expanded row left behind', async () => {
	setPage(pageWithStop());
	render(MapExperience);

	// Expanding an arrival row: StopPane calls both of these.
	capturedSheetProps.tripSelected({
		detail: { tripId: 'trip_1', routeId: 'route_1', routeShortName: 'C' }
	});
	capturedSheetProps.handleUpdateRouteMap({ detail: { show: true } });
	await vi.waitFor(() => expect(capturedMapContainerProps.showRouteMap).toBe(true));

	// closePane pushes '/' — mocked, so drive the resulting page change ourselves.
	capturedSheetProps.closePane();
	setPage(pageWithoutStop());

	await vi.waitFor(() => {
		expect(capturedMapContainerProps.showRouteMap).toBe(false);
		expect(capturedMapContainerProps.isRouteSelected).toBe(false);
		expect(capturedMapContainerProps.selectedRoute).toBeNull();
		expect(capturedMapContainerProps.selectedTrip).toBeNull();
	});
});

test('expanding an arrival row shows its region time in the stop popup', () => {
	// 2026-03-08 is a spring-forward day in America/Los_Angeles, so the time since
	// midnight runs an hour behind the clock.
	env.PUBLIC_OBA_TIMEZONE = 'America/Los_Angeles';
	try {
		setPage(pageWithStop());
		render(MapExperience);
		const updatePopupContent = vi.fn();
		capturedMapContainerProps.mapProvider.updatePopupContent = updatePopupContent;

		capturedSheetProps.tripSelected({
			detail: {
				tripId: 'trip_1',
				routeId: 'route_1',
				routeShortName: 'C',
				predictedArrivalTime: Date.parse('2026-03-08T15:35:00-07:00'),
				scheduledArrivalTime: Date.parse('2026-03-08T15:34:00-07:00')
			}
		});
		expect(updatePopupContent).toHaveBeenLastCalledWith(STOP, 15 * 3600 + 35 * 60);

		// No prediction: falls back to the schedule.
		capturedSheetProps.tripSelected({
			detail: {
				tripId: 'trip_2',
				routeId: 'route_1',
				routeShortName: 'C',
				predictedArrivalTime: 0,
				scheduledArrivalTime: Date.parse('2026-11-28T16:05:00-08:00')
			}
		});
		expect(updatePopupContent).toHaveBeenLastCalledWith(STOP, 16 * 3600 + 5 * 60);
	} finally {
		delete env.PUBLIC_OBA_TIMEZONE;
	}
});

test('selecting a route from an open stop sheet survives the resulting stop-close teardown', async () => {
	setPage(pageWithStop());
	render(MapExperience);

	// Mirrors handleRouteSelected: stopSheetOpen is true, so it calls pushState('/', {})
	// (mocked — doesn't itself change the page store) and then synchronously sets
	// selectedRoute / currentModal / isRouteSelected. Svelte coalesces these into one
	// effect flush together with the page-store change we drive next, which is what
	// makes the framing effect's stop-close branch run with currentModal already
	// ROUTE — the exact scenario the guard exists for.
	const route = { id: 'route_1', shortName: 'C' };
	capturedSearchPaneProps.handleRouteSelected({
		route,
		polylines: [],
		stops: [],
		currentIntervalId: null
	});

	// Simulate the navigation handleRouteSelected's pushState('/', {}) triggers: the
	// stop id goes null, which is what runs the framing effect's else branch.
	setPage(pageWithoutStop());

	// The else branch is synchronous and unconditionally calls cleanupInfoWindow near
	// its top, before the route-flag lines run — waiting for that call is proof the
	// whole branch (including the flag resets under test) has finished executing, so
	// the assertions below can't pass on a stale, pre-effect snapshot of the state.
	await vi.waitFor(() => {
		expect(capturedMapContainerProps.mapProvider.cleanupInfoWindow).toHaveBeenCalled();
	});

	expect(capturedMapContainerProps.isRouteSelected).toBe(true);
	expect(capturedMapContainerProps.selectedRoute).toEqual(route);
});

// A route picked from search can still be loading its vehicles when the stop closes.
test('closing a stop leaves the polled vehicles alone', async () => {
	setPage(pageWithStop());
	render(MapExperience);

	// The framing effect needs a provider before it will run its teardown.
	const provider = {
		flyTo: vi.fn(),
		highlightMarker: vi.fn(),
		unHighlightMarker: vi.fn(),
		resetStopEmphasis: vi.fn(),
		setBasemapDimmed: vi.fn(),
		cleanupInfoWindow: vi.fn(),
		clearVehicleMarkers: vi.fn()
	};
	capturedMapContainerProps.mapProvider = provider;
	await tick();
	provider.clearVehicleMarkers.mockClear();
	clearVehicleMarkersMap.mockClear();

	setPage(pageWithoutStop());

	await vi.waitFor(() => expect(provider.unHighlightMarker).toHaveBeenCalled());
	expect(provider.clearVehicleMarkers).not.toHaveBeenCalled();
	expect(clearVehicleMarkersMap).not.toHaveBeenCalled();
});

async function renderWithOpenRoute() {
	setPage(pageWithoutStop());
	render(MapExperience);
	await tick();

	const provider = capturedMapContainerProps.mapProvider;
	capturedSearchPaneProps.handleRouteSelected({
		route: { id: 'route_1', shortName: 'C' },
		polylines: [],
		stops: [],
		currentIntervalId: null
	});
	await tick();

	provider.clearVehicleMarkers.mockClear();
	clearVehicleMarkersMap.mockClear();
	return provider;
}

test('closing RouteModal clears both map vehicle markers and vehicleMarkersMap', async () => {
	const provider = await renderWithOpenRoute();

	capturedRouteModalProps.closePane();
	await tick();

	expect(provider.clearVehicleMarkers).toHaveBeenCalledOnce();
	expect(clearVehicleMarkersMap).toHaveBeenCalledOnce();
	expect(capturedMapContainerProps.selectedRoute).toBeNull();
	expect(capturedMapContainerProps.isRouteSelected).toBe(false);
});

test('superseding RouteModal with a stop clears both map vehicle markers and vehicleMarkersMap', async () => {
	const provider = await renderWithOpenRoute();

	setPage(pageWithStop());
	await vi.waitFor(() => expect(provider.clearVehicleMarkers).toHaveBeenCalled());

	expect(clearVehicleMarkersMap).toHaveBeenCalledOnce();
	expect(capturedMapContainerProps.selectedRoute).toBeNull();
	expect(capturedMapContainerProps.isRouteSelected).toBe(false);
});

// Finding 2: the whole point of lifting stopArrivals is to feed activeRoutes and
// routeColors to MapContainer -- prove they actually arrive there, with the right
// shape, and that the arrivalsMatchSelection gate actually withholds them for a
// mismatched stop.
test('activeRoutes and routeColors reach MapContainer once a matching arrivals response lands', async () => {
	setPage(pageWithStop());
	render(MapExperience);

	// Deliberately unsorted, with a duplicate for route_a (later arrival) to prove
	// dedup keeps only the soonest.
	const payload = arrivalsPayload(STOP.id, [
		{ id: 'route_c', shortName: 'C Line', etaMin: 20 },
		{ id: 'route_a', shortName: '10', etaMin: 30 },
		{ id: 'route_a', shortName: '10', etaMin: 5 },
		{ id: 'route_b', shortName: '8', etaMin: 10 }
	]);
	capturedSheetProps.arrivalsAndDeparturesResponse = payload;

	await vi.waitFor(() => expect(capturedMapContainerProps.activeRoutes.length).toBe(3));

	// One entry per distinct route, soonest arrival first.
	expect(capturedMapContainerProps.activeRoutes.map((r) => r.id)).toEqual([
		'route_a',
		'route_b',
		'route_c'
	]);

	const colors = capturedMapContainerProps.routeColors;
	expect(colors.size).toBe(3);
	for (const route of capturedMapContainerProps.activeRoutes) {
		const routeColor = colors.get(route.id);
		expect(routeColor.line).toMatch(/^#/);
		expect(routeColor.badgeBg).toBe(routeColor.line.slice(1));
	}
});

// A busy stop has more routes than the map can show legibly.
test('the map draws the six soonest routes, plus the one the rider opens', async () => {
	setPage(pageWithStop());
	render(MapExperience);

	const routes = Array.from({ length: 9 }, (_, i) => ({
		id: `route_${i}`,
		shortName: `${i}`,
		etaMin: 5 + i
	}));
	const payload = arrivalsPayload(STOP.id, routes);
	for (const arrival of payload.data.entry.arrivalsAndDepartures) {
		arrival.tripStatus = {
			vehicleId: `bus_${arrival.routeId}`,
			activeTripId: arrival.tripId,
			position: { lat: 47.6, lon: -122.3 },
			predicted: true,
			lastUpdateTime: Date.now()
		};
	}
	capturedSheetProps.arrivalsAndDeparturesResponse = payload;

	const soonest = routes.slice(0, 6).map((r) => r.id);
	const drawn = () => capturedMapContainerProps.activeRoutes.map((r) => r.id);
	const withBuses = () => capturedMapContainerProps.stopVehicles.map((v) => v.routeId);
	await vi.waitFor(() => expect(drawn()).toEqual(soonest));
	expect(withBuses()).toEqual(soonest);
	expect(capturedSheetProps.mapRouteCount).toEqual({ shown: 6, total: 9 });
	const colorsBefore = new Map(capturedMapContainerProps.routeColors);

	const opened = payload.data.entry.arrivalsAndDepartures[8];
	capturedSheetProps.tripSelected({ detail: opened });
	await tick();

	expect(drawn()).toEqual([...soonest, 'route_8']);
	expect(withBuses()).toEqual([...soonest, 'route_8']);
	expect(capturedSheetProps.mapRouteCount).toEqual({ shown: 7, total: 9 });
	expect(new Map(capturedMapContainerProps.routeColors)).toEqual(colorsBefore);
});

test('a line keeps its color when a refresh swaps another route onto the map', async () => {
	setPage(pageWithStop());
	render(MapExperience);

	// The three off the map have the lower ids, so each would claim the shared
	// agency color on its way in.
	const ids = [200, 201, 202, 203, 204, 205, 100, 101, 102];
	const payload = (order) =>
		arrivalsPayload(
			STOP.id,
			order.map((id, i) => ({ id: `1_${id}`, shortName: `${id}`, etaMin: 5 + i, color: 'fdb71a' }))
		);
	const swaps = [6, 7, 8];
	capturedSheetProps.arrivalsAndDeparturesResponse = payload(ids);
	await vi.waitFor(() => expect(capturedMapContainerProps.activeRoutes.length).toBe(6));
	const before = new Map(capturedMapContainerProps.routeColors);

	for (const later of swaps) {
		const order = [...ids];
		[order[5], order[later]] = [order[later], order[5]];
		capturedSheetProps.arrivalsAndDeparturesResponse = payload(order);
		await vi.waitFor(() =>
			expect(capturedMapContainerProps.activeRoutes[5].id).toBe(`1_${ids[later]}`)
		);
		for (const id of ids.slice(0, 5)) {
			expect(capturedMapContainerProps.routeColors.get(`1_${id}`)).toEqual(before.get(`1_${id}`));
		}
	}
});

test('the sheet gets no route count when the map draws every route', async () => {
	setPage(pageWithStop());
	render(MapExperience);

	capturedSheetProps.arrivalsAndDeparturesResponse = arrivalsPayload(
		STOP.id,
		Array.from({ length: 6 }, (_, i) => ({ id: `route_${i}`, shortName: `${i}`, etaMin: 5 + i }))
	);

	await vi.waitFor(() => expect(capturedMapContainerProps.activeRoutes.length).toBe(6));
	expect(capturedSheetProps.mapRouteCount).toBeNull();
});

test('activeRoutes stays empty when the arrivals payload belongs to a different stop', async () => {
	setPage(pageWithStop());
	render(MapExperience);

	// stopId doesn't match the selected stop -- arrivalsMatchSelection must withhold it.
	const payload = arrivalsPayload(STOP_B.id, [{ id: 'route_a', shortName: '10', etaMin: 5 }]);
	capturedSheetProps.arrivalsAndDeparturesResponse = payload;

	await tick();

	expect(capturedMapContainerProps.activeRoutes).toEqual([]);
});

// Finding 1: switching stop A -> stop B used to null stopArrivals immediately, which
// emptied StopPane's routeById derived (fed from arrivalsAndDeparturesResponse) while
// its rendered rows -- a one-time $state seed -- stayed put showing A's rows. Result:
// A's badges flashed to RouteBadge's hardcoded gray for the ~300ms until B's arrivals
// landed. routeColors (what actually reaches the badges) must hold steady across that
// gap even though the map's activeRoutes is correctly withheld in the meantime.
test('routeColors does not go blank when the stop changes before the new arrivals land', async () => {
	setPage(pageWithStop());
	render(MapExperience);

	const payload = arrivalsPayload(STOP.id, [{ id: 'route_a', shortName: '10', etaMin: 5 }]);
	capturedSheetProps.arrivalsAndDeparturesResponse = payload;

	await vi.waitFor(() => expect(capturedMapContainerProps.routeColors.get('route_a')).toBeTruthy());
	const colorBefore = capturedMapContainerProps.routeColors.get('route_a');

	// Tap stop B. Its arrivals haven't fetched yet, so stopArrivals still holds A's
	// response -- which no longer matches the (now B) selection.
	setPage({
		url: new URL('https://example.com/map/stops/1_99999'),
		params: {},
		route: { id: '/(map)' },
		state: { stopData: STOP_B },
		data: {}
	});
	await tick();

	// The map is correctly withheld from drawing A's route around B's marker...
	expect(capturedMapContainerProps.activeRoutes).toEqual([]);
	// ...but the sheet is still showing A's rows, so A's badge color must not vanish.
	expect(capturedMapContainerProps.routeColors.get('route_a')).toEqual(colorBefore);
});

function pageWithOnDemandService(id = '5088_77652') {
	return {
		url: new URL(`https://example.com/map/ondemand/${id}`),
		params: {},
		route: { id: '/(map)' },
		state: { onDemandServiceId: id },
		data: {}
	};
}

test('renders the on-demand sheet for the service in page state', () => {
	setPage(pageWithOnDemandService());
	const { queryByTestId } = render(MapExperience);
	expect(queryByTestId('ondemand-sheet')).not.toBeNull();
	expect(queryByTestId('stop-bottom-sheet')).toBeNull();
	expect(capturedOnDemandSheetProps.serviceId).toBe('5088_77652');
});

test('closing the on-demand sheet pushes home', () => {
	setPage(pageWithOnDemandService());
	render(MapExperience);
	capturedOnDemandSheetProps.closePane();
	expect(pushState).toHaveBeenCalledWith('/', {});
});

test('selecting an on-demand service from the stop sheet pushes its path', () => {
	setPage(pageWithStop());
	render(MapExperience);
	capturedSheetProps.onOnDemandServiceSelect('5088_77652');
	expect(pushState).toHaveBeenCalledWith('/map/ondemand/5088_77652', {
		onDemandServiceId: '5088_77652'
	});
});

test('opening an on-demand sheet clears an open route modal', async () => {
	setPage(pageWithoutStop());
	const { queryByTestId } = render(MapExperience);
	capturedMapContainerProps.mapProvider = {
		clearAllPolylines: vi.fn(),
		removeStopMarkers: vi.fn(),
		clearVehicleMarkers: vi.fn()
	};
	capturedSearchPaneProps.handleRouteSelected({
		route: { id: 'r1', shortName: 'C' },
		polylines: [],
		stops: [],
		currentIntervalId: null
	});
	await tick();
	expect(capturedMapContainerProps.selectedRoute).not.toBeNull();
	setPage(pageWithOnDemandService());
	await vi.waitFor(() => expect(capturedMapContainerProps.selectedRoute).toBeNull());
	expect(capturedMapContainerProps.isRouteSelected).toBe(false);
	expect(queryByTestId('ondemand-sheet')).not.toBeNull();
	const provider = capturedMapContainerProps.mapProvider;
	expect(provider.clearAllPolylines).toHaveBeenCalled();
	expect(provider.removeStopMarkers).toHaveBeenCalled();
	expect(provider.clearVehicleMarkers).toHaveBeenCalled();
	expect(clearVehicleMarkersMap).toHaveBeenCalled();
});

test('opening an on-demand sheet gives it the stop sheet layout', async () => {
	setPage(pageWithoutStop());
	render(MapExperience);
	capturedMapContainerProps.mapProvider = {
		clearAllPolylines: vi.fn(),
		removeStopMarkers: vi.fn(),
		clearVehicleMarkers: vi.fn()
	};
	await tick();
	expect(capturedSearchPaneProps.mode).toBe('home');
	setPage(pageWithOnDemandService());
	await vi.waitFor(() => expect(capturedSearchPaneProps.mode).toBe('beside'));
	expect(capturedOnDemandSheetProps.snap).toBe('half');
});

test('picking a route while the on-demand sheet is open closes it and keeps the route', async () => {
	setPage(pageWithOnDemandService());
	render(MapExperience);
	capturedMapContainerProps.mapProvider = {
		clearAllPolylines: vi.fn(),
		removeStopMarkers: vi.fn(),
		clearVehicleMarkers: vi.fn(),
		cleanupInfoWindow: vi.fn()
	};
	await tick();
	const route = { id: 'route_1', shortName: 'C' };
	capturedSearchPaneProps.handleRouteSelected({
		route,
		polylines: [],
		stops: [],
		currentIntervalId: null
	});
	expect(pushState).toHaveBeenCalledWith('/', {});
	setPage(pageWithoutStop());
	await tick();
	expect(capturedMapContainerProps.selectedRoute).toEqual(route);
});

describe('the panels', () => {
	const route = { id: '1_44', shortName: '44' };
	const openRoute = () =>
		capturedSearchPaneProps.handleRouteSelected({
			route,
			polylines: [],
			stops: [],
			directions: [],
			currentIntervalId: null
		});

	beforeEach(() => {
		setPage(pageWithoutStop());
		capturedAllRoutesProps = null;
		capturedFavoritesProps = null;
	});

	test('the search pane makes way for one', async () => {
		render(MapExperience);
		expect(capturedSearchPaneProps.mode).toBe('home');
		capturedSearchPaneProps.handleViewAllRoutes();
		await tick();
		expect(capturedSearchPaneProps.mode).toBe('hidden');
		capturedAllRoutesProps.closePane();
		await tick();
		expect(capturedSearchPaneProps.mode).toBe('home');
		setPage(pageWithStop());
		await vi.waitFor(() => expect(capturedSearchPaneProps.mode).toBe('beside'));
	});

	test('the list stays up while the picked route loads, and back returns to it', async () => {
		render(MapExperience);
		capturedSearchPaneProps.handleViewAllRoutes();
		await tick();
		capturedAllRoutesProps.handleModalRouteClick(route);
		await tick();
		expect(capturedSearchPaneProps.mode).toBe('hidden');
		openRoute();
		await tick();
		expect(capturedRouteModalProps.selectedRoute).toEqual(route);

		capturedAllRoutesProps = null;
		capturedRouteModalProps.closePane();
		await tick();
		expect(capturedAllRoutesProps).not.toBeNull();
		capturedAllRoutesProps.closePane();
		await tick();
		expect(capturedSearchPaneProps.mode).toBe('home');
	});

	test('back from a favorite route returns to the favorites', async () => {
		render(MapExperience);
		capturedSearchPaneProps.handleViewFavorites();
		await tick();
		capturedFavoritesProps.onRouteClick({ type: 'route', ...route });
		openRoute();
		await tick();
		capturedFavoritesProps = null;
		capturedRouteModalProps.closePane();
		await tick();
		expect(capturedFavoritesProps).not.toBeNull();
	});

	test('back from a route found by searching returns home', async () => {
		render(MapExperience);
		openRoute();
		await tick();
		capturedRouteModalProps.closePane();
		await tick();
		expect(capturedSearchPaneProps.mode).toBe('home');
	});

	test('a stop in a route opens its arrivals', async () => {
		render(MapExperience);
		openRoute();
		await tick();
		capturedRouteModalProps.onStopSelect(STOP);
		expect(pushState).toHaveBeenCalledWith('/map/stops/1_75403', { stopData: STOP });
	});

	test('the trip form and its results share a panel, and back leaves both', async () => {
		render(MapExperience);
		window.dispatchEvent(new CustomEvent('planTripTabClicked'));
		await tick();
		expect(capturedSearchPaneProps.mode).toBe('hidden');
		capturedTripPlanModalProps.handleTripPlan({
			data: { plan: { itineraries: [{ duration: 600 }] }, error: null }
		});
		await tick();
		expect(capturedTripPlanModalProps.tripPlanAttempted).toBe(true);
		expect(capturedTripPlanModalProps.itineraries).toHaveLength(1);

		const opened = vi.fn();
		window.addEventListener('openStopsTab', opened);
		capturedTripPlanModalProps.closePane();
		window.removeEventListener('openStopsTab', opened);
		await tick();
		expect(opened).toHaveBeenCalledOnce();
		expect(capturedSearchPaneProps.mode).toBe('home');
		expect(capturedMapContainerProps.mapProvider.clearAllPolylines).toHaveBeenCalled();
	});

	test('a route opened over a trip takes its place, even while it is being planned', async () => {
		render(MapExperience);
		window.dispatchEvent(new CustomEvent('planTripTabClicked'));
		await tick();
		const { handleTripPlan } = capturedTripPlanModalProps;
		const planned = { data: { plan: { itineraries: [{ duration: 600 }] }, error: null } };
		handleTripPlan(planned);
		await tick();
		openRoute();
		handleTripPlan(planned);
		await tick();
		capturedTripPlanModalProps = null;
		capturedRouteModalProps.closePane();
		await tick();
		expect(capturedTripPlanModalProps.itineraries).toHaveLength(0);
		expect(capturedTripPlanModalProps.tripPlanAttempted).toBe(false);
	});

	test('a trip planned by the time a stop has taken its place is dropped', async () => {
		render(MapExperience);
		window.dispatchEvent(new CustomEvent('planTripTabClicked'));
		await tick();
		const { handleTripPlan } = capturedTripPlanModalProps;
		const home = get(pageStore);
		setPage(pageWithStop());
		await tick();
		handleTripPlan({ data: { plan: { itineraries: [{ duration: 600 }] }, error: null } });
		setPage(home);
		await tick();
		expect(capturedTripPlanModalProps.itineraries).toHaveLength(0);
		expect(capturedTripPlanModalProps.tripPlanAttempted).toBe(false);
	});

	test('a stop opened over a trip leaves no news of trips not found', async () => {
		render(MapExperience);
		window.dispatchEvent(new CustomEvent('planTripTabClicked'));
		await tick();
		capturedTripPlanModalProps.handleTripPlan({
			data: { plan: { itineraries: [{ duration: 600 }] }, error: null }
		});
		await tick();
		const home = get(pageStore);
		setPage(pageWithStop());
		await tick();
		setPage(home);
		await tick();
		expect(capturedTripPlanModalProps.itineraries).toHaveLength(0);
		expect(capturedTripPlanModalProps.tripPlanAttempted).toBe(false);
	});

	test('a stop opened from the map ends a search and any route it was loading', async () => {
		render(MapExperience);
		capturedSearchPaneProps.handleViewFavorites();
		await tick();
		capturedFavoritesProps.onRouteClick({ type: 'route', ...route });
		expect(searchPaneInstance.collapse).not.toHaveBeenCalled();
		setPage(pageWithStop());
		await tick();
		expect(searchPaneInstance.collapse).toHaveBeenCalledOnce();
	});

	test('an on-demand service opened from the map ends a search', async () => {
		render(MapExperience);
		await tick();
		expect(searchPaneInstance.collapse).not.toHaveBeenCalled();
		setPage(pageWithOnDemandService());
		await vi.waitFor(() => expect(searchPaneInstance.collapse).toHaveBeenCalledOnce());
	});

	test('a phone can search from the map while a panel is open', async () => {
		render(MapExperience);
		expect(screen.queryByRole('button', { name: 'search.search' })).not.toBeInTheDocument();
		setPage(pageWithStop());
		await fireEvent.click(await screen.findByRole('button', { name: 'search.search' }));
		expect(capturedSearchPaneProps.isExpanded).toBe(true);
	});

	test('Escape ends a search that covers a stop, and the stop never hears of it', async () => {
		setPage(pageWithStop());
		render(MapExperience);
		await tick();
		searchPaneInstance.collapse.mockClear();

		// Nothing covers the stop, so Escape is left for it.
		expect(await fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
		expect(searchPaneInstance.collapse).not.toHaveBeenCalled();

		capturedSearchPaneProps.isShowingResults = true;
		await tick();
		expect(await fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
		expect(searchPaneInstance.collapse).toHaveBeenCalledOnce();
	});

	test('an open route is redrawn when the theme changes', async () => {
		const changeTheme = (darkMode) =>
			window.dispatchEvent(new CustomEvent('themeChange', { detail: { darkMode } }));
		render(MapExperience);
		const recolor = vi.fn();
		capturedSearchPaneProps.handleRouteSelected({ route, polylines: [], stops: [], recolor });
		await tick();
		changeTheme(true);
		await tick();
		expect(recolor).toHaveBeenLastCalledWith(true);

		capturedRouteModalProps.closePane();
		await tick();
		recolor.mockClear();
		changeTheme(false);
		await tick();
		expect(recolor).not.toHaveBeenCalled();
	});
});

const MAP_ONLY_SURVEY = {
	id: 'map-1',
	show_on_map: true,
	show_on_stops: false,
	always_visible: true
};

const STOP_ONLY_SURVEY = {
	id: 'stop-1',
	show_on_map: false,
	show_on_stops: true,
	visible_stop_list: [STOP.id],
	always_visible: false
};

function mockSurveyFetches(surveysOrHandler) {
	global.fetch.mockImplementation(async (url) => {
		if (!String(url).startsWith('/api/oba/surveys')) {
			return { ok: false, status: 204 };
		}
		if (typeof surveysOrHandler === 'function') {
			return surveysOrHandler();
		}
		return { ok: true, status: 200, json: async () => ({ surveys: surveysOrHandler }) };
	});
}

test('restores the map survey when closing the stop sheet after opening a stop', async () => {
	mockSurveyFetches([MAP_ONLY_SURVEY]);

	setPage(pageWithoutStop());
	render(MapExperience);
	await vi.waitFor(() => expect(get(surveyStore)).toEqual(MAP_ONLY_SURVEY));

	setPage(pageWithStop());
	await vi.waitFor(() => expect(get(surveyStore)).toBeNull());

	capturedSheetProps.closePane();
	setPage(pageWithoutStop());
	await vi.waitFor(() => expect(get(surveyStore)).toEqual(MAP_ONLY_SURVEY));
});

test('restores the map survey on browser back from a stop with a stop-only survey', async () => {
	mockSurveyFetches([MAP_ONLY_SURVEY, STOP_ONLY_SURVEY]);

	setPage(pageWithoutStop());
	render(MapExperience);
	await vi.waitFor(() => expect(get(surveyStore)).toEqual(MAP_ONLY_SURVEY));

	setPage(pageWithStop());
	await vi.waitFor(() => expect(get(surveyStore)).toEqual(STOP_ONLY_SURVEY));

	// Simulate browser Back clearing page.state without invoking closePane().
	setPage(pageWithoutStop());
	await vi.waitFor(() => expect(get(surveyStore)).toEqual(MAP_ONLY_SURVEY));
});

test('keeps the map survey if a slow stop survey fetch settles after closing the stop', async () => {
	let surveyFetchCount = 0;
	let resolveSlowStopSurvey;
	const slowStopSurveyPromise = new Promise((resolve) => {
		resolveSlowStopSurvey = resolve;
	});

	mockSurveyFetches(() => {
		surveyFetchCount += 1;
		if (surveyFetchCount === 2) {
			return slowStopSurveyPromise;
		}
		return { ok: true, status: 200, json: async () => ({ surveys: [MAP_ONLY_SURVEY] }) };
	});

	setPage(pageWithoutStop());
	render(MapExperience);
	await vi.waitFor(() => expect(get(surveyStore)).toEqual(MAP_ONLY_SURVEY));

	setPage(pageWithStop());
	await vi.waitFor(() => expect(surveyFetchCount).toBe(2));

	capturedSheetProps.closePane();
	setPage(pageWithoutStop());
	await vi.waitFor(() => expect(surveyFetchCount).toBe(3));
	await tick();

	resolveSlowStopSurvey({
		ok: true,
		status: 200,
		json: async () => ({ surveys: [MAP_ONLY_SURVEY, STOP_ONLY_SURVEY] })
	});
	await Promise.resolve();
	await tick();

	expect(get(surveyStore)).toEqual(MAP_ONLY_SURVEY);
});

function emptyMapPage() {
	return {
		url: new URL('https://example.com/'),
		params: {},
		route: { id: '/(map)' },
		state: {},
		data: {}
	};
}

// pushState is mocked, so mirror what SvelteKit does with the shallow route: the
// page store now carries the pushed state.
function followPushState() {
	pushState.mockImplementationOnce((url, state) => {
		setPage({ ...emptyMapPage(), url: new URL(`https://example.com${url}`), state });
	});
}

test('a favorite saved without routeIds opens at once, then gets the full stop', async () => {
	setPage(emptyMapPage());
	render(MapExperience);
	capturedMapContainerProps.mapProvider = {
		...capturedMapContainerProps.mapProvider,
		addMarker: vi.fn()
	};
	await tick();
	const fullStop = { ...STOP, routeIds: ['1_100479'] };
	preloadData.mockResolvedValueOnce({ type: 'loaded', status: 200, data: { stopData: fullStop } });
	followPushState();

	capturedSearchPaneProps.handleViewFavorites();
	await tick();
	await capturedFavoritesProps.onStopClick({ type: 'stop', ...STOP });

	expect(pushState).toHaveBeenCalledTimes(1);
	expect(pushState.mock.calls[0][1].stopData).toEqual({ type: 'stop', ...STOP });
	expect(preloadData).toHaveBeenCalledWith('/map/stops/1_75403');
	expect(replaceState).toHaveBeenCalledWith('/map/stops/1_75403', { stopData: fullStop });
});

test('a favorite that already has routeIds is still refreshed with the full stop', async () => {
	setPage(emptyMapPage());
	render(MapExperience);
	capturedMapContainerProps.mapProvider = {
		...capturedMapContainerProps.mapProvider,
		addMarker: vi.fn()
	};
	await tick();
	const fullStop = { ...STOP, routeIds: ['1_100479'], onDemandServiceIds: ['1_flex'] };
	preloadData.mockResolvedValueOnce({ type: 'loaded', status: 200, data: { stopData: fullStop } });
	followPushState();

	capturedSearchPaneProps.handleViewFavorites();
	await tick();
	await capturedFavoritesProps.onStopClick({ type: 'stop', ...STOP, routeIds: ['1_100479'] });

	expect(pushState).toHaveBeenCalledTimes(1);
	expect(preloadData).toHaveBeenCalledWith('/map/stops/1_75403');
	expect(replaceState).toHaveBeenCalledWith('/map/stops/1_75403', { stopData: fullStop });
});

test('a slow stop load does not replace a stop the rider has since switched to', async () => {
	setPage(emptyMapPage());
	render(MapExperience);
	capturedMapContainerProps.mapProvider = {
		...capturedMapContainerProps.mapProvider,
		addMarker: vi.fn()
	};
	await tick();
	preloadData.mockImplementationOnce(async () => {
		// The rider opened another stop while this one was loading.
		setPage({ ...emptyMapPage(), state: { stopData: STOP_B } });
		return { type: 'loaded', status: 200, data: { stopData: { ...STOP, routeIds: ['1_1'] } } };
	});
	followPushState();

	capturedSearchPaneProps.handleViewFavorites();
	await tick();
	await capturedFavoritesProps.onStopClick({ type: 'stop', ...STOP });

	expect(replaceState).not.toHaveBeenCalledWith('/map/stops/1_75403', expect.anything());
});

test('a shared stop link is framed only once the map can move', async () => {
	mapStartsReady = false;
	try {
		setPage(pageWithStop());
		render(MapExperience);
		await tick();
		const provider = capturedMapContainerProps.mapProvider;
		expect(provider.flyTo).not.toHaveBeenCalled();

		capturedMapContainerProps.onMapReady();

		await vi.waitFor(() => expect(provider.flyTo).toHaveBeenCalledOnce());
		expect(provider.flyTo.mock.calls[0][3]).toMatchObject({ animate: false });
	} finally {
		mapStartsReady = true;
	}
});

test('closing a shared stop before the map is ready clears its expanded arrival', async () => {
	mapStartsReady = false;
	try {
		setPage(pageWithStop());
		render(MapExperience);
		await tick();
		capturedSheetProps.tripSelected({
			detail: { tripId: '1_trip', routeId: '1_100', routeShortName: '10' }
		});
		capturedSheetProps.handleUpdateRouteMap({ detail: { show: true } });
		await tick();
		expect(capturedMapContainerProps.showRouteMap).toBe(true);

		setPage(emptyMapPage());
		await tick();
		capturedMapContainerProps.onMapReady();
		await tick();

		expect(capturedMapContainerProps.selectedTrip).toBeNull();
		expect(capturedMapContainerProps.selectedRoute).toBeNull();
		expect(capturedMapContainerProps.isRouteSelected).toBe(false);
		expect(capturedMapContainerProps.showRouteMap).toBe(false);
		expect(capturedMapContainerProps.mapProvider.flyTo).not.toHaveBeenCalled();
	} finally {
		mapStartsReady = true;
	}
});

describe('a bus and its arrival', () => {
	const setUp = async ({ narrow = false, busAt = { lat: 47.605, lon: -122.3 } } = {}) => {
		window.matchMedia = vi.fn(() => ({
			matches: narrow,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn()
		}));
		setPage(pageWithStop());
		render(MapExperience);
		const payload = arrivalsPayload(STOP.id, [
			{ id: 'route_a', shortName: 'A', etaMin: 5 },
			{ id: 'route_b', shortName: 'B', etaMin: 9 }
		]);
		for (const arrival of payload.data.entry.arrivalsAndDepartures) {
			arrival.vehicleId = `bus_${arrival.routeId}`;
			arrival.tripStatus = {
				vehicleId: arrival.vehicleId,
				activeTripId: arrival.tripId,
				position: busAt,
				predicted: true,
				lastUpdateTime: Date.now()
			};
		}
		capturedSheetProps.arrivalsAndDeparturesResponse = payload;
		await vi.waitFor(() => expect(capturedMapContainerProps.stopVehicles).toHaveLength(2));
		const provider = capturedMapContainerProps.mapProvider;
		provider.fitToBounds = vi.fn();
		provider.flyTo.mockClear();
		const [arrivalA, arrivalB] = payload.data.entry.arrivalsAndDepartures;
		// What StopPane does when it's told to open an arrival.
		sheetInstance.openArrivalOf.mockImplementation((key) =>
			capturedSheetProps.tripSelected({
				detail: key === arrivalA.vehicleId ? arrivalA : arrivalB
			})
		);
		return { provider, arrivalA, arrivalB, vehicle: capturedMapContainerProps.stopVehicles[0] };
	};
	const map = () => capturedMapContainerProps;

	test('picking a bus opens its arrival and its card, and holds the map still', async () => {
		const { provider, vehicle } = await setUp();
		map().onVehicleSelect(vehicle);
		await tick();

		expect(sheetInstance.openArrivalOf).toHaveBeenCalledWith('bus_route_a');
		expect(map().cardVehicleKey).toBe('bus_route_a');
		expect(provider.fitToBounds).not.toHaveBeenCalled();
		expect(provider.flyTo).not.toHaveBeenCalled();
	});

	test('picking a bus ends a search that covers the stop', async () => {
		const { vehicle } = await setUp();
		searchPaneInstance.collapse.mockClear();
		capturedSearchPaneProps.isShowingResults = true;
		await tick();
		map().onVehicleSelect(vehicle);
		expect(searchPaneInstance.collapse).toHaveBeenCalledOnce();
		await vi.waitFor(() => expect(map().cardVehicleKey).toBe('bus_route_a'));
		expect(sheetInstance.openArrivalOf).toHaveBeenCalledWith('bus_route_a');
	});

	test('on a phone the arrival says it all, so there is no card', async () => {
		const { vehicle } = await setUp({ narrow: true });
		capturedSheetProps.snap = 'peek';
		map().onVehicleSelect(vehicle);
		await tick();

		expect(sheetInstance.openArrivalOf).toHaveBeenCalledWith('bus_route_a');
		expect(map().cardVehicleKey).toBeNull();
		expect(capturedSheetProps.snap).toBe('half');
	});

	test('the card goes when it is closed, on Escape, or when another arrival is opened', async () => {
		const { vehicle, arrivalB } = await setUp();
		const open = async () => {
			map().onVehicleSelect(vehicle);
			await tick();
			expect(map().cardVehicleKey).toBe('bus_route_a');
		};

		await open();
		map().onCardClose();
		await tick();
		expect(map().cardVehicleKey).toBeNull();
		expect(capturedSheetProps.onEscape()).toBe(false);

		await open();
		expect(capturedSheetProps.onEscape()).toBe(true);
		await tick();
		expect(map().cardVehicleKey).toBeNull();

		await open();
		capturedSheetProps.tripSelected({ detail: arrivalB });
		await tick();
		expect(map().cardVehicleKey).toBeNull();
	});

	test('pointing at either one marks the other', async () => {
		await setUp();
		capturedSheetProps.onArrivalPoint('bus_route_b');
		await tick();
		expect(map().pointedVehicleKey).toBe('bus_route_b');

		map().onVehiclePoint('bus_route_a');
		await tick();
		expect(capturedSheetProps.pointedVehicleKey).toBe('bus_route_a');
	});

	test('opening an arrival shows its bus and the stop together', async () => {
		const { provider, arrivalA } = await setUp();
		capturedSheetProps.tripSelected({ detail: arrivalA });
		await tick();

		const [bounds] = provider.fitToBounds.mock.calls[0];
		expect(bounds.north).toBeGreaterThanOrEqual(47.605);
		expect(bounds.south).toBeLessThanOrEqual(STOP.lat);
		expect(screen.queryByText(/map.vehicle_distance/)).toBeNull();
	});

	test('a bus too far away is offered, not flown to', async () => {
		const { provider, arrivalA } = await setUp({ busAt: { lat: 47.7, lon: -122.3 } });
		capturedSheetProps.tripSelected({ detail: arrivalA });
		await tick();
		expect(provider.fitToBounds).not.toHaveBeenCalled();
		expect(screen.getByText('map.vehicle_distance')).toBeInTheDocument();

		await fireEvent.click(screen.getByRole('button', { name: 'map.show_on_map' }));
		expect(provider.fitToBounds).toHaveBeenCalledTimes(1);

		await fireEvent.click(screen.getByRole('button', { name: 'map.back_to_stop' }));
		expect(provider.flyTo).toHaveBeenCalledWith(STOP.lat, STOP.lon, 16, expect.anything());

		capturedSheetProps.tripSelected({ detail: null });
		await tick();
		expect(screen.queryByText('map.vehicle_distance')).toBeNull();
	});

	test('on a phone the offer stays off a search and a full-height sheet', async () => {
		const { arrivalA } = await setUp({ narrow: true, busAt: { lat: 47.7, lon: -122.3 } });
		capturedSheetProps.snap = 'half';
		capturedSheetProps.tripSelected({ detail: arrivalA });
		await tick();
		expect(screen.getByText('map.vehicle_distance')).toBeInTheDocument();

		capturedSheetProps.snap = 'full';
		await tick();
		expect(screen.queryByText('map.vehicle_distance')).toBeNull();

		capturedSheetProps.snap = 'half';
		capturedSearchPaneProps.isExpanded = true;
		await tick();
		expect(screen.queryByText('map.vehicle_distance')).toBeNull();
	});
});

describe('the first frame of a shared link', () => {
	function coldLoad(data) {
		return {
			url: new URL('https://example.com/map/stops/1_75403'),
			params: {},
			route: { id: '/(map)' },
			state: {},
			data
		};
	}

	test('has the panel of its stop before the history state does', async () => {
		setPage(coldLoad({ stopData: STOP }));
		const { queryByTestId } = render(MapExperience);
		expect(queryByTestId('stop-bottom-sheet')).not.toBeNull();
		expect(capturedSheetProps.stop).toEqual(STOP);

		// Once that has taken over, closing the stop isn't undone by the page's data.
		setPage({ ...coldLoad({ stopData: STOP }), state: { stopData: STOP } });
		await tick();
		setPage(coldLoad({ stopData: STOP }));
		await tick();
		expect(capturedMapContainerProps.stop).toBeNull();
	});

	test('has the panel of its on-demand service', () => {
		setPage(coldLoad({ onDemandServiceId: 'service_1' }));
		const { queryByTestId } = render(MapExperience);
		expect(queryByTestId('ondemand-sheet')).not.toBeNull();
	});
});

function useNarrowViewport() {
	const originalMatchMedia = window.matchMedia;
	window.matchMedia = vi.fn(() => ({
		matches: true,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn()
	}));
	return () => {
		window.matchMedia = originalMatchMedia;
	};
}

async function openMobilePlanWithItinerary() {
	const restoreViewport = useNarrowViewport();
	setPage(emptyMapPage());
	render(MapExperience);
	const provider = {
		...capturedMapContainerProps.mapProvider,
		addMarker: vi.fn()
	};
	capturedMapContainerProps.mapProvider = provider;
	await tick();

	window.dispatchEvent(new CustomEvent('planTripTabClicked'));
	await tick();

	capturedTripPlanModalProps.handleTripPlan({
		data: { plan: { itineraries: [{ duration: 600 }] }, error: null }
	});
	await tick();
	expect(capturedSearchPaneProps.mode).toBe('hidden');
	expect(capturedTripPlanModalProps.itineraries).toHaveLength(1);

	return { provider, restoreViewport };
}

test('selecting a favorite stop from the Plan tab exits trip-plan mode on mobile', async () => {
	const { provider, restoreViewport } = await openMobilePlanWithItinerary();
	let dispatch;
	const order = [];
	const simulateSearchPane = () => {
		window.dispatchEvent(new CustomEvent('tripPlanModalClosed'));
		window.dispatchEvent(new CustomEvent('tabSwitched', { detail: { activeTab: 'stops' } }));
	};
	try {
		const favoriteStop = { type: 'stop', ...STOP, routeIds: ['1_100479'] };
		preloadData.mockResolvedValueOnce({
			type: 'loaded',
			status: 200,
			data: { stopData: favoriteStop }
		});
		pushState.mockImplementationOnce((url, state) => {
			order.push('pushState');
			setPage({ ...emptyMapPage(), url: new URL(`https://example.com${url}`), state });
		});
		window.addEventListener('openStopsTab', simulateSearchPane);
		window.addEventListener('openStopsTab', () => order.push('openStopsTab'), { once: true });
		dispatch = vi.spyOn(window, 'dispatchEvent');
		capturedTripPlanModalProps = null;

		await capturedSearchPaneProps.handleFavoriteStopClick(favoriteStop);
		await tick();

		const dispatchedTypes = dispatch.mock.calls.map(([event]) => event.type);
		expect(dispatchedTypes).toContain('openStopsTab');
		expect(dispatchedTypes).toContain('tabSwitched');
		expect(dispatchedTypes).toContain('tripPlanModalClosed');
		expect(order.indexOf('openStopsTab')).toBeLessThan(order.indexOf('pushState'));
		expect(capturedSearchPaneProps.mode).toBe('beside');
		expect(capturedTripPlanModalProps).toBeNull();
		expect(provider.clearAllPolylines).toHaveBeenCalled();

		await fireEvent.click(screen.getByRole('button', { name: 'search.search' }));
		await tick();
		expect(capturedSearchPaneProps.isExpanded).toBe(true);

		capturedTripPlanModalProps = null;
		capturedSheetProps.closePane();
		setPage(emptyMapPage());
		await tick();
		expect(capturedSearchPaneProps.mode).toBe('home');
		expect(capturedTripPlanModalProps).toBeNull();
	} finally {
		window.removeEventListener('openStopsTab', simulateSearchPane);
		dispatch?.mockRestore();
		restoreViewport();
	}
});

test('favorite stop exits Plan tab via fallback when SearchPane does not handle openStopsTab', async () => {
	const { provider, restoreViewport } = await openMobilePlanWithItinerary();
	let dispatch;
	const order = [];
	try {
		const favoriteStop = { type: 'stop', ...STOP, routeIds: ['1_100479'] };
		preloadData.mockResolvedValueOnce({
			type: 'loaded',
			status: 200,
			data: { stopData: favoriteStop }
		});
		pushState.mockImplementationOnce((url, state) => {
			order.push('pushState');
			setPage({ ...emptyMapPage(), url: new URL(`https://example.com${url}`), state });
		});
		window.addEventListener('openStopsTab', () => order.push('openStopsTab'), { once: true });
		dispatch = vi.spyOn(window, 'dispatchEvent');
		capturedTripPlanModalProps = null;

		await capturedSearchPaneProps.handleFavoriteStopClick(favoriteStop);
		await tick();

		const dispatchedTypes = dispatch.mock.calls.map(([event]) => event.type);
		expect(dispatchedTypes).toContain('openStopsTab');
		expect(dispatchedTypes).toContain('tabSwitched');
		expect(dispatchedTypes).toContain('tripPlanModalClosed');
		expect(order.indexOf('openStopsTab')).toBeLessThan(order.indexOf('pushState'));
		expect(capturedSearchPaneProps.mode).toBe('beside');
		expect(capturedTripPlanModalProps).toBeNull();
		expect(provider.clearAllPolylines).toHaveBeenCalled();
	} finally {
		dispatch?.mockRestore();
		restoreViewport();
	}
});

test('selecting a favorite route from the Plan tab exits trip-plan mode before opening the route', async () => {
	const { provider, restoreViewport } = await openMobilePlanWithItinerary();
	let dispatch;
	const simulateSearchPane = () => {
		window.dispatchEvent(new CustomEvent('tripPlanModalClosed'));
		window.dispatchEvent(new CustomEvent('tabSwitched', { detail: { activeTab: 'stops' } }));
	};
	try {
		window.addEventListener('openStopsTab', simulateSearchPane);
		dispatch = vi.spyOn(window, 'dispatchEvent');
		capturedTripPlanModalProps = null;

		capturedSearchPaneProps.handleFavoriteRouteClick({
			type: 'route',
			id: 'route_40',
			shortName: '40',
			description: 'Northgate',
			routeType: 3
		});
		await tick();

		const dispatchedTypes = dispatch.mock.calls.map(([event]) => event.type);
		expect(dispatchedTypes).toContain('openStopsTab');
		expect(dispatchedTypes).toContain('tabSwitched');
		expect(dispatchedTypes).toContain('tripPlanModalClosed');
		expect(dispatchedTypes.indexOf('openStopsTab')).toBeLessThan(
			dispatchedTypes.indexOf('routeSelectedFromModal')
		);
		expect(capturedSearchPaneProps.mode).toBe('home');
		expect(capturedTripPlanModalProps).toBeNull();
		expect(provider.clearAllPolylines).toHaveBeenCalled();

		capturedSearchPaneProps.handleRouteSelected({
			route: { id: 'route_40', shortName: '40' },
			polylines: [],
			stops: [],
			currentIntervalId: null
		});
		await tick();
		expect(capturedSearchPaneProps.mode).toBe('hidden');

		capturedTripPlanModalProps = null;
		capturedRouteModalProps.closePane();
		await tick();
		expect(capturedSearchPaneProps.mode).toBe('home');
		expect(capturedTripPlanModalProps).toBeNull();
	} finally {
		window.removeEventListener('openStopsTab', simulateSearchPane);
		dispatch?.mockRestore();
		restoreViewport();
	}
});

test('selecting a favorite from the Stops tab does not emit tabSwitched or clear overlays', async () => {
	setPage(emptyMapPage());
	render(MapExperience);
	capturedMapContainerProps.mapProvider = {
		...capturedMapContainerProps.mapProvider,
		addMarker: vi.fn()
	};
	await tick();

	const dispatch = vi.spyOn(window, 'dispatchEvent');
	try {
		capturedSearchPaneProps.handleFavoriteRouteClick({
			type: 'route',
			id: 'route_40',
			shortName: '40',
			description: 'Northgate',
			routeType: 3
		});

		const dispatchedTypes = dispatch.mock.calls.map(([event]) => event.type);
		expect(dispatchedTypes).toContain('openStopsTab');
		expect(dispatchedTypes).not.toContain('tabSwitched');
		expect(dispatchedTypes).not.toContain('tripPlanModalClosed');
		expect(capturedMapContainerProps.mapProvider.clearAllPolylines).not.toHaveBeenCalled();
	} finally {
		dispatch.mockRestore();
	}
});
