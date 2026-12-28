/* eslint-disable no-restricted-syntax */
import { render, screen, within } from '@testing-library/svelte';
import { expect, test, describe, vi, beforeEach } from 'vitest';
import StopPageHeader from '../StopPageHeader.svelte';
import { createMockPageStore } from '../../../tests/helpers/test-utils.js';

// Mock the $app/stores
vi.mock('$app/stores', () => ({
	page: {
		subscribe: vi.fn((fn) => {
			fn({
				url: new URL('https://example.com/stops/1_75403'),
				params: { stopID: '1_75403' },
				route: { id: '/stops/[stopID]' },
				data: {}
			});
			return { unsubscribe: vi.fn() };
		})
	},
	navigating: {
		subscribe: vi.fn((fn) => {
			fn(null);
			return () => {};
		})
	}
}));

// Mock svelte-i18n
vi.mock('svelte-i18n', () => ({
	t: {
		subscribe: vi.fn((fn) => {
			fn((key, options) => {
				// Return mock translations for specific keys
				const translations = {
					'arrivals_and_departures_for_stop.title': 'Arrivals & Departures',
					'schedule_for_stop.route_schedules': 'Route Schedules',
					'navigation.back_to_map': 'Back to Map',
					'favorites.add': 'Add to favorites',
					'favorites.remove': 'Remove from favorites',
					'stop_subtitle.code': 'Stop {code}',
					'stop_subtitle.code_direction': 'Stop {code}, {direction}',
					routes: 'Routes',
					// The header must render these, not the raw "N"/"S" compass codes.
					'stop_subtitle.N': 'northbound',
					'stop_subtitle.S': 'southbound'
				};
				return (translations[key] || key).replace(
					/\{(\w+)\}/g,
					(_, name) => options?.values?.[name]
				);
			});
			return { unsubscribe: () => {} };
		})
	},
	isLoading: {
		subscribe: vi.fn((fn) => {
			fn(false);
			return { unsubscribe: () => {} };
		})
	}
}));

