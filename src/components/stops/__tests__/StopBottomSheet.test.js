/* eslint-disable no-restricted-syntax */
import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { expect, test, describe, vi, beforeEach } from 'vitest';
import StopBottomSheet from '../StopBottomSheet.svelte';
import {
	mockStopData,
	mockArrivalsAndDeparturesResponse
} from '../../../tests/fixtures/obaData.js';

// Mock svelte-i18n
vi.mock('svelte-i18n', () => ({
	t: {
		subscribe: vi.fn((fn) => {
			// Echoes keys, except direction_bound, which mirrors its real en.json
			// template so the assertion below can observe what {direction} resolved to.
			fn((key, options) =>
				key === 'direction_bound' ? `${options?.values?.direction} bound` : key
			);
			return { unsubscribe: () => {} };
		})
	},
	isLoading: {
		subscribe: vi.fn((fn) => {
			fn(false);
			return { unsubscribe: () => {} };
		})
	},
	locale: {
		subscribe: vi.fn((fn) => {
			fn('en');
			return { unsubscribe: () => {} };
		})
	}
}));

global.fetch = vi.fn();

describe('StopBottomSheet', () => {
	const defaultProps = {
		stop: mockStopData,
		closePane: vi.fn(),
		handleUpdateRouteMap: vi.fn(),
		tripSelected: vi.fn()
	};

	beforeEach(() => {
		vi.clearAllMocks();
		global.fetch.mockResolvedValue({
			ok: true,
			json: async () => mockArrivalsAndDeparturesResponse
		});
	});

	test('renders the condensed stop header with stop number, direction and routes', async () => {
		render(StopBottomSheet, { props: defaultProps });

		expect(screen.getByText(mockStopData.name)).toBeInTheDocument();

		await waitFor(() => {
			// "direction.N", not "N" -- the raw compass code must not reach the sentence.
			expect(screen.getByText('stop #75403 · direction.N bound · 10, 11')).toBeInTheDocument();
		});
	});

	test('renders a Stop Info link to the standalone stop page', () => {
		render(StopBottomSheet, { props: defaultProps });

		expect(screen.getByRole('link', { name: 'stop_details.stop_info' })).toHaveAttribute(
			'href',
			`/stops/${mockStopData.id}`
		);
	});

	test('URL-encodes stop.id with reserved path characters in the Stop Info link', () => {
		render(StopBottomSheet, {
			props: {
				...defaultProps,
				stop: { ...mockStopData, id: '1_stop#A/B' }
			}
		});

		expect(screen.getByRole('link', { name: 'stop_details.stop_info' })).toHaveAttribute(
			'href',
			'/stops/1_stop%23A%2FB'
		);
	});

	test('renders a favorite toggle in the action row', () => {
		render(StopBottomSheet, { props: defaultProps });

		expect(screen.getByRole('button', { name: 'favorites.add' })).toBeInTheDocument();
	});

	test('does not render a schedule link', () => {
		render(StopBottomSheet, { props: defaultProps });

		expect(
			screen.queryByRole('link', { name: 'schedule_for_stop.view_schedule' })
		).not.toBeInTheDocument();
	});

	test('close button calls closePane', async () => {
		const user = userEvent.setup();
		render(StopBottomSheet, { props: defaultProps });

		await user.click(screen.getByRole('button', { name: 'sheet.close' }));

		expect(defaultProps.closePane).toHaveBeenCalledTimes(1);
	});

	test('Escape calls closePane', async () => {
		render(StopBottomSheet, { props: defaultProps });

		await fireEvent.keyDown(window, { code: 'Escape' });

		expect(defaultProps.closePane).toHaveBeenCalledTimes(1);
	});

	test('does not render the hero card inside the sheet', async () => {
		render(StopBottomSheet, { props: defaultProps });

		await waitFor(() => {
			expect(global.fetch).toHaveBeenCalled();
		});

		// The hero card renders the "routes: ..." line; the condensed header does not.
		expect(screen.queryByText(/^routes:/)).not.toBeInTheDocument();
	});

	test('renders arrivals from the fetched data', async () => {
		render(StopBottomSheet, { props: defaultProps });

		// ArrivalDeparture now renders the route short name inside a separate
		// RouteBadge and the headsign in its own element, so assert on each
		// piece rather than the old concatenated "route - headsign" string.
		await waitFor(() => {
			expect(
				screen.getByText(
					mockArrivalsAndDeparturesResponse.data.entry.arrivalsAndDepartures[0].tripHeadsign
				)
			).toBeInTheDocument();
			expect(
				screen.getByText(
					mockArrivalsAndDeparturesResponse.data.entry.arrivalsAndDepartures[0].routeShortName
				)
			).toBeInTheDocument();
		});
	});
});
