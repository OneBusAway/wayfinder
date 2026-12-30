/* eslint-disable no-restricted-syntax */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { expect, test, describe, vi, beforeEach, afterEach } from 'vitest';
import { createMockStore } from '../../../tests/helpers/test-utils.js';
import { notifyRouteLoadFailed } from '$lib/routeNotifications';
import { fetchAndUpdateVehiclesForRoutes, removePolledVehicleMarkers } from '$lib/vehicleUtils';
import { favorites } from '$stores/favoritesStore';
import { isMapLoaded } from '$stores/mapStore';
import { answeredSurveys } from '$stores/surveyStore';
import * as navigation from '$app/navigation';
import SearchPane from '../SearchPane.svelte';

vi.mock('$app/environment', () => ({
	browser: true,
	dev: false,
	building: false,
	version: '1.0.0'
}));

vi.mock('$app/navigation', () => ({
	replaceState: vi.fn(),
	pushState: vi.fn(),
	goto: vi.fn()
}));

// Mock dependencies
vi.mock('$lib/Insights', () => ({
	default: {
		reportSearchQuery: vi.fn()
	}
}));

vi.mock('$lib/routeNotifications', () => ({
	notifyRouteLoadFailed: vi.fn(() => 1),
	notifyPartialRouteShape: vi.fn(() => 2)
}));

vi.mock('$lib/vehicleUtils', () => ({
	clearVehicleMarkersMap: vi.fn(),
	removePolledVehicleMarkers: vi.fn(),
	fetchAndUpdateVehiclesForRoutes: vi.fn(async () => ({
		intervalId: 'interval-id-123',
		refresh: vi.fn()
	}))
}));

vi.mock('$lib/mathUtils', () => ({
	calcDistanceBetweenTwoPoints: () => 0,
	calculateMidpoint: vi.fn().mockReturnValue({ lat: 47.6062, lon: -122.3321 })
}));

vi.mock('$config/routeConfig', async () => {
	const { faBus } = await import('@fortawesome/free-solid-svg-icons');
	return {
		prioritizedRouteTypeForDisplay: vi.fn().mockReturnValue(faBus)
	};
});

vi.mock('$stores/mapStore', () => ({
	isMapLoaded: createMockStore(true)
}));

vi.mock('$stores/surveyStore', () => ({
	surveyStore: createMockStore({ id: 'survey-1', title: 'Test Survey' }),
	answeredSurveys: createMockStore({ 'survey-1': false })
}));

// Mutable so individual tests can simulate opening the app with a shared-trip
// URL (?from=...&to=...) without re-declaring the mock per test file.
let mockPublicEnv = { PUBLIC_OTP_SERVER_URL: 'https://otp.example.com' };
vi.mock('$env/dynamic/public', () => ({
	get env() {
		return mockPublicEnv;
	}
}));

let mockPageUrl = new URL('https://example.com/');
vi.mock('$app/stores', () => ({
	page: {
		subscribe: vi.fn((fn) => {
			fn({ url: mockPageUrl });
			return () => {};
		})
	}
}));

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

/** The rider goes back from the trip planner, which MapExperience announces. */
function leaveTripPlanner() {
	const registration = vi
		.mocked(global.addEventListener)
		.mock.calls.findLast(([type]) => type === 'openStopsTab');
	registration[1]();
}

