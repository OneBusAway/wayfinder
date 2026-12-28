import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { env } from '$env/dynamic/public';
import { isolate } from '$lib/bidi';
import { msToLocalArrivalDepartureTimeString } from '$lib/dateTimeFormat';

// Writes out the values, so a test can only pass if they were passed along.
vi.mock('svelte-i18n', () => ({
	t: {
		subscribe: (fn: (translate: unknown) => void) => {
			fn((key: string, options?: { values?: Record<string, unknown> }) =>
				[key, ...Object.values(options?.values ?? {})].join(' ')
			);
			return () => undefined;
		}
	}
}));

import TripDetailsPane from '../TripDetailsPane.svelte';

const NOW = Date.UTC(2026, 6, 22, 19, 0);
const MIN = 60_000;
const STOPS = ['1_start', '1_middle', '1_last', '1_mine'];
const stop = { id: '1_mine', name: 'My Stop' };
const time = (ms: number) =>
	isolate(msToLocalArrivalDepartureTimeString(ms, env.PUBLIC_OBA_TIMEZONE));

function tripResponse(
	status: Record<string, unknown> | null = {},
	{ tripId = '1_trip', serviceDate = 123, previousTripId = '' } = {}
) {
	return {
		data: {
			entry: {
				tripId,
				serviceDate,
				routeId: '1_c',
				status: status && {
					vehicleId: '1_8129',
					activeTripId: tripId,
					predicted: true,
					lastUpdateTime: NOW - 10_000,
					closestStop: '1_start',
					closestStopTimeOffset: 5,
					nextStop: '1_middle',
					...status
				},
				schedule: {
					stopTimes: STOPS.map((stopId, i) => ({ stopId, arrivalTime: i * 60 })),
					previousTripId
				}
			},
			references: { stops: STOPS.map((id) => ({ id, name: `Name of ${id}` })), routes: [] }
		}
	};
}

const riderTimes = {
	isArrival: true,
	scheduled: NOW + 10 * MIN,
	displayTime: NOW + 7 * MIN,
	isPredicted: true,
	delay: -3,
	differsFromSchedule: true
};

const fetchMock = vi.fn();
const respond = (body: unknown) => ({ ok: true, json: async () => body });
const requestUrl = (call = 0) => new URL(fetchMock.mock.calls[call][0], 'http://localhost');

function renderPane(props: Record<string, unknown> = {}) {
	return render(TripDetailsPane, {
		props: { stop, tripId: '1_trip', serviceDate: 123, routeType: 3, riderTimes, ...props } as never
	});
}

const noop = () => undefined;

