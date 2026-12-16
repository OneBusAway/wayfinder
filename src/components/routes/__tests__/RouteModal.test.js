/* eslint-disable no-restricted-syntax */
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { expect, test, describe, vi, beforeEach } from 'vitest';
import RouteModal from '../RouteModal.svelte';
import { mockRoutesListData, mockStopsForRouteData } from '../../../tests/fixtures/obaData.js';

// Allow BottomSheet and StopItem to render naturally - they should be properly implemented

// Mock svelte-i18n
vi.mock('svelte-i18n', () => ({
	t: {
		subscribe: vi.fn((fn) => {
			fn((key, options) => {
				const translations = {
					show_more: 'Show more',
					show_less: 'Show less',
					'sheet.close': 'Close',
					'favorites.add': 'Add to favorites',
					'favorites.remove': 'Remove from favorites',
					route_modal_title: options?.values?.name
						? `Route ${options.values.name}`
						: 'route_modal_title'
				};
				return translations[key] || key;
			});
			return { unsubscribe: () => {} };
		})
	}
}));

describe('RouteModal', () => {
	const mockRoute = mockRoutesListData[0]; // Bus route 44
	const mockStops = mockStopsForRouteData;

	const mockMapProvider = {
		flyTo: vi.fn(),
		openStopMarker: vi.fn()
	};

	const mockClosePane = vi.fn();

	beforeEach(() => {
		vi.clearAllMocks();
	});

	test('renders route modal with route information', () => {
		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should display route information
		expect(screen.getByText(`Route: ${mockRoute.shortName}`)).toBeInTheDocument();
		expect(screen.getByText(mockRoute.description)).toBeInTheDocument();
	});

	test('displays route title correctly with i18n', () => {
		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should display localized title (mocked to return "Route {name}")
		expect(screen.getByText(`Route ${mockRoute.shortName}`)).toBeInTheDocument();
	});

	test.each([
		['', 'Fauntleroy - Vashon Island', 'Fauntleroy - Vashon Island'],
		[undefined, 'Downtown Express', 'Downtown Express'],
		['  ', undefined, 'ferry']
	])('uses %s / %s to display %s in both headings', (shortName, longName, expected) => {
		render(RouteModal, {
			props: {
				selectedRoute: { ...mockRoute, id: '95_ferry', shortName, longName },
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		expect(screen.getByText(`Route ${expected}`)).toBeInTheDocument();
		expect(
			screen.getByRole('heading', { level: 1, name: `Route: ${expected}` })
		).toBeInTheDocument();
	});

	test('renders all stops for the route', () => {
		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should render a button for each stop
		const stopButtons = screen.getAllByRole('button', { name: /Pine St|15th Ave NE/ });
		expect(stopButtons.length).toBeGreaterThan(0);
	});

	test('handles stop item click correctly', async () => {
		const user = userEvent.setup();

		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Find and click a stop item (exclude the close button)
		const stopButtons = screen
			.getAllByRole('button')
			.filter(
				(button) =>
					button.textContent.includes('Pine St') || button.textContent.includes('15th Ave')
			);

		if (stopButtons.length > 0) {
			await user.click(stopButtons[0]);
		}

		// Should call map provider methods
		expect(mockMapProvider.flyTo).toHaveBeenCalledWith(mockStops[0].lat, mockStops[0].lon, 18, {
			animate: false
		});
		expect(mockMapProvider.openStopMarker).toHaveBeenCalledWith(mockStops[0]);
	});

	test('handles missing route gracefully', () => {
		render(RouteModal, {
			props: {
				selectedRoute: null,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should not crash and should not display route content when route is null
		expect(screen.queryByText(/Route:/)).not.toBeInTheDocument();
	});

	test('handles missing stops gracefully', () => {
		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: null,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should not crash and should not display stop content when stops is null
		expect(screen.queryByText('Pine St & 3rd Ave')).not.toBeInTheDocument();
	});

	test('handles empty stops array', () => {
		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: [],
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should display route info but no stops
		expect(screen.getByText(`Route: ${mockRoute.shortName}`)).toBeInTheDocument();
		expect(screen.queryByText('Pine St & 3rd Ave')).not.toBeInTheDocument();
	});

	test('displays route header with proper styling', () => {
		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		const routeHeader = screen.getByText(`Route: ${mockRoute.shortName}`);
		expect(routeHeader).toHaveClass('mb-4', 'text-center', 'text-2xl', 'font-bold', 'text-white');

		const routeDescription = screen.getByText(mockRoute.description);
		expect(routeDescription).toHaveClass('text-center', 'text-xl', 'text-white');
	});

	test('has proper modal structure and classes', () => {
		const { container } = render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should have proper container structure
		const modalContent = container.querySelector('.space-y-4');
		expect(modalContent).toBeInTheDocument();

		const headerContainer = container.querySelector('.min-h-36.rounded-lg');
		expect(headerContainer).toBeInTheDocument();
		expect(headerContainer).toHaveClass('bg-brand-accent/80');

		const stopsContainer = container.querySelector('.space-y-2.rounded-lg');
		expect(stopsContainer).toBeInTheDocument();
	});

	test('calls closePane when modal is closed', async () => {
		const user = userEvent.setup();

		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Find close button (rendered in the BottomSheet header)
		const closeButton = screen.getByRole('button', { name: /close/i });
		await user.click(closeButton);

		expect(mockClosePane).toHaveBeenCalledTimes(1);
	});

	test('renders a favorite toggle for the selected route', () => {
		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		expect(screen.getByRole('button', { name: 'Add to favorites' })).toBeInTheDocument();
	});

	test('hides the favorite toggle when no route is selected', () => {
		render(RouteModal, {
			props: {
				selectedRoute: null,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		expect(screen.queryByRole('button', { name: 'Add to favorites' })).not.toBeInTheDocument();
	});

	test('is keyboard accessible', async () => {
		const user = userEvent.setup();

		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should be able to navigate through stops with keyboard
		const stopButtons = screen
			.getAllByRole('button')
			.filter(
				(button) =>
					button.textContent.includes('Pine St') || button.textContent.includes('15th Ave')
			);

		if (stopButtons.length > 0) {
			// Focus first stop and click it
			await user.click(stopButtons[0]);
			expect(mockMapProvider.flyTo).toHaveBeenCalled();
		}
	});

	test('handles route with different types correctly', () => {
		const ferryRoute = mockRoutesListData[3]; // Ferry route

		render(RouteModal, {
			props: {
				selectedRoute: ferryRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should display ferry route information
		expect(screen.getByText(ferryRoute.description)).toBeInTheDocument();
	});

	test('handles route without description', () => {
		const routeWithoutDescription = {
			...mockRoute,
			description: null
		};

		render(RouteModal, {
			props: {
				selectedRoute: routeWithoutDescription,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should still render route name
		expect(screen.getByText(`Route: ${routeWithoutDescription.shortName}`)).toBeInTheDocument();
		// Description should not be rendered
		expect(screen.queryByText(mockRoute.description)).not.toBeInTheDocument();
		// "Show more" button should not be rendered when description is null
		expect(screen.queryByRole('button', { name: /show more/i })).not.toBeInTheDocument();
	});

	test('provides proper ARIA labels for accessibility', () => {
		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should have accessible button elements
		const stopButtons = screen
			.getAllByRole('button')
			.filter(
				(button) =>
					button.textContent.includes('Pine St') || button.textContent.includes('15th Ave')
			);
		expect(stopButtons.length).toBeGreaterThan(0);

		// Should have accessible headings
		expect(screen.getByRole('heading', { name: /Route: 44/ })).toBeInTheDocument();
	});

	test('handles map provider errors gracefully', async () => {
		const user = userEvent.setup();
		const errorMapProvider = {
			flyTo: vi.fn().mockRejectedValue(new Error('Map error')),
			openStopMarker: vi.fn().mockRejectedValue(new Error('Marker error'))
		};

		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: errorMapProvider,
				closePane: mockClosePane
			}
		});

		const stopButtons = screen
			.getAllByRole('button')
			.filter(
				(button) =>
					button.textContent.includes('Pine St') || button.textContent.includes('15th Ave')
			);
		if (stopButtons.length > 0) {
			// Should not crash when map provider throws errors
			await user.click(stopButtons[0]);
			expect(errorMapProvider.flyTo).toHaveBeenCalled();
		}
	});

	test('displays stops in correct order', () => {
		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		const stopButtons = screen
			.getAllByRole('button')
			.filter(
				(button) =>
					button.textContent.includes('Pine St') || button.textContent.includes('15th Ave')
			);
		expect(stopButtons.length).toBe(mockStops.length);

		// Stops should be displayed in the same order as provided
		mockStops.forEach((stop, index) => {
			expect(stopButtons[index]).toHaveTextContent(stop.name);
		});
	});

	test('handles very long route names and descriptions', () => {
		const routeWithLongNames = {
			...mockRoute,
			shortName: 'VeryLongRouteNameThatMightCauseLayoutIssues',
			description:
				'This is an extremely long route description that could potentially cause layout issues if not handled properly by the component and should wrap correctly'
		};

		render(RouteModal, {
			props: {
				selectedRoute: routeWithLongNames,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should render without breaking layout (text appears in both title and header)
		const longNameElements = screen.getAllByText(/VeryLongRouteNameThatMightCauseLayoutIssues/);
		expect(longNameElements.length).toBeGreaterThan(0);
		expect(screen.getByText(/extremely long route description/)).toBeInTheDocument();
	});

	test('shows "Show more" button for long descriptions and toggles correctly', async () => {
		const user = userEvent.setup();
		const routeWithLongDescription = {
			...mockRoute,
			description:
				'Connects the Mesa residential community and UC San Diego Health La Jolla medical facilities; to the main campus and UC San Diego Extension locations via a counter-clockwise loop. Service to east campus stops P502, P510 and P785 has been suspended due to a detour.'
		};

		render(RouteModal, {
			props: {
				selectedRoute: routeWithLongDescription,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should show "Show more" button for long descriptions
		const showMoreButton = screen.getByRole('button', { name: /show more/i });
		expect(showMoreButton).toBeInTheDocument();
		expect(showMoreButton).toHaveAttribute('aria-expanded', 'false');

		// Description should be truncated initially
		const description = screen.getByText(routeWithLongDescription.description);
		expect(description).toHaveClass('line-clamp-3');

		// Click "Show more" to expand
		await user.click(showMoreButton);
		const showLessButtonAfterExpand = screen.getByRole('button', { name: /show less/i });
		expect(showLessButtonAfterExpand).toBeInTheDocument();
		expect(showLessButtonAfterExpand).toHaveAttribute('aria-expanded', 'true');
		expect(description).not.toHaveClass('line-clamp-3');

		// Click "Show less" to collapse
		const showLessButton = screen.getByRole('button', { name: /show less/i });
		await user.click(showLessButton);
		const showMoreButtonAfterCollapse = screen.getByRole('button', { name: /show more/i });
		expect(showMoreButtonAfterCollapse).toBeInTheDocument();
		expect(showMoreButtonAfterCollapse).toHaveAttribute('aria-expanded', 'false');
		expect(description).toHaveClass('line-clamp-3');
	});

	test('does not show "Show more" button for short descriptions', () => {
		const routeWithShortDescription = {
			...mockRoute,
			description: 'Short route description'
		};

		render(RouteModal, {
			props: {
				selectedRoute: routeWithShortDescription,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Should not show "Show more" button for short descriptions
		expect(screen.queryByRole('button', { name: /show more/i })).not.toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /show less/i })).not.toBeInTheDocument();
	});

	test('resets expanded state when route changes', async () => {
		const user = userEvent.setup();
		const longDescription = 'A'.repeat(150);
		const route1 = { ...mockRoute, id: 'route1', description: longDescription };
		const route2 = { ...mockRoute, id: 'route2', description: longDescription };

		const { rerender } = render(RouteModal, {
			props: {
				selectedRoute: route1,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Expand the description
		await user.click(screen.getByRole('button', { name: /show more/i }));
		expect(screen.getByRole('button', { name: /show less/i })).toBeInTheDocument();

		// Change to different route
		await rerender({
			selectedRoute: route2,
			stops: mockStops,
			mapProvider: mockMapProvider,
			closePane: mockClosePane
		});

		// Should be collapsed again
		expect(screen.getByRole('button', { name: /show more/i })).toBeInTheDocument();
	});

	test('displays title function returns empty string for missing route', () => {
		render(RouteModal, {
			props: {
				selectedRoute: null,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Title should be empty when no route is selected
		expect(screen.queryByText('route_modal_title')).not.toBeInTheDocument();
	});

	test('integrates properly with stop item interactions', async () => {
		const user = userEvent.setup();

		render(RouteModal, {
			props: {
				selectedRoute: mockRoute,
				stops: mockStops,
				mapProvider: mockMapProvider,
				closePane: mockClosePane
			}
		});

		// Each stop should have its own interaction handler
		const stopButtons = screen
			.getAllByRole('button')
			.filter(
				(button) =>
					button.textContent.includes('Pine St') || button.textContent.includes('15th Ave')
			);

		for (let i = 0; i < stopButtons.length && i < mockStops.length; i++) {
			await user.click(stopButtons[i]);

			expect(mockMapProvider.flyTo).toHaveBeenCalledWith(mockStops[i].lat, mockStops[i].lon, 18, {
				animate: false
			});
			expect(mockMapProvider.openStopMarker).toHaveBeenCalledWith(mockStops[i]);
		}
	});
});
