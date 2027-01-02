/* eslint-disable no-restricted-syntax */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { expect, test, describe, vi, beforeEach, afterAll, afterEach } from 'vitest';
import ViewAllRoutesModal from '../ViewAllRoutesModal.svelte';
import { RoutesList } from '$lib/routesList.svelte';
import { resetCurrentRegionForTesting, setCurrentRegion } from '$lib/pocket/currentRegion.svelte';
import { mockRoutesListData } from '../../../tests/fixtures/obaData.js';

// The region only changes in a browser.
vi.mock('$app/environment', () => ({ browser: true }));

// Allow child components to render naturally - they should be properly implemented

// Mock svelte-i18n
vi.mock('svelte-i18n', () => ({
	t: {
		subscribe: vi.fn((fn) => {
			fn((key) => {
				const translations = {
					'search.all_routes': 'All Routes',
					'search.clear': 'Clear',
					'search.search_for_routes': 'Search for routes',
					'search.no_routes_found': 'No routes found',
					'search.routes_load_failed': "Couldn't load routes. Please try again.",
					'search.retry': 'Try again',
					'search.agency': 'Agency',
					'search.service_type': 'Type of service',
					'search.light_rail': 'Light rail',
					'search.clear_filters': 'Clear Filters',
					loading: 'loading'
				};
				return translations[key] || key;
			});
			return { unsubscribe: () => {} };
		})
	}
}));

const routeRows = () =>
	screen.queryAllByTestId('route-badge').map((badge) => badge.closest('button'));