describe('StopPageHeader', () => {
	let mockPageStore;

	beforeEach(() => {
		mockPageStore = createMockPageStore({
			route: { id: '/stops/[stopID]' },
			url: new URL('http://localhost:5173/stops/1_75403')
		});

		// Reset the page store mock for each test
		vi.clearAllMocks();
	});

	const defaultProps = {
		stopName: 'Pine St & 3rd Ave',
		stopId: '1_75403',
		stopDirection: 'N',
		stopLat: 47.6105,
		stopLon: -122.3363,
		stopCode: '75403'
	};

	const routes = [
		{ id: '1_100', shortName: '8', color: '28813F', textColor: 'FFFFFF', type: 3 },
		{ id: '1_101', shortName: '10', color: 'FFD700', type: 3 },
		{ id: '1_102', shortName: '2', type: 3 },
		{ id: '1_999', shortName: '99', type: 3 }
	];

	test('renders a favorite toggle next to the stop name', () => {
		render(StopPageHeader, { props: defaultProps });

		expect(screen.getByRole('button', { name: 'Add to favorites' })).toBeInTheDocument();
	});

	test('keeps the favorite toggle outside the heading accessible name', () => {
		render(StopPageHeader, { props: defaultProps });

		const heading = screen.getByRole('heading', { level: 1 });
		const toggle = screen.getByRole('button', { name: 'Add to favorites' });

		expect(heading).toHaveAccessibleName('Pine St & 3rd Ave');
		expect(heading.contains(toggle)).toBe(false);
	});

	test('displays stop name as main heading', () => {
		render(StopPageHeader, { props: defaultProps });

		const heading = screen.getByRole('heading', { level: 1 });
		expect(heading).toHaveTextContent('Pine St & 3rd Ave');
		expect(heading).toHaveClass('text-2xl', 'font-bold', 'text-surface-foreground');
	});

	test('shows the direction and stop code in a subtitle', () => {
		render(StopPageHeader, { props: defaultProps });

		expect(screen.getByText('Stop 75403, northbound')).toBeInTheDocument();
	});

	test('shows only the stop code when the stop has no direction', () => {
		render(StopPageHeader, {
			props: { ...defaultProps, stopDirection: '' }
		});

		expect(screen.getByText('Stop 75403')).toBeInTheDocument();
	});

	test('falls back to the stop id without its agency prefix when there is no stop code', () => {
		render(StopPageHeader, {
			props: { ...defaultProps, stopId: '1_12345', stopCode: null }
		});

		expect(screen.getByText('Stop 12345, northbound')).toBeInTheDocument();
	});

	test('handles different stop directions', () => {
		render(StopPageHeader, { props: { ...defaultProps, stopDirection: 'S' } });

		expect(screen.getByText('Stop 75403, southbound')).toBeInTheDocument();
	});

	test('includes CompassArrow component', () => {
		render(StopPageHeader, { props: defaultProps });

		expect(screen.getByTestId('compass-arrow')).toBeInTheDocument();
	});

	test('no longer renders the separate Stop ID and Direction chips', () => {
		render(StopPageHeader, { props: defaultProps });

		expect(screen.queryByText('Stop ID:')).not.toBeInTheDocument();
		expect(screen.queryByText('Direction:')).not.toBeInTheDocument();
	});

	describe('route pills', () => {
		test('shows one pill for each route that serves the stop', () => {
			render(StopPageHeader, {
				props: { ...defaultProps, routes, routeIds: ['1_100', '1_101'] }
			});

			const list = screen.getByRole('list', { name: 'Routes' });
			expect(within(list).getAllByRole('listitem')).toHaveLength(2);
			expect(within(list).getByText('8')).toBeInTheDocument();
			expect(within(list).getByText('10')).toBeInTheDocument();
		});

		test('does not show routes that do not serve the stop', () => {
			render(StopPageHeader, {
				props: { ...defaultProps, routes, routeIds: ['1_100'] }
			});

			expect(screen.queryByText('99')).not.toBeInTheDocument();
			expect(screen.queryByText('10')).not.toBeInTheDocument();
		});

		test('sorts pills in natural order, so 2 comes before 10', () => {
			render(StopPageHeader, {
				props: { ...defaultProps, routes, routeIds: ['1_101', '1_102', '1_100'] }
			});

			const items = within(screen.getByRole('list', { name: 'Routes' })).getAllByRole('listitem');
			expect(items.map((item) => item.textContent.trim())).toEqual(['2', '8', '10']);
		});

		test('uses the route color for the pill background', () => {
			render(StopPageHeader, {
				props: { ...defaultProps, routes, routeIds: ['1_100'] }
			});

			expect(screen.getByText('8')).toHaveStyle({ backgroundColor: '#28813F' });
		});

		test('falls back to the route id without its agency prefix when there is no short name', () => {
			render(StopPageHeader, {
				props: { ...defaultProps, routes: [{ id: '1_555' }], routeIds: ['1_555'] }
			});

			expect(screen.getByText('555')).toBeInTheDocument();
		});

		test('renders no route list when the stop has no routes', () => {
			render(StopPageHeader, { props: defaultProps });

			expect(screen.queryByRole('list')).not.toBeInTheDocument();
		});

		test('renders no route list when none of the routes serve the stop', () => {
			render(StopPageHeader, {
				props: { ...defaultProps, routes, routeIds: ['1_does-not-exist'] }
			});

			expect(screen.queryByRole('list')).not.toBeInTheDocument();
		});
	});

	test('renders tab navigation with correct links', () => {
		render(StopPageHeader, { props: defaultProps });

		// Check for arrivals & departures tab
		const arrivalsTab = screen.getByRole('link', { name: /arrivals & departures/i });
		expect(arrivalsTab).toHaveAttribute('href', '/stops/1_75403');

		// Check for schedule tab
		const scheduleTab = screen.getByRole('link', { name: /route schedules/i });
		expect(scheduleTab).toHaveAttribute('href', '/stops/1_75403/schedule');
	});

	test('highlights active tab based on current route', () => {
		// Test arrivals tab is active when on arrivals page
		mockPageStore.set({
			...mockPageStore._getValue(),
			route: { id: '/stops/[stopID]' }
		});

		render(StopPageHeader, { props: defaultProps });

		const arrivalsTab = screen.getByRole('link', { name: /arrivals & departures/i });
		// The active tab should have the current prop set to true
		expect(arrivalsTab).toBeInTheDocument();
	});

	test('highlights schedule tab when on schedule page', () => {
		// Test schedule tab is active when on schedule page
		mockPageStore.set({
			...mockPageStore._getValue(),
			route: { id: '/stops/[stopID]/schedule' }
		});

		render(StopPageHeader, { props: defaultProps });

		const scheduleTab = screen.getByRole('link', { name: /route schedules/i });
		expect(scheduleTab).toBeInTheDocument();
	});

	test('uses the stop id in the tab links', () => {
		render(StopPageHeader, { props: { ...defaultProps, stopId: '1_12345' } });

		const arrivalsTab = screen.getByRole('link', { name: /arrivals & departures/i });
		expect(arrivalsTab).toHaveAttribute('href', '/stops/1_12345');

		const scheduleTab = screen.getByRole('link', { name: /route schedules/i });
		expect(scheduleTab).toHaveAttribute('href', '/stops/1_12345/schedule');
	});

	test('handles long stop names gracefully', () => {
		const propsWithLongName = {
			...defaultProps,
			stopName: 'Very Long Stop Name That Should Still Display Properly In The Header'
		};

		render(StopPageHeader, { props: propsWithLongName });

		const heading = screen.getByRole('heading', { level: 1 });
		expect(heading).toHaveTextContent(
			'Very Long Stop Name That Should Still Display Properly In The Header'
		);
		// Lets the name wrap instead of pushing the favorite toggle off-screen.
		expect(heading).toHaveClass('min-w-0', 'break-words');
	});

	test('handles empty or missing props gracefully', () => {
		const emptyProps = {
			stopName: '',
			stopId: '',
			stopDirection: ''
		};

		// This should not throw an error
		expect(() => {
			render(StopPageHeader, { props: emptyProps });
		}).not.toThrow();
	});

	test('has proper accessibility structure', () => {
		render(StopPageHeader, { props: defaultProps });

		// Check main heading exists
		const heading = screen.getByRole('heading', { level: 1 });
		expect(heading).toBeInTheDocument();

		const allLinks = screen.getAllByRole('link');
		expect(allLinks).toHaveLength(3);

		const backToMapLink = screen.getByRole('link', { name: /back to map/i });
		expect(backToMapLink).toBeInTheDocument();
		expect(backToMapLink).toHaveAttribute('href', '/map/stops/1_75403');

		const tabLinks = allLinks.filter(
			(link) =>
				link.textContent.includes('Arrivals & Departures') ||
				link.textContent.includes('Route Schedules')
		);
		expect(tabLinks).toHaveLength(2);
	});

	test('renders back to map button with proper styling and functionality', () => {
		render(StopPageHeader, { props: defaultProps });

		const backToMapButton = screen.getByRole('link', { name: /back to map/i });

		expect(backToMapButton).toBeInTheDocument();
		expect(backToMapButton).toHaveAttribute('href', '/map/stops/1_75403');

		expect(backToMapButton).toHaveClass(
			'inline-flex',
			'items-center',
			'gap-2',
			'rounded-md',
			'bg-brand-accent',
			'px-4',
			'py-2',
			'text-sm',
			'font-medium',
			'text-white'
		);
	});

	// The Arrivals and Schedule pages share this header, so the link depends only on stopId.
	test.each([
		['a plain stop id', '1_75403', '/map/stops/1_75403'],
		['a stop id that needs encoding', '40_100 200', '/map/stops/40_100%20200']
	])('back to map returns to the selected stop for %s', (_label, stopId, expectedHref) => {
		render(StopPageHeader, { props: { ...defaultProps, stopId } });

		expect(screen.getByRole('link', { name: /back to map/i })).toHaveAttribute(
			'href',
			expectedHref
		);
	});

	test('back to map button contains proper icons', () => {
		render(StopPageHeader, { props: defaultProps });

		const backToMapButton = screen.getByRole('link', { name: /back to map/i });

		const icons = backToMapButton.querySelectorAll('svg');
		expect(icons).toHaveLength(2); // Arrow left and map icons
	});
});