describe('SearchPane', () => {
	let mockProps;
	let mockMapProvider;
	let mockFetch;

	beforeEach(() => {
		mockPageUrl = new URL('https://example.com/');
		mockPublicEnv = { PUBLIC_OTP_SERVER_URL: 'https://otp.example.com' };

		// Mock map provider
		mockMapProvider = {
			panTo: vi.fn(),
			setZoom: vi.fn(),
			flyTo: vi.fn(),
			createPolyline: vi.fn().mockReturnValue('polyline-mock'),
			addStopRouteMarker: vi.fn(),
			clearVehicleMarkers: vi.fn(),
			clearAllPolylines: vi.fn(),
			removePolyline: vi.fn(),
			removeStopMarkers: vi.fn(),
			addMarker: vi.fn()
		};

		// Mock props
		mockProps = {
			clearPolylines: vi.fn(),
			clearTripItineraries: vi.fn(),
			handleRouteSelected: vi.fn(),
			handleViewAllRoutes: vi.fn(),
			handleViewFavorites: vi.fn(),
			handleStopMarkerSelect: vi.fn(),
			handleTripPlan: vi.fn(),
			mapProvider: mockMapProvider,
			childContent: () => 'Survey Content'
		};

		// Mock fetch globally
		mockFetch = vi.fn().mockResolvedValue({
			ok: true,
			json: vi.fn().mockResolvedValue({
				results: [
					{
						id: 'stop-123',
						name: 'Test Stop for query',
						type: 'stop',
						lat: 47.6062,
						lon: -122.3321
					}
				]
			})
		});
		global.fetch = mockFetch;

		// Mock window.addEventListener
		global.addEventListener = vi.fn();
		global.removeEventListener = vi.fn();
		global.dispatchEvent = vi.fn();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	describe('the home panel', () => {
		test('offers a search, and everything else a rider can open', async () => {
			const user = userEvent.setup();
			favorites.add({ type: 'route', id: '1_10' });
			const handleViewFavorites = vi.fn();
			render(SearchPane, { props: { ...mockProps, handleViewFavorites } });

			// Only for screen readers: the search field says as much to everyone else.
			expect(screen.getByRole('heading', { name: 'Find Your Stop' })).toHaveClass('sr-only');
			expect(screen.getByRole('textbox', { name: 'Search' })).toBeInTheDocument();
			await user.click(screen.getByRole('button', { name: 'All Routes' }));
			expect(mockProps.handleViewAllRoutes).toHaveBeenCalledOnce();
			await user.click(screen.getByRole('button', { name: 'See All (Favorites)' }));
			expect(handleViewFavorites).toHaveBeenCalledOnce();
			await user.click(screen.getByRole('button', { name: 'Plan a Trip' }));
			expect(global.dispatchEvent).toHaveBeenCalledWith(
				expect.objectContaining({ type: 'planTripTabClicked' })
			);
		});

		test('lists the latest favorites, and opens them', async () => {
			const user = userEvent.setup();
			favorites.clearAll();
			for (const id of ['1_1', '1_2', '1_3']) {
				favorites.add({ type: 'stop', id, name: `Stop at ${id}`, lat: 47.6, lon: -122.3 });
			}
			favorites.add({ type: 'route', id: '1_10', shortName: '10', longName: 'Capitol Hill' });
			const handleFavoriteStopClick = vi.fn();
			const handleFavoriteRouteClick = vi.fn();
			render(SearchPane, {
				props: { ...mockProps, handleFavoriteStopClick, handleFavoriteRouteClick }
			});

			expect(screen.queryByText('Stop at 1_1')).not.toBeInTheDocument();
			await user.click(screen.getByRole('button', { name: /Stop at 1_3/ }));
			expect(handleFavoriteStopClick.mock.lastCall[0]).toMatchObject({ id: '1_3' });
			await user.click(screen.getByRole('button', { name: /Capitol Hill/ }));
			expect(handleFavoriteRouteClick.mock.lastCall[0]).toMatchObject({ id: '1_10' });
			favorites.clearAll();
		});

		test('a saved route waits for the map it is drawn on', async () => {
			favorites.clearAll();
			favorites.add({ type: 'route', id: '1_10', shortName: '10', longName: 'Capitol Hill' });
			isMapLoaded.set(false);
			render(SearchPane, { props: mockProps });
			const row = screen.getByRole('button', { name: /Capitol Hill/ });
			expect(row).toBeDisabled();
			isMapLoaded.set(true);
			await waitFor(() => expect(row).toBeEnabled());
			favorites.clearAll();
		});

		test('has no favorites section until there are favorites', async () => {
			favorites.clearAll();
			render(SearchPane, { props: mockProps });
			expect(screen.queryByRole('heading', { name: 'Favorites' })).not.toBeInTheDocument();
			expect(screen.queryByRole('button', { name: /See All/ })).not.toBeInTheDocument();

			favorites.add({ type: 'route', id: '1_10', shortName: '10', longName: 'Capitol Hill' });
			expect(await screen.findByRole('heading', { name: 'Favorites' })).toBeInTheDocument();
			favorites.clearAll();
		});

		test('has no trip planner without a server for it', () => {
			mockPublicEnv = { PUBLIC_OTP_SERVER_URL: '' };
			render(SearchPane, { props: mockProps });
			expect(screen.queryByRole('button', { name: 'Plan a Trip' })).not.toBeInTheDocument();
			expect(screen.getByRole('button', { name: 'All Routes' })).toBeInTheDocument();
		});

		test('results take the place of the list until the search is cleared', async () => {
			const user = userEvent.setup();
			mockFetch.mockResolvedValue({
				ok: true,
				json: async () => ({
					query: 'jackson',
					routes: [{ id: '1_7', shortName: '7', longName: 'Rainier Beach', type: 3 }],
					stops: [{ id: '1_1', name: 'S Jackson St', code: '1', direction: 'E', lat: 1, lon: 1 }],
					location: {
						formatted_address: 'Jackson Park',
						geometry: { location: { lat: 1, lng: 1 } }
					}
				})
			});
			render(SearchPane, { props: mockProps });
			await user.type(screen.getByRole('textbox'), 'jackson{Enter}');

			expect(await screen.findByRole('heading', { name: 'Stops' })).toBeInTheDocument();
			expect(screen.getByRole('heading', { name: 'Routes' })).toBeInTheDocument();
			expect(screen.getByRole('heading', { name: 'Places' })).toBeInTheDocument();
			expect(screen.getByText('Stop 1, eastbound')).toBeInTheDocument();
			expect(screen.queryByRole('button', { name: 'All Routes' })).not.toBeInTheDocument();

			await user.click(screen.getByRole('button', { name: 'Clear' }));
			expect(screen.queryByText('S Jackson St')).not.toBeInTheDocument();
			expect(screen.getByRole('button', { name: 'All Routes' })).toBeInTheDocument();
		});
	});

	describe('beside an open stop', () => {
		test('is only a search and a way to the trip planner', () => {
			render(SearchPane, { props: { ...mockProps, mode: 'beside' } });
			expect(screen.queryByRole('heading')).not.toBeInTheDocument();
			expect(screen.queryByRole('button', { name: 'All Routes' })).not.toBeInTheDocument();
			expect(screen.getByRole('button', { name: 'Plan a Trip' })).toBeInTheDocument();
			// A phone has no room for it there until the rider asks for it.
			expect(screen.getByTestId('search-pane')).toHaveClass('max-md:hidden');
		});

		test('still offers a survey, and hides an empty list of results', () => {
			const resultsLayer = () =>
				screen.getByTestId('search-pane').querySelector('.panel-layer[data-ahead]');
			const { unmount } = render(SearchPane, { props: { ...mockProps, mode: 'beside' } });
			expect(resultsLayer()).not.toHaveAttribute('data-away');
			unmount();

			answeredSurveys.set({ 'survey-1': true });
			render(SearchPane, { props: { ...mockProps, mode: 'beside' } });
			expect(resultsLayer()).toHaveAttribute('data-away');
			answeredSurveys.set({ 'survey-1': false });
		});

		test('starts a trip planned from there at the stop', async () => {
			const user = userEvent.setup();
			const openStop = {
				id: '1_2262',
				name: 'Denny Way & Stewart St',
				lat: 47.6187,
				lon: -122.3311
			};
			render(SearchPane, { props: { ...mockProps, mode: 'beside', openStop } });
			await user.click(screen.getByRole('button', { name: 'Plan a Trip' }));

			await waitFor(() =>
				expect(global.dispatchEvent).toHaveBeenLastCalledWith(
					expect.objectContaining({
						type: 'setTripPlanLocation',
						detail: { type: 'from', lat: 47.6187, lng: -122.3311, name: 'Denny Way & Stewart St' }
					})
				)
			);
		});

		test('is out of the way of any other panel', () => {
			render(SearchPane, { props: { ...mockProps, mode: 'hidden' } });
			expect(screen.getByTestId('search-pane')).toHaveClass('max-md:hidden');
			// Not hidden outright on a wide screen, so that it can fade.
			expect(screen.getByTestId('search-header')).toHaveClass('md:invisible');
			expect(screen.queryByTestId('home-card')).not.toBeInTheDocument();
		});

		test.each([
			{ screenWidth: 1280, isInert: true },
			{ screenWidth: 390, isInert: false }
		])(
			'hidden on a screen $screenWidth wide, is inert: $isInert',
			async ({ screenWidth, isInert }) => {
				vi.stubGlobal('matchMedia', (query) => ({
					matches: screenWidth >= Number(query.match(/min-width: (\d+)px/)[1]),
					addEventListener: vi.fn(),
					removeEventListener: vi.fn()
				}));
				const { rerender } = render(SearchPane, { props: { ...mockProps, mode: 'home' } });
				const header = screen.getByTestId('search-header');
				expect(header.inert).toBeFalsy();
				await rerender({ mode: 'hidden' });
				expect(!!header.inert).toBe(isInert);
				await rerender({ mode: 'beside' });
				expect(header.inert).toBeFalsy();
			}
		);
	});

	describe('searching on a phone', () => {
		test('fills the screen from when the field is tapped until the rider goes back', async () => {
			const user = userEvent.setup();
			render(SearchPane, { props: mockProps });
			const pane = screen.getByTestId('search-pane');
			expect(pane).not.toHaveClass('max-md:inset-0');
			await user.type(screen.getByRole('textbox'), 'pine');
			expect(pane).toHaveClass('max-md:inset-0');
			await user.click(screen.getByRole('button', { name: 'Collapse search' }));
			expect(pane).not.toHaveClass('max-md:inset-0');
			expect(screen.getByRole('textbox')).toHaveValue('');
		});

		test('Escape goes back too, and nothing behind it hears of it', async () => {
			const user = userEvent.setup();
			const onKeydown = vi.fn();
			document.body.addEventListener('keydown', onKeydown);
			render(SearchPane, { props: mockProps });
			await user.type(screen.getByRole('textbox'), 'p{Escape}');
			expect(screen.getByTestId('search-pane')).not.toHaveClass('max-md:inset-0');
			expect(onKeydown.mock.lastCall[0].defaultPrevented).toBe(true);
			document.body.removeEventListener('keydown', onKeydown);
		});

		test('over another panel, leaves that panel in place on a wider screen', async () => {
			const user = userEvent.setup();
			mockFetch.mockResolvedValue({
				ok: true,
				json: async () => ({ query: 'a', stops: [{ id: '1_1', name: 'Pine St', lat: 1, lon: 1 }] })
			});
			let isShowingResults = false;
			const props = {
				...mockProps,
				get isShowingResults() {
					return isShowingResults;
				},
				set isShowingResults(value) {
					isShowingResults = value;
				}
			};
			const { rerender } = render(SearchPane, { props: Object.assign(props, { mode: 'beside' }) });
			await user.type(screen.getByRole('textbox'), 'a{Enter}');
			await screen.findByRole('button', { name: /Pine St/ });
			expect(isShowingResults).toBe(true);
			await rerender({ mode: 'hidden' });
			expect(isShowingResults).toBe(false);
		});

		test('ends when something else is opened from the map', async () => {
			const user = userEvent.setup();
			mockFetch.mockResolvedValue({
				ok: true,
				json: async () => ({ query: 'a', stops: [{ id: '1_1', name: 'Pine St', lat: 1, lon: 1 }] })
			});
			const { component, rerender } = render(SearchPane, { props: mockProps });
			await user.type(screen.getByRole('textbox'), 'a{Enter}');
			await screen.findByRole('button', { name: /Pine St/ });

			await rerender({ mode: 'beside' });
			component.collapse();

			await waitFor(() =>
				expect(screen.queryByRole('button', { name: /Pine St/ })).not.toBeInTheDocument()
			);
			expect(screen.getByRole('textbox')).toHaveValue('');
		});

		test('shows a place clear of the sheet', async () => {
			const user = userEvent.setup();
			vi.stubGlobal('innerWidth', 390);
			mockFetch.mockResolvedValue({
				ok: true,
				json: async () => ({
					query: 'park',
					location: {
						formatted_address: 'Jackson Park',
						geometry: { location: { lat: 1, lng: 2 } }
					}
				})
			});
			render(SearchPane, { props: mockProps });
			screen.getByRole('slider').focus();
			await user.keyboard('{End}');
			expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '2');
			await user.type(screen.getByRole('textbox'), 'park{Enter}');
			await user.click(await screen.findByRole('button', { name: /Jackson Park/ }));
			// A sheet over the whole map would hide the place.
			expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '1');
			expect(mockMapProvider.flyTo).toHaveBeenCalledWith(1, 2, 17, { offsetY: 0.25 });
			vi.unstubAllGlobals();
		});

		test('a swipe that starts on its content drags it on a phone', async () => {
			vi.stubGlobal('innerWidth', 390);
			render(SearchPane, { props: mockProps });
			const content = screen.getByRole('textbox');
			await fireEvent.touchStart(content, { touches: [{ clientX: 200, clientY: 400 }] });
			await fireEvent.touchMove(content, { touches: [{ clientX: 200, clientY: 440 }] });
			expect(screen.getByTestId('search-pane').style.transition).toBe('none');
			vi.unstubAllGlobals();
		});

		test('forgets a drag that something opening cut short', async () => {
			const { rerender } = render(SearchPane, { props: mockProps });
			const pane = screen.getByTestId('search-pane');
			await fireEvent.pointerDown(screen.getByRole('slider'), { clientY: 400 });
			expect(pane.style.transition).toBe('none');
			await rerender({ ...mockProps, mode: 'hidden' });
			await rerender({ ...mockProps, mode: 'home' });
			expect(pane.style.transition).not.toBe('none');
		});

		test('lists a nearby stop with the same id as a saved route', async () => {
			favorites.add({ type: 'route', id: '1_10' });
			mockFetch.mockImplementation(async (url) => ({
				ok: true,
				json: async () =>
					url.includes('stops-for-location')
						? {
								data: { list: [{ id: '1_10', name: 'Pine St', lat: 47, lon: -122, routeIds: [] }] }
							}
						: { data: null }
			}));
			render(SearchPane, { props: { ...mockProps, mapCenter: { lat: 47, lng: -122 } } });
			expect(await screen.findByRole('button', { name: /Pine St/ })).toBeInTheDocument();
			favorites.clearAll();
		});

		test('ends when a result is picked', async () => {
			const user = userEvent.setup();
			mockFetch.mockResolvedValue({
				ok: true,
				json: async () => ({ query: 'a', stops: [{ id: '1_1', name: 'Pine St', lat: 1, lon: 1 }] })
			});
			render(SearchPane, { props: mockProps });
			await user.type(screen.getByRole('textbox'), 'a{Enter}');
			await user.click(await screen.findByRole('button', { name: /Pine St/ }));
			expect(screen.getByTestId('search-pane')).not.toHaveClass('max-md:inset-0');
			expect(screen.getByRole('textbox')).toHaveValue('');
		});
	});

	test('an opened route comes with its stops by direction', async () => {
		const user = userEvent.setup();
		const stops = ['1', '2', '3'].map((id) => ({ id, name: id, lat: 47.6, lon: -122.3 }));
		const stopGroups = [
			{ name: { name: 'Ballard' }, stopIds: ['1', '2'] },
			{ name: { name: 'Downtown' }, stopIds: ['2', '3', 'unknown'] }
		];
		mockFetch
			.mockResolvedValueOnce({
				ok: true,
				json: async () => ({ query: '44', routes: [{ id: '1_44', shortName: '44' }] })
			})
			.mockResolvedValueOnce({
				ok: true,
				json: async () => ({
					data: {
						entry: { polylines: [], stopGroupings: [{ stopGroups }] },
						references: { stops, routes: [] }
					}
				})
			});
		render(SearchPane, { props: mockProps });
		await user.type(screen.getByRole('textbox'), '44{Enter}');
		await user.click(await screen.findByRole('button', { name: /Route 44/ }));
		await waitFor(() => expect(mockProps.handleRouteSelected).toHaveBeenCalled());
		const { directions, stops: all } = mockProps.handleRouteSelected.mock.calls[0][0];
		expect(all.map(({ id }) => id)).toEqual(['1', '2', '3']);
		expect(directions.map(({ name, stops }) => [name, stops.map(({ id }) => id)])).toEqual([
			['Ballard', ['1', '2']],
			['Downtown', ['2', '3']]
		]);
	});

	describe('an opened route follows the theme', () => {
		async function openRoute() {
			const user = userEvent.setup();
			const stops = [{ id: '1', name: '1', lat: 47.6, lon: -122.3 }];
			mockFetch
				.mockResolvedValueOnce({
					ok: true,
					json: async () => ({
						query: '44',
						routes: [{ id: '1_44', shortName: '44', type: 3, color: '0A2A5E' }]
					})
				})
				.mockResolvedValueOnce({
					ok: true,
					json: async () => ({
						data: { entry: { polylines: [{ points: 'abc' }] }, references: { stops, routes: [] } }
					})
				});
			// vi.restoreAllMocks() in afterEach may have dropped the module mock's answer.
			const refresh = vi.fn();
			vi.mocked(fetchAndUpdateVehiclesForRoutes).mockResolvedValueOnce({ intervalId: 1, refresh });
			mockMapProvider.hasPolyline = vi.fn(() => true);
			mockMapProvider.setPolylineColor = vi.fn();
			render(SearchPane, { props: mockProps });
			await user.type(screen.getByRole('textbox'), '44{Enter}');
			await user.click(await screen.findByRole('button', { name: /Route 44/ }));
			await waitFor(() => expect(mockProps.handleRouteSelected).toHaveBeenCalled());
			const { recolor } = mockProps.handleRouteSelected.mock.calls[0][0];
			mockMapProvider.addStopRouteMarker.mockClear();
			return { recolor, refresh };
		}

		test('its line, stops and vehicles change color together', async () => {
			const { recolor, refresh } = await openRoute();
			recolor(false);
			expect(mockMapProvider.setPolylineColor).not.toHaveBeenCalled();

			recolor(true);
			expect(mockMapProvider.setPolylineColor).toHaveBeenCalledOnce();
			const [, color] = mockMapProvider.setPolylineColor.mock.calls[0];
			expect(mockMapProvider.addStopRouteMarker.mock.calls.map((call) => call[2])).toEqual([color]);
			const [, , { colorsByRouteId }] = vi.mocked(fetchAndUpdateVehiclesForRoutes).mock.lastCall;
			expect(colorsByRouteId.get('1_44').line).toBe(color);
			expect(refresh).toHaveBeenCalledOnce();
		});

		test('but not once another route has cleared it', async () => {
			const { recolor, refresh } = await openRoute();
			mockMapProvider.hasPolyline.mockReturnValue(false);
			recolor(true);
			expect(mockMapProvider.addStopRouteMarker).not.toHaveBeenCalled();
			expect(refresh).not.toHaveBeenCalled();
		});
	});

	describe('the trip planner', () => {
		test('clears real trip params (?from/?to/?fromName/?toName) from URL when leaving the plan tab', async () => {
			const user = userEvent.setup();

			// Simulate active trip params in the URL from planning a trip (per issue #674)
			const tripUrl =
				'/?from=47.6145%2C-122.15012&to=47.60937%2C-122.3251&fromName=47.61450%2C+-122.15012&toName=First+Hill';
			window.history.pushState({}, '', tripUrl);
			mockPageUrl = new URL(`https://example.com${tripUrl}`);

			render(SearchPane, { props: mockProps });

			await user.click(screen.getByRole('button', { name: 'Plan a Trip' }));
			vi.mocked(global.dispatchEvent).mockClear();
			mockProps.clearTripItineraries.mockClear();
			vi.mocked(navigation.replaceState).mockClear();

			leaveTripPlanner();

			expect(global.dispatchEvent).toHaveBeenCalledWith(
				expect.objectContaining({ type: 'tripPlanModalClosed' })
			);
			expect(mockProps.clearTripItineraries).toHaveBeenCalled();
			expect(navigation.replaceState).toHaveBeenCalled();
			const url = navigation.replaceState.mock.calls.at(-1)[0];
			expect(url.searchParams.has('from')).toBe(false);
			expect(url.searchParams.has('to')).toBe(false);
			expect(url.searchParams.has('fromName')).toBe(false);
			expect(url.searchParams.has('toName')).toBe(false);
			expect(global.dispatchEvent).toHaveBeenCalledWith(
				expect.objectContaining({ type: 'tabSwitched' })
			);
		});

		test('a search that finds nothing says so, until the results are cleared', async () => {
			const user = userEvent.setup();
			mockFetch.mockResolvedValue({
				ok: true,
				json: async () => ({ query: 'zzqqxx', routes: [], stops: [], location: null })
			});
			render(SearchPane, { props: mockProps });
			expect(screen.queryByText(/No stops, routes or places match/)).not.toBeInTheDocument();

			await user.type(screen.getByPlaceholderText('Search stops, routes, places'), 'zzqqxx{Enter}');

			const message = await screen.findByText(/No stops, routes or places match/);
			expect(message.closest('[aria-live="polite"]')).toBeInTheDocument();
			expect(screen.getByText(/Check the spelling/)).toBeInTheDocument();

			await user.click(screen.getByRole('button', { name: 'Clear' }));
			expect(screen.queryByText(/No stops, routes or places match/)).not.toBeInTheDocument();
		});

		test('openStopsTab event switches to Stops tab and clears trip params', async () => {
			const user = userEvent.setup();
			const tripUrl =
				'/?from=47.6145%2C-122.15012&to=47.60937%2C-122.3251&fromName=FromPlace&toName=ToPlace';
			window.history.pushState({}, '', tripUrl);
			mockPageUrl = new URL(`https://example.com${tripUrl}`);

			render(SearchPane, { props: mockProps });
			await user.click(screen.getByRole('button', { name: 'Plan a Trip' }));
			vi.mocked(navigation.replaceState).mockClear();

			const openStopsHandler = vi
				.mocked(global.addEventListener)
				.mock.calls.find(([type]) => type === 'openStopsTab')?.[1];
			expect(openStopsHandler).toBeDefined();
			openStopsHandler();

			expect(mockProps.clearTripItineraries).toHaveBeenCalled();
			expect(navigation.replaceState).toHaveBeenCalled();
			const url = navigation.replaceState.mock.calls.at(-1)[0];
			expect(url.searchParams.has('from')).toBe(false);
			expect(url.searchParams.has('to')).toBe(false);
		});

		test('openStopsTab event is ignored while right-click context menu is triggering', async () => {
			render(SearchPane, { props: mockProps });
			mockProps.clearTripItineraries.mockClear();

			const contextMenuHandler = vi
				.mocked(global.addEventListener)
				.mock.calls.find(([type]) => type === 'contextMenuTripPlan')?.[1];
			const openStopsHandler = vi
				.mocked(global.addEventListener)
				.mock.calls.find(([type]) => type === 'openStopsTab')?.[1];

			expect(contextMenuHandler).toBeDefined();
			expect(openStopsHandler).toBeDefined();

			// Start contextMenuTripPlan (async). It sets isOpeningWithEnd = true
			const contextMenuPromise = contextMenuHandler({
				detail: { type: 'from', lat: 47.6, lng: -122.3 }
			});

			// While contextMenuTripPlan is mid-flight (isOpeningWithEnd is true), openStopsTab fires
			openStopsHandler();

			// Since isOpeningWithEnd is true, openStopsTab must not cancel the trip-plan mode
			expect(mockProps.clearTripItineraries).not.toHaveBeenCalled();

			await contextMenuPromise;
		});
	});

	describe('Component Lifecycle and Cleanup', () => {
		test('sets up event listeners on mount', () => {
			render(SearchPane, { props: mockProps });

			expect(global.addEventListener).toHaveBeenCalledWith(
				'routeSelectedFromModal',
				expect.any(Function)
			);
		});

		test('handles external route selection events', () => {
			render(SearchPane, { props: mockProps });

			// Get the event listener that was registered
			const calls = vi.mocked(global.addEventListener).mock.calls;
			const routeEventListener = calls.find((call) => call[0] === 'routeSelectedFromModal')?.[1];

			expect(routeEventListener).toBeDefined();
		});
	});

	describe('Stop result marker', () => {
		test('tapping the dropped marker uses the map handler, not the search-pick handler', async () => {
			const user = userEvent.setup();
			global.fetch = vi.fn().mockResolvedValue({
				ok: true,
				json: vi.fn().mockResolvedValue({
					stops: [
						{ id: 'stop-1', name: 'Stop 1', lat: 47.6, lon: -122.3, code: '1', direction: 'N' }
					],
					query: 'Stop 1'
				})
			});
			const handleStopMarkerSelect = vi.fn();
			const handleMapStopMarkerSelect = vi.fn();
			render(SearchPane, {
				props: { ...mockProps, handleStopMarkerSelect, handleMapStopMarkerSelect }
			});

			await user.type(screen.getByRole('textbox'), 'Stop 1');
			await user.click(screen.getByRole('button', { name: 'Search' }));
			await user.click((await screen.findByText('Stop 1')).closest('button'));

			const { onClick, isInteractive } = mockMapProvider.addMarker.mock.calls[0][0];

			expect(isInteractive).toEqual(expect.any(Function));
			expect(isInteractive()).toBe(true);

			onClick();

			expect(handleMapStopMarkerSelect).toHaveBeenCalledWith(
				expect.objectContaining({ id: 'stop-1' })
			);
		});
	});

	describe('Route result titles', () => {
		test('shows the long name of a route that has no short name', async () => {
			const user = userEvent.setup();
			// A ferry from the Puget Sound server: no short name, only a long name.
			global.fetch = vi.fn().mockResolvedValueOnce({
				ok: true,
				json: vi.fn().mockResolvedValue({
					routes: [
						{
							id: '95_73',
							shortName: '',
							longName: 'Seattle - Bainbridge Island',
							nullSafeShortName: '95_73',
							description: '',
							type: 4
						}
					],
					query: 'Bainbridge'
				})
			});

			render(SearchPane, { props: mockProps });

			await user.type(screen.getByRole('textbox'), 'Bainbridge');
			await user.click(screen.getByRole('button', { name: 'Search' }));

			expect(await screen.findByText('Seattle - Bainbridge Island')).toBeInTheDocument();
			expect(screen.queryByText('Route 73')).not.toBeInTheDocument();
		});
	});

	describe('Error Handling', () => {
		test('handles API errors gracefully during route selection', async () => {
			const user = userEvent.setup();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

			// Mock route search success, but stops-for-route failure
			global.fetch = vi
				.fn()
				.mockResolvedValueOnce({
					ok: true,
					json: vi.fn().mockResolvedValue({
						routes: [
							{
								id: 'route-44',
								shortName: '44',
								nullSafeShortName: '44',
								description: 'University District Express',
								type: 3
							}
						],
						query: 'Route 44'
					})
				})
				.mockRejectedValueOnce(new Error('API Error'));

			render(SearchPane, { props: mockProps });

			const input = screen.getByRole('textbox');
			const searchButton = screen.getByRole('button', { name: 'Search' });

			await user.type(input, 'Route 44');
			await user.click(searchButton);

			await waitFor(() => {
				expect(screen.getByText(/University District Express/)).toBeInTheDocument();
			});

			const routeButton = screen.getByRole('button', { name: /University District Express/ });
			await user.click(routeButton);

			// Should handle the error without crashing
			await waitFor(() => {
				expect(consoleSpy).toHaveBeenCalled();
			});

			consoleSpy.mockRestore();
		});
	});

	describe('Shared trip URL restore', () => {
		test('dispatches planTripTabClicked and loadSharedTrip when the URL has valid trip params', async () => {
			mockPageUrl = new URL(
				'https://example.com/?from=47.6,-122.3&to=47.7,-122.4&fromName=Home&toName=Work'
			);

			render(SearchPane, { props: mockProps });

			await waitFor(() => {
				expect(global.dispatchEvent).toHaveBeenCalledWith(
					expect.objectContaining({ type: 'planTripTabClicked' })
				);
			});

			expect(global.dispatchEvent).toHaveBeenCalledWith(
				expect.objectContaining({
					type: 'loadSharedTrip',
					detail: {
						selectedFrom: { lat: 47.6, lng: -122.3 },
						selectedTo: { lat: 47.7, lng: -122.4 },
						fromPlace: 'Home',
						toPlace: 'Work'
					}
				})
			);
		});

		test('dispatches invalidSharedTrip when trip params are present but unparsable', async () => {
			mockPageUrl = new URL('https://example.com/?from=bad&to=also-bad');

			render(SearchPane, { props: mockProps });

			await waitFor(() => {
				expect(global.dispatchEvent).toHaveBeenCalledWith(
					expect.objectContaining({ type: 'planTripTabClicked' })
				);
			});

			expect(global.dispatchEvent).toHaveBeenCalledWith(
				expect.objectContaining({ type: 'invalidSharedTrip' })
			);
			expect(global.dispatchEvent).not.toHaveBeenCalledWith(
				expect.objectContaining({ type: 'loadSharedTrip' })
			);
		});

		test('does nothing when the URL has no trip params', async () => {
			mockPageUrl = new URL('https://example.com/');
			vi.mocked(global.dispatchEvent).mockClear();

			render(SearchPane, { props: mockProps });

			await waitFor(() => {
				expect(screen.getByText('Find Your Stop')).toBeInTheDocument();
			});

			const sharedTripEvents = vi
				.mocked(global.dispatchEvent)
				.mock.calls.filter(([event]) =>
					['planTripTabClicked', 'loadSharedTrip', 'invalidSharedTrip'].includes(event.type)
				);
			expect(sharedTripEvents).toHaveLength(0);
		});

		test('does nothing when OTP is not configured', async () => {
			mockPublicEnv = { PUBLIC_OTP_SERVER_URL: '' };
			mockPageUrl = new URL('https://example.com/?from=47.6,-122.3&to=47.7,-122.4');
			vi.mocked(global.dispatchEvent).mockClear();

			render(SearchPane, { props: mockProps });

			await waitFor(() => {
				expect(screen.getByText('Find Your Stop')).toBeInTheDocument();
			});

			const sharedTripEvents = vi
				.mocked(global.dispatchEvent)
				.mock.calls.filter(([event]) =>
					['planTripTabClicked', 'loadSharedTrip', 'invalidSharedTrip'].includes(event.type)
				);
			expect(sharedTripEvents).toHaveLength(0);
		});
	});

	describe('Map context menu trip plan', () => {
		function getContextMenuTripPlanHandler() {
			const registration = vi
				.mocked(global.addEventListener)
				.mock.calls.find(([type]) => type === 'contextMenuTripPlan');
			expect(registration).toBeDefined();
			return registration[1];
		}

		test('opens the Plan tab and hands it the clicked location', async () => {
			render(SearchPane, { props: mockProps });
			const handler = getContextMenuTripPlanHandler();
			const detail = { type: 'from', lat: 47.6, lng: -122.3 };

			vi.mocked(global.dispatchEvent).mockImplementation(() => {});

			await handler({ detail });

			const types = vi.mocked(global.dispatchEvent).mock.calls.map(([e]) => e.type);
			expect(types).toEqual(['planTripTabClicked', 'setTripPlanLocation']);
			expect(global.dispatchEvent).toHaveBeenLastCalledWith(
				expect.objectContaining({ type: 'setTripPlanLocation', detail })
			);
		});

		test('resets isOpeningWithEnd flag even if a dispatched event throws', async () => {
			render(SearchPane, { props: mockProps });
			const handler = getContextMenuTripPlanHandler();
			const detail = { type: 'from', lat: 47.6, lng: -122.3 };

			vi.mocked(global.dispatchEvent).mockImplementation((event) => {
				if (event.type === 'planTripTabClicked') {
					throw new Error('Listener error');
				}
			});

			await expect(handler({ detail })).rejects.toThrow('Listener error');

			// Verify openStopsTab handler is not permanently blocked
			const openStopsRegistration = vi
				.mocked(global.addEventListener)
				.mock.calls.find(([type]) => type === 'openStopsTab');
			expect(openStopsRegistration).toBeDefined();
			const openStopsHandler = openStopsRegistration[1];

			vi.mocked(global.dispatchEvent).mockImplementation(() => {});
			mockProps.clearTripItineraries.mockClear();
			openStopsHandler();
			expect(mockProps.clearTripItineraries).toHaveBeenCalledOnce();
		});
	});

	describe('Superseded route loads', () => {
		/**
		 * Searches for one route and starts its load without settling the request,
		 * the way a slow stops-for-route response leaves it. Returns the signal the
		 * load handed to fetch, a resolver for the response, the fetch mock, and a
		 * function that settles it as a real fetch would: rejected with an AbortError
		 * once the signal aborts. Pass rejectOnAbort: false to keep the request
		 * pending through the abort, so a test can deliver a response after it.
		 */
		async function startRouteLoad(user, { rejectOnAbort = true } = {}) {
			let routeSignal;
			let settle;
			const fetchMock = vi
				.fn()
				.mockResolvedValueOnce({
					ok: true,
					json: () =>
						Promise.resolve({
							routes: [
								{
									id: 'route-44',
									shortName: '44',
									nullSafeShortName: '44',
									description: 'Express',
									type: 3
								}
							],
							query: 'Route 44'
						})
				})
				.mockImplementationOnce((_url, options) => {
					routeSignal = options?.signal;
					return new Promise((resolve, reject) => {
						settle = { resolve, reject };
						if (!rejectOnAbort) return;
						options?.signal?.addEventListener('abort', () => {
							const error = new Error('The operation was aborted.');
							error.name = 'AbortError';
							reject(error);
						});
					});
				});

			global.fetch = fetchMock;
			const view = render(SearchPane, { props: mockProps });
			await user.type(screen.getByRole('textbox'), 'Route 44');
			await user.click(screen.getByRole('button', { name: 'Search' }));
			await user.click(await screen.findByRole('button', { name: /Express/i }));

			return { routeSignal, settle, view, fetchMock };
		}

		const routeBody = {
			data: {
				entry: { polylines: [{ points: 'abc' }], stopGroupings: [] },
				references: {
					stops: [{ id: 'stop-1', name: 'Stop 1', lat: 47.6, lon: -122.3 }],
					routes: [{ id: 'route-44' }]
				}
			}
		};

		test('entering the Plan tab aborts the route load in flight and reports nothing', async () => {
			const user = userEvent.setup();
			const { routeSignal } = await startRouteLoad(user);
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			vi.mocked(notifyRouteLoadFailed).mockClear();
			expect(routeSignal.aborted).toBe(false);

			await user.click(screen.getByRole('button', { name: 'Plan a Trip' }));

			// Entering Plan is enough on its own: the load must not survive behind
			// the trip plan and draw the route when the user comes back.
			expect(routeSignal.aborted).toBe(true);

			leaveTripPlanner();
			expect(routeSignal.aborted).toBe(true);
			// The request rejects with an AbortError; a cancelled load is not a
			// failure the user should see a retry toast for.
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(notifyRouteLoadFailed).not.toHaveBeenCalled();
			expect(consoleSpy).not.toHaveBeenCalled();
			consoleSpy.mockRestore();
		});

		test('a context-menu trip plan aborts the route load in flight', async () => {
			const user = userEvent.setup();
			const { routeSignal } = await startRouteLoad(user);
			const registration = vi
				.mocked(global.addEventListener)
				.mock.calls.find(([type]) => type === 'contextMenuTripPlan');
			expect(registration).toBeDefined();

			await registration[1]({ detail: { type: 'from', lat: 47.6, lng: -122.3 } });

			expect(routeSignal.aborted).toBe(true);
		});

		test('clearing the results aborts the route load in flight', async () => {
			const user = userEvent.setup();
			const { routeSignal, fetchMock } = await startRouteLoad(user, { rejectOnAbort: false });

			// A newer search brings the Clear results button back while the route
			// load is still running.
			fetchMock.mockResolvedValueOnce({
				ok: true,
				json: () => Promise.resolve({ routes: [], stops: [], location: null, query: 'Route 45' })
			});
			await user.type(screen.getByRole('textbox'), 'Route 45');
			await user.click(screen.getByRole('button', { name: 'Search' }));
			await screen.findByRole('button', { name: 'Clear' });
			expect(routeSignal.aborted).toBe(false);
			mockMapProvider.clearAllPolylines.mockClear();
			mockMapProvider.clearVehicleMarkers.mockClear();

			await user.click(screen.getByRole('button', { name: 'Clear' }));

			expect(routeSignal.aborted).toBe(true);
			// A stop open beside the pane has lines and vehicles of its own.
			expect(mockMapProvider.clearAllPolylines).not.toHaveBeenCalled();
			expect(mockMapProvider.clearVehicleMarkers).not.toHaveBeenCalled();
		});

		test('cancelling a load takes what it had drawn off the map', async () => {
			const user = userEvent.setup();
			mockMapProvider.fitToPolylines = vi.fn(() => new Promise(() => {}));
			const { settle, view } = await startRouteLoad(user, { rejectOnAbort: false });
			settle.resolve({ ok: true, json: () => Promise.resolve(routeBody) });
			await vi.waitFor(() => expect(mockMapProvider.fitToPolylines).toHaveBeenCalled());
			mockMapProvider.removePolyline.mockClear();
			mockMapProvider.removeStopMarkers.mockClear();

			view.component.cancelRouteLoad();

			expect(mockMapProvider.removePolyline).toHaveBeenCalledWith('polyline-mock');
			expect(mockMapProvider.removeStopMarkers).toHaveBeenCalledOnce();

			// With nothing loading, whatever is on the map is someone else's.
			view.component.cancelRouteLoad();
			expect(mockMapProvider.removeStopMarkers).toHaveBeenCalledOnce();
		});

		test('going back from a search over an open route leaves the route on the map', async () => {
			const user = userEvent.setup();
			const { settle, view } = await startRouteLoad(user);
			settle.resolve({ ok: true, json: async () => routeBody });
			await vi.waitFor(() => expect(mockProps.handleRouteSelected).toHaveBeenCalled());

			await view.rerender({ mode: 'hidden' });
			mockMapProvider.removePolyline.mockClear();
			vi.mocked(removePolledVehicleMarkers).mockClear();
			await view.component.startSearch();
			await user.click(screen.getByRole('button', { name: 'Collapse search' }));

			expect(mockMapProvider.removePolyline).not.toHaveBeenCalled();
			expect(removePolledVehicleMarkers).not.toHaveBeenCalled();
		});

		test('a route picked before there is a map waits for it to be drawn', async () => {
			const { settle, routeSignal } = await startRouteLoad(userEvent.setup());
			isMapLoaded.set(false);
			mockMapProvider.createPolyline.mockClear();
			settle.resolve({ ok: true, json: async () => routeBody });
			await new Promise((resolve) => setTimeout(resolve));
			expect(routeSignal.aborted).toBe(false);
			expect(mockMapProvider.createPolyline).not.toHaveBeenCalled();
			expect(mockProps.handleRouteSelected).not.toHaveBeenCalled();

			isMapLoaded.set(true);
			await vi.waitFor(() => expect(mockProps.handleRouteSelected).toHaveBeenCalledOnce());
			expect(mockMapProvider.createPolyline).toHaveBeenCalled();
		});

		test('a route given up on before there is a map is never drawn', async () => {
			const { settle, view } = await startRouteLoad(userEvent.setup(), { rejectOnAbort: false });
			isMapLoaded.set(false);
			mockMapProvider.createPolyline.mockClear();
			settle.resolve({ ok: true, json: async () => routeBody });
			await new Promise((resolve) => setTimeout(resolve));
			view.component.cancelRouteLoad();

			isMapLoaded.set(true);
			await new Promise((resolve) => setTimeout(resolve));
			expect(mockMapProvider.createPolyline).not.toHaveBeenCalled();
			expect(mockProps.handleRouteSelected).not.toHaveBeenCalled();
		});

		test('unmounting the pane aborts the route load in flight', async () => {
			const user = userEvent.setup();
			const { routeSignal, settle, view } = await startRouteLoad(user);
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			vi.mocked(notifyRouteLoadFailed).mockClear();

			view.unmount();

			expect(routeSignal.aborted).toBe(true);
			await Promise.resolve();
			expect(settle.reject).toEqual(expect.any(Function));
			expect(notifyRouteLoadFailed).not.toHaveBeenCalled();
			expect(consoleSpy).not.toHaveBeenCalled();
			consoleSpy.mockRestore();
		});

		test('a superseded load whose response still arrives leaves the map alone', async () => {
			const user = userEvent.setup();
			// The request stays pending through the abort, so the response below
			// really reaches the load and only the token guard can stop it.
			const { settle } = await startRouteLoad(user, { rejectOnAbort: false });

			await user.click(screen.getByRole('button', { name: 'Plan a Trip' }));

			mockMapProvider.createPolyline.mockClear();
			mockMapProvider.addStopRouteMarker.mockClear();
			mockProps.handleRouteSelected.mockClear();

			// A response that ignores the abort: only the token guard can stop it.
			const json = vi.fn(() => Promise.resolve(routeBody));
			settle.resolve({ ok: true, json });
			await new Promise((resolve) => setTimeout(resolve, 0));

			expect(json).not.toHaveBeenCalled();
			expect(mockMapProvider.createPolyline).not.toHaveBeenCalled();
			expect(mockMapProvider.addStopRouteMarker).not.toHaveBeenCalled();
			expect(mockProps.handleRouteSelected).not.toHaveBeenCalled();
		});
	});
});