describe('ViewAllRoutesModal', () => {
	const mockHandleModalRouteClick = vi.fn();
	const mockClosePane = vi.fn();

	beforeEach(() => {
		vi.clearAllMocks();
		// Reset fetch mock
		global.fetch = vi.fn();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	// A sheet that closes updates the page a moment later, while there has to be one.
	afterAll(() => new Promise((resolve) => setTimeout(resolve, 100)));

	test('renders modal with loading state initially', async () => {
		// Mock successful API response
		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		// Should show loading text initially
		expect(screen.getByText(/loading/i)).toBeInTheDocument();
	});

	test('comes back as it was left, without asking for the routes again', async () => {
		global.fetch.mockResolvedValue({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});
		const props = {
			handleModalRouteClick: mockHandleModalRouteClick,
			closePane: mockClosePane,
			list: new RoutesList()
		};
		const { unmount } = render(ViewAllRoutesModal, { props });
		await userEvent.type(await screen.findByPlaceholderText('Search for routes'), '44');
		const count = routeRows().length;
		unmount();

		render(ViewAllRoutesModal, { props });
		expect(screen.getByPlaceholderText('Search for routes')).toHaveValue('44');
		expect(routeRows()).toHaveLength(count);
		expect(global.fetch).toHaveBeenCalledTimes(1);
	});

	test('says which route is loading', async () => {
		const [route] = mockRoutesListData;
		const list = new RoutesList();
		list.routes = mockRoutesListData;
		list.loadedFor = { regionId: null };
		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane,
				list,
				loadingRouteId: route.id
			}
		});
		const busy = routeRows().filter((row) => row.getAttribute('aria-busy') === 'true');
		expect(busy).toHaveLength(1);
	});

	test('fetches and displays routes successfully', async () => {
		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		// Wait for loading to complete
		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		// Should display routes
		expect(screen.getByPlaceholderText('Search for routes')).toBeInTheDocument(); // Search input
		expect(routeRows()).toHaveLength(mockRoutesListData.length);
	});

	test('finds and selects a route with only a short name', async () => {
		const user = userEvent.setup();
		const shortOnlyRoute = { id: '1_40', shortName: '40' };

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: [...mockRoutesListData, shortOnlyRoute] })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await user.type(await screen.findByRole('textbox', { name: 'Search for routes' }), '40');
		await user.click(screen.getByRole('button', { name: /40/ }));

		expect(mockHandleModalRouteClick).toHaveBeenCalledTimes(1);
		expect(mockHandleModalRouteClick).toHaveBeenCalledWith(shortOnlyRoute);
	});

	test('handles API error gracefully', async () => {
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		global.fetch.mockResolvedValueOnce({
			ok: false,
			json: async () => ({ error: 'Failed to fetch routes' })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		// Should handle error, surface alert, and not display routes
		expect(consoleSpy).toHaveBeenCalledWith('Failed to fetch routes:', 'Failed to fetch routes');
		expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load routes. Please try again.");
		expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
		const routeButtons = routeRows();
		expect(routeButtons).toHaveLength(0);

		consoleSpy.mockRestore();
	});

	test('retries loading routes when Try again is clicked after a failure', async () => {
		const user = userEvent.setup();
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(vi.fn());

		global.fetch
			.mockResolvedValueOnce({
				ok: false,
				status: 503,
				json: async () => ({ error: 'Routes data is loading, please retry' })
			})
			.mockResolvedValueOnce({
				ok: true,
				json: async () => ({ routes: mockRoutesListData })
			});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		const retryButton = await screen.findByRole('button', { name: 'Try again' });
		await user.click(retryButton);

		await waitFor(() => {
			expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		});

		const routeButtons = routeRows();
		expect(routeButtons).toHaveLength(mockRoutesListData.length);
		expect(global.fetch).toHaveBeenCalledTimes(2);
		expect(screen.getByPlaceholderText('Search for routes')).toHaveFocus();

		consoleSpy.mockRestore();
	});

	test('shows error state and restores focus to Try again on malformed 200 response or repeated failure', async () => {
		const user = userEvent.setup();
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(vi.fn());

		global.fetch
			.mockResolvedValueOnce({
				ok: true,
				json: async () => {
					throw new SyntaxError('Unexpected end of JSON input');
				}
			})
			.mockResolvedValueOnce({
				ok: true,
				json: async () => ({})
			});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		const retryButton = await screen.findByRole('button', { name: 'Try again' });
		expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load routes. Please try again.");
		expect(consoleSpy).toHaveBeenCalledWith('Error fetching routes:', expect.any(SyntaxError));

		retryButton.focus();
		await user.click(retryButton);

		const retryAfterMalformed = await screen.findByRole('button', { name: 'Try again' });
		expect(retryAfterMalformed).toHaveFocus();
		expect(consoleSpy).toHaveBeenCalledWith('Error fetching routes:', expect.any(TypeError));

		consoleSpy.mockRestore();
	});

	test('shows empty message when API succeeds with an empty routes array', async () => {
		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: [] })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		expect(screen.getByText('No routes found')).toBeInTheDocument();
	});

	test('handles network error gracefully', async () => {
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		global.fetch.mockRejectedValueOnce(new Error('Network error'));

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		expect(consoleSpy).toHaveBeenCalledWith('Error fetching routes:', expect.any(Error));
		consoleSpy.mockRestore();
	});

	test('filters routes by search query', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		// Wait for routes to load
		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		// Search for specific route
		const searchInput = screen.getByPlaceholderText('Search for routes');
		await user.type(searchInput, '44');

		// Should filter routes
		await waitFor(() => {
			const routeItems = routeRows().filter((btn) => btn.textContent.includes('44'));
			expect(routeItems.length).toBeGreaterThan(0);
		});
	});

	test('shows no results message when search has no matches', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		// Search for non-existent route
		const searchInput = screen.getByPlaceholderText('Search for routes');
		await user.type(searchInput, 'nonexistentroute');

		// Should show no results message
		await waitFor(() => {
			expect(screen.getByText('No routes found')).toBeInTheDocument();
		});
	});

	test('searches by route short name', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		const searchInput = screen.getByPlaceholderText('Search for routes');
		await user.type(searchInput, '44');

		// Should find route with short name '44'
		await waitFor(() => {
			const routeItems = routeRows();
			expect(routeItems.length).toBeGreaterThan(0);
		});
	});

	test('searches by route long name', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		const searchInput = screen.getByPlaceholderText('Search for routes');
		await user.type(searchInput, 'Ballard');

		// Should find route with 'Ballard' in long name
		await waitFor(() => {
			const routeItems = routeRows();
			expect(routeItems.length).toBeGreaterThan(0);
		});
	});

	test('searches by agency name', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		const searchInput = screen.getByPlaceholderText('Search for routes');
		await user.type(searchInput, 'Sound Transit');

		// Should find routes operated by Sound Transit
		await waitFor(() => {
			const routeItems = routeRows();
			expect(routeItems.length).toBeGreaterThan(0);
		});
	});

	test('search is case insensitive', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		const searchInput = screen.getByPlaceholderText('Search for routes');
		await user.type(searchInput, 'BALLARD');

		// Should find route with 'Ballard' in long name (case insensitive)
		await waitFor(() => {
			const routeItems = routeRows();
			expect(routeItems.length).toBeGreaterThan(0);
		});
	});

	test('clears filter when search is empty', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		const searchInput = screen.getByPlaceholderText('Search for routes');

		// First, search for something
		await user.type(searchInput, '44');
		await waitFor(() => {
			const filteredItems = routeRows();
			expect(filteredItems.length).toBeLessThan(mockRoutesListData.length);
		});

		// Then clear the search
		await user.clear(searchInput);

		// Should show all routes again
		await waitFor(() => {
			const allItems = routeRows();
			expect(allItems).toHaveLength(mockRoutesListData.length);
		});
	});

	test('clear button empties the search and shows all routes', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		const searchInput = await screen.findByRole('textbox', { name: 'Search for routes' });

		// The clear button hides while the field is empty.
		expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();

		await user.type(searchInput, 'nonexistentroute');
		expect(await screen.findByText('No routes found')).toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'Clear' }));

		expect(searchInput).toHaveValue('');
		expect(searchInput).toHaveFocus();
		expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
		expect(routeRows()).toHaveLength(mockRoutesListData.length);
	});

	test('handles route selection correctly', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		// Click on a route
		const routeButtons = routeRows();
		if (routeButtons.length > 0) {
			await user.click(routeButtons[0]);

			const sortedRoutes = [...mockRoutesListData].sort((a, b) => {
				const getNumericValue = (route) => {
					if (!route.shortName) return 999999;
					const matches = route.shortName.match(/(\d+)/);
					return matches ? parseInt(matches[1], 10) : 999999;
				};
				const aNumeric = getNumericValue(a);
				const bNumeric = getNumericValue(b);
				if (aNumeric !== bNumeric) {
					return aNumeric - bNumeric;
				}
				return (a.shortName || '').localeCompare(b.shortName || '');
			});

			expect(mockHandleModalRouteClick).toHaveBeenCalledWith(sortedRoutes[0]);
		}
	});

	test('displays modal title correctly', () => {
		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		// Should display localized title
		expect(screen.getByText('All Routes')).toBeInTheDocument();
	});

	test('labels the search field', async () => {
		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		expect(await screen.findByRole('textbox', { name: 'Search for routes' })).toBeInTheDocument();
	});

	test('is keyboard accessible', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		// Focus the search input directly
		const searchInput = screen.getByPlaceholderText('Search for routes');
		searchInput.focus();
		expect(searchInput).toHaveFocus();

		// Should be able to tab past the filters to route items
		for (const filter of screen.getAllByRole('combobox')) {
			await user.tab();
			expect(filter).toHaveFocus();
		}
		await user.tab();
		const routeButtons = routeRows();
		if (routeButtons.length > 0) {
			expect(routeButtons[0]).toHaveFocus();
		}
	});

	test('goes back', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		const backButton = screen.getByRole('button', { name: 'sheet.back' });
		await user.click(backButton);

		expect(mockClosePane).toHaveBeenCalledTimes(1);
	});

	test('closes on Escape', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await user.keyboard('{Escape}');

		expect(mockClosePane).toHaveBeenCalledTimes(1);
	});

	test('Escape in the search field clears the query before closing', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		const searchInput = await screen.findByRole('textbox', { name: 'Search for routes' });
		await user.type(searchInput, 'nonexistentroute');
		expect(await screen.findByText('No routes found')).toBeInTheDocument();

		await user.keyboard('{Escape}');

		expect(searchInput).toHaveValue('');
		expect(mockClosePane).not.toHaveBeenCalled();
		expect(routeRows()).toHaveLength(mockRoutesListData.length);

		await user.keyboard('{Escape}');

		expect(mockClosePane).toHaveBeenCalledTimes(1);
	});

	test('displays different route types correctly', async () => {
		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		// Should display all different route types
		const routeItems = routeRows();
		expect(routeItems).toHaveLength(mockRoutesListData.length);
	});

	test('handles search input changes with debouncing', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		const searchInput = screen.getByPlaceholderText('Search for routes');

		// Type quickly
		await user.type(searchInput, 'Bus');

		// Should handle rapid input changes
		expect(searchInput).toHaveValue('Bus');
	});

	test('maintains search state when routes update', async () => {
		const user = userEvent.setup();

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: mockRoutesListData })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		const searchInput = screen.getByPlaceholderText('Search for routes');
		await user.type(searchInput, '44');

		// Search value should be maintained
		expect(searchInput).toHaveValue('44');
	});

	test('filters by route description when no long name', async () => {
		const user = userEvent.setup();
		const routesWithDescription = mockRoutesListData.map((route) => ({
			...route,
			longName: null // Remove long name to test description fallback
		}));

		global.fetch.mockResolvedValueOnce({
			ok: true,
			json: async () => ({ routes: routesWithDescription })
		});

		render(ViewAllRoutesModal, {
			props: {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane
			}
		});

		await waitFor(() => {
			expect(screen.queryByText(/loading/i)).not.toBeInTheDocument();
		});

		const searchInput = screen.getByPlaceholderText('Search for routes');
		await user.type(searchInput, 'service');

		// Should find routes by description
		await waitFor(() => {
			const routeItems = routeRows();
			expect(routeItems.length).toBeGreaterThan(0);
		});
	});

	describe('narrowed down by agency and kind of service', () => {
		const route = (id, type, agency) => ({
			id,
			type,
			shortName: id,
			agencyInfo: { id: agency, name: agency }
		});
		const ROUTES = [
			route('Bainbridge', 4, 'Ferries'),
			route('1 Line', 0, 'Sound Transit'),
			route('545', 3, 'Sound Transit'),
			route('40', 3, 'Metro')
		];
		const shownRoutes = () => routeRows().map((row) => row.dataset.opens.replace('route:', ''));

		function renderRoutes(routes = ROUTES, list = new RoutesList()) {
			global.fetch.mockResolvedValue({ ok: true, json: async () => ({ routes }) });
			const props = {
				handleModalRouteClick: mockHandleModalRouteClick,
				closePane: mockClosePane,
				list
			};
			return { list, props, ...render(ViewAllRoutesModal, { props }) };
		}

		test('lists only the routes of the agency picked, then of one kind', async () => {
			const user = userEvent.setup();
			renderRoutes();
			await user.selectOptions(await screen.findByLabelText('Agency'), 'Sound Transit');
			expect(shownRoutes()).toEqual(['1 Line', '545']);
			await user.selectOptions(screen.getByLabelText('Type of service'), 'light_rail');
			expect(shownRoutes()).toEqual(['1 Line']);
			await user.selectOptions(screen.getByLabelText('Agency'), 'Ferries');
			expect(shownRoutes()).toEqual(['Bainbridge']);
			// It runs only the one kind, so there is nothing to choose.
			expect(screen.queryByLabelText('Type of service')).not.toBeInTheDocument();
		});

		test('starts at the top of what a pick leaves', async () => {
			const user = userEvent.setup();
			const { list } = renderRoutes();
			const agency = await screen.findByLabelText('Agency');
			const scroller = routeRows()[0].closest('.overflow-y-auto');
			scroller.scrollTop = 300;
			await fireEvent.scroll(scroller);
			expect(list.scrollTop).toBe(300);
			await user.selectOptions(agency, 'Sound Transit');
			expect(scroller.scrollTop).toBe(0);
		});

		test('offers no choice where there is only one', async () => {
			renderRoutes([route('40', 3, 'Metro')]);
			await screen.findByPlaceholderText('Search for routes');
			expect(screen.queryByLabelText('Agency')).not.toBeInTheDocument();
			expect(screen.queryByLabelText('Type of service')).not.toBeInTheDocument();
		});

		test('offers a way out when the search finds nothing in the agency', async () => {
			const user = userEvent.setup();
			renderRoutes();
			await user.selectOptions(await screen.findByLabelText('Agency'), 'Ferries');
			const field = screen.getByPlaceholderText('Search for routes');
			await user.type(field, '545');
			expect(shownRoutes()).toEqual([]);
			await user.click(screen.getByRole('button', { name: 'Clear Filters' }));
			expect(shownRoutes()).toEqual(['545']);
			expect(field).toHaveFocus();
			expect(screen.getByLabelText('Agency')).toHaveValue('');
		});

		test('is as it was left on coming back to the list', async () => {
			const user = userEvent.setup();
			const { list, props, unmount } = renderRoutes();
			await user.selectOptions(await screen.findByLabelText('Agency'), 'Ferries');
			const picked = list.filteredIds;
			unmount();
			render(ViewAllRoutesModal, { props });
			expect(screen.getByLabelText('Agency')).toHaveValue('Ferries');
			expect(shownRoutes()).toEqual(['Bainbridge']);
			// The same set, by which the map knows not to move again.
			expect(list.filteredIds).toBe(picked);
		});

		test('starts over for another region', async () => {
			const user = userEvent.setup();
			const { list } = renderRoutes();
			await user.selectOptions(await screen.findByLabelText('Agency'), 'Ferries');
			setCurrentRegion({ id: 'other-region' }, { remember: false });
			await waitFor(() => expect(list.filteredIds).toBeNull());
			expect(await screen.findByLabelText('Agency')).toHaveValue('');
			resetCurrentRegionForTesting();
		});
	});

	describe('where the map draws every route behind the list', () => {
		function renderOverMap(props = {}) {
			global.fetch.mockResolvedValue({
				ok: true,
				json: async () => ({ routes: mockRoutesListData })
			});
			const onMatch = vi.fn();
			const onRoutePoint = vi.fn();
			const view = render(ViewAllRoutesModal, {
				props: {
					handleModalRouteClick: mockHandleModalRouteClick,
					closePane: mockClosePane,
					onMatch,
					onRoutePoint,
					...props
				}
			});
			return { onMatch, onRoutePoint, ...view };
		}

		test('says which routes a search leaves, and that an empty one leaves them all', async () => {
			const user = userEvent.setup();
			const { onMatch } = renderOverMap();
			const field = await screen.findByPlaceholderText('Search for routes');
			expect(onMatch).toHaveBeenLastCalledWith(null);

			const first = mockRoutesListData[0];
			await user.type(field, first.shortName ?? first.longName);
			await waitFor(() => expect(onMatch.mock.lastCall[0]).toBeInstanceOf(Set));
			expect(onMatch.mock.lastCall[0].has(first.id)).toBe(true);
			expect(onMatch.mock.lastCall[0].size).toBe(routeRows().length);

			await user.clear(field);
			await waitFor(() => expect(onMatch).toHaveBeenLastCalledWith(null));
		});

		test('says which route the pointer or the focus is on', async () => {
			const user = userEvent.setup();
			const { onRoutePoint } = renderOverMap();
			await screen.findByPlaceholderText('Search for routes');
			const [first, second] = routeRows();

			await user.hover(first);
			expect(onRoutePoint).toHaveBeenLastCalledWith(first.dataset.opens.replace('route:', ''));
			await user.unhover(first);
			expect(onRoutePoint).toHaveBeenLastCalledWith(null);

			// Put there by the app, as on coming back from a route: not the rider's doing.
			first.focus();
			expect(onRoutePoint).toHaveBeenLastCalledWith(null);

			// jsdom never says that the keyboard moved the focus.
			const matches = second.matches.bind(second);
			second.matches = (selector) => selector === ':focus-visible' || matches(selector);
			await user.tab();
			expect(document.activeElement).toBe(second);
			expect(onRoutePoint).toHaveBeenLastCalledWith(second.dataset.opens.replace('route:', ''));
		});

		test('forgets a route pointed at once a search takes it out of the list', async () => {
			const user = userEvent.setup();
			const { onRoutePoint } = renderOverMap();
			const field = await screen.findByPlaceholderText('Search for routes');
			await user.hover(routeRows()[0]);
			expect(onRoutePoint).not.toHaveBeenLastCalledWith(null);
			await fireEvent.input(field, { target: { value: 'no such route' } });
			await waitFor(() => expect(onRoutePoint).toHaveBeenLastCalledWith(null));
		});

		test('forgets a route pointed at while another region loads', async () => {
			const user = userEvent.setup();
			const { onRoutePoint } = renderOverMap();
			await screen.findByPlaceholderText('Search for routes');
			await user.hover(routeRows()[0]);
			expect(onRoutePoint).not.toHaveBeenLastCalledWith(null);
			global.fetch.mockReturnValue(new Promise(() => {}));
			setCurrentRegion({ id: 'other-region' }, { remember: false });
			await waitFor(() => expect(onRoutePoint).toHaveBeenLastCalledWith(null));
			resetCurrentRegionForTesting();
		});

		test('says nothing of a search while the routes are not there to search', async () => {
			const list = new RoutesList();
			list.query = '40';
			global.fetch.mockRejectedValue(new Error('offline'));
			const onMatch = vi.fn();
			render(ViewAllRoutesModal, {
				props: {
					handleModalRouteClick: mockHandleModalRouteClick,
					closePane: mockClosePane,
					list,
					onMatch
				}
			});
			await screen.findByRole('alert');
			expect(onMatch).toHaveBeenLastCalledWith(null);
		});

		test('forgets both when it closes', async () => {
			const user = userEvent.setup();
			const { onMatch, onRoutePoint, unmount } = renderOverMap();
			const first = mockRoutesListData[0];
			await user.type(
				await screen.findByPlaceholderText('Search for routes'),
				first.shortName ?? first.longName
			);
			await user.hover(routeRows()[0]);
			await waitFor(() => expect(onMatch).toHaveBeenLastCalledWith(expect.any(Set)));
			expect(onRoutePoint).toHaveBeenLastCalledWith(expect.any(String));
			unmount();
			expect(onMatch).toHaveBeenLastCalledWith(null);
			expect(onRoutePoint).toHaveBeenLastCalledWith(null);
		});

		test('says how many vehicles the map shows, when it shows any', async () => {
			const { rerender } = renderOverMap({ vehicleCount: 12 });
			await screen.findByPlaceholderText('Search for routes');
			expect(screen.getByText('search.vehicles_on_map')).toBeInTheDocument();
			await rerender({ vehicleCount: 0 });
			expect(screen.queryByText('search.vehicles_on_map')).not.toBeInTheDocument();
		});
	});
});