describe('TripDetailsPane', () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: NOW });
		vi.stubGlobal('fetch', fetchMock);
		fetchMock.mockReset().mockResolvedValue(respond(tripResponse()));
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	describe('the vehicle', () => {
		test('says which it is, that it is live, and how far off', async () => {
			renderPane();
			expect(await screen.findByText('vehicle.bus_number 8129')).toBeInTheDocument();
			expect(screen.getByText('trip_details.live')).toBeInTheDocument();
			expect(
				screen.getByText(`trip_details.near ${isolate('Name of 1_start')}`)
			).toBeInTheDocument();
			expect(screen.getByText('trip_details.stops_away 2')).toBeInTheDocument();
		});

		test("isn't shown at the rider's stop while it is still minutes away", async () => {
			fetchMock.mockResolvedValue(
				respond(
					tripResponse({ closestStop: '1_mine', closestStopTimeOffset: 240, nextStop: '1_mine' })
				)
			);
			renderPane();
			expect(
				await screen.findByText(`trip_details.next_stop ${isolate('Name of 1_mine')}`)
			).toBeInTheDocument();
			expect(screen.queryByText(/trip_details\.(near|stops_away)/)).not.toBeInTheDocument();
		});

		test('is on its way when nobody knows where', async () => {
			fetchMock.mockResolvedValue(
				respond(tripResponse({ closestStop: undefined, nextStop: undefined }))
			);
			renderPane();
			expect(await screen.findByText('trip_details.on_its_way')).toBeInTheDocument();
		});

		test('is last seen, not live, once it stops reporting', async () => {
			fetchMock.mockResolvedValue(respond(tripResponse({ lastUpdateTime: NOW - 4 * MIN })));
			renderPane();
			expect(
				await screen.findByText('vehicle.last_seen trip_details.minutes_ago 4')
			).toBeInTheDocument();
			expect(screen.queryByText('trip_details.live')).not.toBeInTheDocument();
		});

		test("isn't called live when the arrivals are out of date", async () => {
			renderPane({ stale: true });
			expect(await screen.findByText('vehicle.bus_number 8129')).toBeInTheDocument();
			expect(screen.queryByText('trip_details.live')).not.toBeInTheDocument();
		});

		test('may be finishing an earlier trip, where its position says nothing about this one', async () => {
			fetchMock.mockResolvedValue(
				respond(tripResponse({ activeTripId: '1_before' }, { previousTripId: '1_before' }))
			);
			renderPane();
			expect(await screen.findByText('trip_details.previous_trip')).toBeInTheDocument();
			expect(screen.queryByText(/trip_details\.(near|stops_away)/)).not.toBeInTheDocument();
		});

		test.each([
			['there is none', null, {}],
			['it is on a later trip', { activeTripId: '1_later' }, {}],
			['it is not the one the row is about', {}, { vehicleId: '1_other' }]
		])('has no live location when %s', async (_why, status, props) => {
			vi.spyOn(console, 'warn').mockImplementation(noop);
			fetchMock.mockResolvedValue(respond(tripResponse(status)));
			renderPane({ ...props, riderTimes: { ...riderTimes, isPredicted: false } });
			expect(await screen.findByText('trip_details.no_live_location')).toBeInTheDocument();
			expect(screen.getByText('trip_details.from_schedule')).toBeInTheDocument();
			expect(screen.queryByText(/8129/)).not.toBeInTheDocument();
		});

		test("doesn't call a live time a scheduled one", async () => {
			fetchMock.mockResolvedValue(respond(tripResponse(null)));
			renderPane();
			expect(await screen.findByText('trip_details.no_live_location')).toBeInTheDocument();
			expect(screen.queryByText('trip_details.from_schedule')).not.toBeInTheDocument();
		});
	});

	describe('the stops before the rider', () => {
		const listed = () =>
			screen.queryAllByRole('listitem').map((item) => item.querySelector('bdi')?.textContent);
		const toggle = (name: string) => screen.findByRole('button', { name });

		test('are listed on request, from the next one the vehicle makes', async () => {
			renderPane();
			const button = await toggle('trip_details.stops_away 2');
			expect(button).toHaveAttribute('aria-expanded', 'false');
			expect(listed()).toEqual([]);

			await fireEvent.click(button);
			expect(button).toHaveAttribute('aria-expanded', 'true');
			expect(listed()).toEqual(['Name of 1_middle', 'Name of 1_last']);
		});

		test('have their scheduled times, and are labeled so', async () => {
			const serviceDate = NOW - 60 * MIN;
			fetchMock.mockResolvedValue(respond(tripResponse({}, { serviceDate })));
			renderPane({ serviceDate });
			await fireEvent.click(await toggle('trip_details.stops_away 2'));
			expect(screen.getByText('status.scheduled')).toBeInTheDocument();
			expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(
				msToLocalArrivalDepartureTimeString(serviceDate + MIN, env.PUBLIC_OBA_TIMEZONE)
			);
		});

		test('have no times on a trip that runs every so often', async () => {
			const response = tripResponse();
			Object.assign(response.data.entry, { frequency: { headway: 600 } });
			fetchMock.mockResolvedValue(respond(response));
			renderPane();
			await fireEvent.click(await toggle('trip_details.collapsed_stops 3'));
			expect(screen.queryByText('status.scheduled')).not.toBeInTheDocument();
			expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(/^Name of 1_start$/);
		});

		test('stay open, and lose the ones it has made, as the vehicle moves', async () => {
			renderPane();
			await fireEvent.click(await toggle('trip_details.stops_away 2'));
			fetchMock.mockResolvedValue(respond(tripResponse({ nextStop: '1_last' })));
			await vi.advanceTimersByTimeAsync(30_000);
			await toggle('trip_details.stops_away 1');
			await waitFor(() => expect(listed()).toEqual(['Name of 1_last']));
		});

		test.each([
			['there is no vehicle', null, {}],
			['it is on an earlier trip', { activeTripId: '1_before' }, { previousTripId: '1_before' }]
		])('start at the first of the trip when %s', async (_why, status, trip) => {
			fetchMock.mockResolvedValue(respond(tripResponse(status, trip)));
			renderPane();
			await fireEvent.click(await toggle('trip_details.collapsed_stops 3'));
			expect(listed()).toEqual(['Name of 1_start', 'Name of 1_middle', 'Name of 1_last']);
		});

		test("aren't called away once the vehicle stops reporting", async () => {
			fetchMock.mockResolvedValue(respond(tripResponse({ lastUpdateTime: NOW - 4 * MIN })));
			renderPane();
			expect(await toggle('trip_details.collapsed_stops 2')).toBeInTheDocument();
		});

		test.each([
			["the rider's is next", '1_mine'],
			['nobody knows where the vehicle is', undefined]
		])("aren't offered when %s", async (_why, nextStop) => {
			fetchMock.mockResolvedValue(respond(tripResponse({ nextStop })));
			renderPane();
			await screen.findByText('vehicle.bus_number 8129');
			expect(screen.queryByRole('button')).not.toBeInTheDocument();
		});
	});

	describe("the rider's stop", () => {
		test('has the time from the arrival row straight away', () => {
			fetchMock.mockReturnValue(new Promise(noop));
			renderPane();
			expect(
				screen.getByText(`trip_details.arrives_here ${time(riderTimes.displayTime)}`)
			).toBeInTheDocument();
			expect(
				screen.getByText(`trip_details.scheduled_time ${time(riderTimes.scheduled)}`)
			).toBeInTheDocument();
		});

		test('leaves out a schedule that says the same', () => {
			renderPane({ riderTimes: { ...riderTimes, differsFromSchedule: false } });
			expect(screen.queryByText(/scheduled_time/)).not.toBeInTheDocument();
		});

		test("has a departure at the trip's first stop", () => {
			renderPane({ riderTimes: { ...riderTimes, isArrival: false } });
			expect(screen.getByText(/trip_details\.departs_here/)).toBeInTheDocument();
		});

		test('promises nothing for a canceled trip', () => {
			renderPane({ riderTimes: null });
			expect(screen.queryByText(/trip_details\.(arrives|departs)_here/)).not.toBeInTheDocument();
		});
	});

	describe('requests', () => {
		test('ask for this trip, day and vehicle, and no particular moment', async () => {
			renderPane({ vehicleId: '1_8129' });
			await waitFor(() => expect(fetchMock).toHaveBeenCalled());
			expect(requestUrl().pathname).toBe('/api/oba/trip-details/1_trip');
			expect(Object.fromEntries(requestUrl().searchParams)).toMatchObject({
				serviceDate: '123',
				vehicleId: '1_8129'
			});
			expect(requestUrl().searchParams.has('time')).toBe(false);
		});

		test('keep a service date of zero', async () => {
			fetchMock.mockResolvedValue(respond(tripResponse({}, { serviceDate: 0 })));
			renderPane({ serviceDate: 0 });
			await waitFor(() => expect(requestUrl().searchParams.get('serviceDate')).toBe('0'));
		});

		test('repeat every 30 seconds, and stop with the pane', async () => {
			const { unmount } = renderPane();
			await screen.findByText('trip_details.stops_away 2');
			fetchMock.mockResolvedValue(respond(tripResponse({ nextStop: '1_last' })));
			await vi.advanceTimersByTimeAsync(30_000);
			expect(await screen.findByText('trip_details.stops_away 1')).toBeInTheDocument();

			unmount();
			await vi.advanceTimersByTimeAsync(60_000);
			expect(fetchMock).toHaveBeenCalledTimes(2);
		});

		test('are dropped when another trip is opened', async () => {
			let answerFirst: (value: unknown) => void = noop;
			fetchMock.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
			const { rerender } = renderPane();
			await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

			fetchMock.mockResolvedValue(
				respond(tripResponse({ vehicleId: '1_22' }, { tripId: '1_other' }))
			);
			await rerender({ tripId: '1_other' });
			expect(await screen.findByText('vehicle.bus_number 22')).toBeInTheDocument();
			answerFirst(respond(tripResponse()));
			await vi.advanceTimersByTimeAsync(0);
			expect(screen.queryByText('vehicle.bus_number 8129')).not.toBeInTheDocument();

			await vi.advanceTimersByTimeAsync(30_000);
			expect(requestUrl(2).pathname).toBe('/api/oba/trip-details/1_other');
			expect(fetchMock).toHaveBeenCalledTimes(3);
		});
	});

	describe('failures', () => {
		beforeEach(() => {
			vi.spyOn(console, 'error').mockImplementation(noop);
			vi.spyOn(console, 'warn').mockImplementation(noop);
		});

		test('are explained, and the rider can try again', async () => {
			fetchMock.mockResolvedValueOnce({ ok: false });
			renderPane();
			expect(await screen.findByText('trip_details.load_failed')).toBeInTheDocument();
			// The row's own time still stands.
			expect(screen.getByText(/trip_details\.arrives_here/)).toBeInTheDocument();

			await fireEvent.click(screen.getByRole('button', { name: 'search.retry' }));
			expect(await screen.findByText('vehicle.bus_number 8129')).toBeInTheDocument();
			expect(screen.queryByText('trip_details.load_failed')).not.toBeInTheDocument();
		});

		test('keep what was known when a later request fails', async () => {
			renderPane();
			await screen.findByText('vehicle.bus_number 8129');
			fetchMock.mockResolvedValue({ ok: false });
			await vi.advanceTimersByTimeAsync(30_000);
			expect(screen.getByText('vehicle.bus_number 8129')).toBeInTheDocument();
			expect(screen.queryByText('trip_details.load_failed')).not.toBeInTheDocument();
		});

		test("don't leave an old position called live", async () => {
			renderPane();
			await screen.findByText('trip_details.live');
			fetchMock.mockResolvedValue({ ok: false });
			await vi.advanceTimersByTimeAsync(150_000);
			expect(screen.queryByText('trip_details.live')).not.toBeInTheDocument();
			expect(screen.getByText('vehicle.last_seen trip_details.minutes_ago 2')).toBeInTheDocument();
		});

		test.each([
			['trip', { tripId: '1_wrong' }],
			['service date', { serviceDate: 1 }]
		])('include an answer about another %s', async (_what, wrong) => {
			fetchMock.mockResolvedValue(respond(tripResponse({}, wrong)));
			renderPane();
			expect(await screen.findByText('trip_details.load_failed')).toBeInTheDocument();
			expect(screen.queryByText('vehicle.bus_number 8129')).not.toBeInTheDocument();
		});
	});
});
