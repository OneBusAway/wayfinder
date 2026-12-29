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
			fn((key, options) => [key, ...Object.values(options?.values ?? {})].join(' '));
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

	test('names the stop in a heading, with its number and direction', () => {
		render(StopBottomSheet, { props: defaultProps });

		expect(screen.getByRole('heading', { level: 2, name: mockStopData.name })).toBeInTheDocument();
		expect(
			screen.getByText('stop_subtitle.code_direction 75403 stop_subtitle.N')
		).toBeInTheDocument();
	});

	test('says when the arrivals were last updated', async () => {
		render(StopBottomSheet, { props: defaultProps });

		const refresh = screen.getByRole('button', { name: /^arrivals\.updat/ });
		await waitFor(() => expect(refresh).toHaveAccessibleName(/^arrivals\.updated .*\d:\d\d/));
		const calls = global.fetch.mock.calls.length;
		await fireEvent.click(refresh);
		expect(global.fetch.mock.calls.length).toBeGreaterThan(calls);
	});

	test("takes its arrivals with it, so that the next stop doesn't start from them", async () => {
		let arrivals = null;
		const { unmount } = render(StopBottomSheet, {
			props: {
				...defaultProps,
				get arrivalsAndDeparturesResponse() {
					return arrivals;
				},
				set arrivalsAndDeparturesResponse(value) {
					arrivals = value;
				}
			}
		});
		await waitFor(() => expect(arrivals).toEqual(mockArrivalsAndDeparturesResponse));
		unmount();
		expect(arrivals).toBeNull();
	});

	test('Escape steps back one thing at a time: the arrival, then the stop', async () => {
		const { container } = render(StopBottomSheet, { props: defaultProps });
		await waitFor(() =>
			expect(container.querySelector('[data-arrival-row] button')).not.toBeNull()
		);
		const row = container.querySelector('[data-arrival-row] button');
		await fireEvent.click(row);
		expect(row).toHaveAttribute('aria-expanded', 'true');

		await fireEvent.keyDown(window, { code: 'Escape' });
		expect(defaultProps.closePane).not.toHaveBeenCalled();
		await waitFor(() => expect(row).toHaveAttribute('aria-expanded', 'false'));

		await fireEvent.keyDown(window, { code: 'Escape' });
		expect(defaultProps.closePane).toHaveBeenCalledTimes(1);
	});

	test('Escape first closes what is open on the map', async () => {
		const onEscape = vi.fn(() => true);
		render(StopBottomSheet, { props: { ...defaultProps, onEscape } });

		await fireEvent.keyDown(window, { code: 'Escape' });

		expect(onEscape).toHaveBeenCalled();
		expect(defaultProps.closePane).not.toHaveBeenCalled();
	});

	test('renders a Stop Info link to the standalone stop page', () => {
		render(StopBottomSheet, { props: defaultProps });

		expect(screen.getByRole('link', { name: 'stop_details.stop_info' })).toHaveAttribute(
			'href',
			`/stops/${mockStopData.id}`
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
