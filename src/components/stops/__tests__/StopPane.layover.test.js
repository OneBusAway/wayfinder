/* eslint-disable no-restricted-syntax */
// The arrivals list itself: which rows it has, and opening and closing them. The
// row body (ArrivalDeparture) is stubbed, so each row shows up as one call to it.
import { fireEvent, render, waitFor } from '@testing-library/svelte';
import { expect, test, describe, vi, beforeEach } from 'vitest';
import StopPane from '../StopPane.svelte';
import analytics from '$lib/Insights';
import { tick } from 'svelte';
import ArrivalDeparture from '$components/ArrivalDeparture.svelte';
import TripDetailsPane from '$components/oba/TripDetailsPane.svelte';
import {
	mockStopData,
	mockArrivalsAndDeparturesResponse
} from '../../../tests/fixtures/obaData.js';

const stubComponent = vi.hoisted(() => () => ({
	default: vi.fn(() => ({ $set: vi.fn(), $destroy: vi.fn(), $on: vi.fn() }))
}));

vi.mock('$components/ArrivalDeparture.svelte', stubComponent);
vi.mock('$components/oba/TripDetailsPane.svelte', stubComponent);
vi.mock('$components/surveys/SurveyModal.svelte', stubComponent);
vi.mock('$components/surveys/SurveyBanner.svelte', stubComponent);
vi.mock('$components/service-alerts/ServiceAlerts.svelte', stubComponent);
vi.mock('$components/stops/OnDemandStopCard.svelte', stubComponent);

vi.mock('$stores/surveyStore', async () => {
	const { createMockStore } = await import('../../../tests/helpers/test-utils.js');
	return {
		surveyStore: createMockStore(null),
		showSurveyModal: { set: vi.fn() },
		markSurveyAnswered: vi.fn()
	};
});

vi.mock('$lib/Insights', () => ({
	default: { reportArrivalClicked: vi.fn() }
}));

vi.mock('svelte-i18n', () => ({
	t: {
		subscribe: vi.fn((fn) => {
			fn((key) => key);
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

global.fetch = vi.fn();

function responseWith(arrivalsAndDepartures) {
	return {
		...mockArrivalsAndDeparturesResponse,
		data: {
			...mockArrivalsAndDeparturesResponse.data,
			entry: { ...mockArrivalsAndDeparturesResponse.data.entry, arrivalsAndDepartures }
		}
	};
}

/** Two trips on one route by one bus, each with a row of its own. */
function makeSameBusTwice(now) {
	const { arrival } = makeLayoverPair(now);
	const time = now + 1500000;
	const later = {
		...arrival,
		tripId: '1_later_trip',
		blockTripSequence: 8,
		predictedArrivalTime: time,
		scheduledArrivalTime: time
	};
	return { arrival, later };
}

// Vehicle 1_4391 finishes trip A at this stop (its final stop) and then
// starts trip B here (first stop, next trip in its block).
function makeLayoverPair(now) {
	const base = mockArrivalsAndDeparturesResponse.data.entry.arrivalsAndDepartures[0];
	const arrival = {
		...base,
		tripId: '1_layover_arrival',
		tripHeadsign: 'Capitol Hill Via 15th Ave E',
		vehicleId: '1_4391',
		stopSequence: 20,
		totalStopsInTrip: 21,
		blockTripSequence: 5,
		predictedArrivalTime: now + 120000,
		scheduledArrivalTime: now + 120000
	};
	const departure = {
		...base,
		tripId: '1_layover_departure',
		tripHeadsign: 'Downtown Seattle',
		vehicleId: '1_4391',
		stopSequence: 0,
		totalStopsInTrip: 13,
		blockTripSequence: 6,
		predictedArrivalTime: now + 1080000,
		scheduledArrivalTime: now + 1080000
	};
	return { arrival, departure };
}

function renderedTripIds() {
	return ArrivalDeparture.mock.calls.map(([, props]) => props.arrivalDeparture.tripId);
}

describe('StopPane arrivals list', () => {
	const defaultProps = { stop: mockStopData, handleUpdateRouteMap: vi.fn(), tripSelected: vi.fn() };

	beforeEach(() => {
		vi.clearAllMocks();
		global.fetch.mockReset();
	});

	test('forwards the selected arrival to the map and clears it on toggle-off', async () => {
		const { departure } = makeLayoverPair(Date.now());
		global.fetch.mockImplementation(() => new Promise(() => {}));
		const tripSelected = vi.fn();
		const handleUpdateRouteMap = vi.fn();
		const { container } = render(StopPane, {
			props: {
				stop: mockStopData,
				tripSelected,
				handleUpdateRouteMap,
				arrivalsAndDeparturesResponse: responseWith([departure])
			}
		});

		const button = container.querySelector('button[aria-expanded]');
		await fireEvent.click(button);
		expect(tripSelected).toHaveBeenLastCalledWith({ detail: departure });
		expect(handleUpdateRouteMap).toHaveBeenLastCalledWith({ detail: { show: true } });
		await fireEvent.click(button);
		expect(tripSelected).toHaveBeenLastCalledWith({ detail: null });
		expect(handleUpdateRouteMap).toHaveBeenLastCalledWith({ detail: { show: false } });
	});

	test('keeps an opened row and its details on one clock between refreshes', async () => {
		vi.useFakeTimers();
		try {
			vi.setSystemTime(new Date('2026-07-22T12:00:50Z'));
			const now = Date.now();
			const { arrival } = makeLayoverPair(now);
			const waiting = {
				...arrival,
				predicted: true,
				stopSequence: 5,
				scheduledArrivalTime: now,
				predictedArrivalTime: now,
				scheduledDepartureTime: now + 180000,
				predictedDepartureTime: now + 180000
			};
			global.fetch.mockImplementation(() => new Promise(() => {}));
			const { container } = render(StopPane, {
				props: { ...defaultProps, arrivalsAndDeparturesResponse: responseWith([waiting]) }
			});
			await fireEvent.click(container.querySelector('button[aria-expanded]'));
			const row = ArrivalDeparture.mock.lastCall[1];
			const details = TripDetailsPane.mock.lastCall[1];
			expect(details.riderTimes.isArrival).toBe(true);

			// The minute turns with no refresh: the bus is now waiting to leave.
			await vi.advanceTimersByTimeAsync(20000);
			expect(row.now).toBe(now + 20000);
			expect(details.riderTimes).toMatchObject({
				isArrival: false,
				displayTime: waiting.predictedDepartureTime
			});
		} finally {
			vi.useRealTimers();
		}
	});

	test('opens the arrival behind a vehicle, brings it into view and collapses it', async () => {
		const { departure } = makeLayoverPair(Date.now());
		const other = { ...departure, tripId: '1_other', vehicleId: '1_22' };
		global.fetch.mockImplementation(() => new Promise(() => {}));
		const scrollIntoView = vi.fn();
		Element.prototype.scrollIntoView = scrollIntoView;
		const tripSelected = vi.fn();
		const { container, component } = render(StopPane, {
			props: {
				stop: mockStopData,
				tripSelected,
				arrivalsAndDeparturesResponse: responseWith([other, departure])
			}
		});
		const states = () =>
			[...container.querySelectorAll('button[aria-expanded]')].map((button) =>
				button.getAttribute('aria-expanded')
			);

		component.openArrivalOf('1_4391');
		await tick();
		await waitFor(() => expect(states()).toEqual(['false', 'true']));
		expect(tripSelected).toHaveBeenLastCalledWith({ detail: departure });
		await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());

		expect(component.collapseArrival()).toBe(true);
		await waitFor(() => expect(states()).toEqual(['false', 'false']));
		expect(tripSelected).toHaveBeenLastCalledWith({ detail: null });
		expect(component.collapseArrival()).toBe(false);
	});

	test('clears the selection when the opened arrival leaves the list', async () => {
		const { departure } = makeLayoverPair(Date.now());
		global.fetch
			.mockResolvedValueOnce({ ok: true, json: async () => responseWith([departure]) })
			.mockResolvedValue({
				ok: true,
				json: async () => responseWith([{ ...departure, tripId: '1_next' }])
			});
		const tripSelected = vi.fn();
		const { container, component } = render(StopPane, {
			props: { stop: mockStopData, tripSelected }
		});
		await waitFor(() => expect(container.querySelector('button[aria-expanded]')).not.toBeNull());
		await fireEvent.click(container.querySelector('button[aria-expanded]'));
		component.refresh();
		await waitFor(() => expect(tripSelected).toHaveBeenLastCalledWith({ detail: null }));
	});

	test('reports the arrival a rider points at, and marks the one they point at on the map', async () => {
		const { arrival, later } = makeSameBusTwice(Date.now());
		global.fetch.mockImplementation(() => new Promise(() => {}));
		const onArrivalPoint = vi.fn();
		const { container, rerender } = render(StopPane, {
			props: {
				stop: mockStopData,
				onArrivalPoint,
				arrivalsAndDeparturesResponse: responseWith([arrival, later])
			}
		});
		const pointed = () =>
			[...container.querySelectorAll('[data-arrival-row]')].map((row) =>
				row.hasAttribute('data-pointed')
			);
		const row = container.querySelector('[data-arrival-row]');
		await fireEvent.pointerEnter(row);
		expect(onArrivalPoint).toHaveBeenLastCalledWith({
			vehicleKey: '1_4391',
			routeId: arrival.routeId
		});
		expect(pointed()).toEqual([true, false]);
		await fireEvent.pointerLeave(row.parentElement);
		expect(onArrivalPoint).toHaveBeenLastCalledWith(null);
		expect(pointed()).toEqual([false, false]);

		await rerender({ pointedVehicleKey: '1_4391' });
		expect(pointed()).toEqual([true, true]);
		await rerender({ pointedVehicleKey: null, pointedRouteId: arrival.routeId });
		expect(pointed()).toEqual([true, true]);
		await rerender({ pointedRouteId: 'another' });
		expect(pointed()).toEqual([false, false]);
	});

	test('a tap does not count as pointing', async () => {
		const { departure } = makeLayoverPair(Date.now());
		global.fetch.mockImplementation(() => new Promise(() => {}));
		const onArrivalPoint = vi.fn();
		const { container } = render(StopPane, {
			props: {
				stop: mockStopData,
				onArrivalPoint,
				arrivalsAndDeparturesResponse: responseWith([departure])
			}
		});
		const row = container.querySelector('[data-arrival-row]');
		// jsdom's own pointer events have no pointerType.
		await fireEvent(row, Object.assign(new Event('pointerenter'), { pointerType: 'touch' }));
		expect(onArrivalPoint.mock.calls.flat().filter(Boolean)).toEqual([]);
		expect(row).not.toHaveAttribute('data-pointed');
	});

	test('stops pointing at an arrival that leaves the list under the pointer', async () => {
		const { arrival, later } = makeSameBusTwice(Date.now());
		global.fetch.mockImplementation(() => new Promise(() => {}));
		const onArrivalPoint = vi.fn();
		const { container, component } = render(StopPane, {
			props: {
				stop: mockStopData,
				onArrivalPoint,
				arrivalsAndDeparturesResponse: responseWith([arrival, later])
			}
		});
		await fireEvent.pointerEnter(container.querySelector('[data-arrival-row]'));
		global.fetch.mockResolvedValue({ ok: true, json: async () => responseWith([later]) });
		component.refresh();
		await waitFor(() => expect(onArrivalPoint).toHaveBeenLastCalledWith(null));

		// Nor does it come back marked: the pointer may have left meanwhile.
		const rowCount = () => container.querySelectorAll('[data-arrival-row]').length;
		await waitFor(() => expect(rowCount()).toBe(1));
		global.fetch.mockResolvedValue({
			ok: true,
			json: async () => responseWith([arrival, later])
		});
		component.refresh();
		await waitFor(() => expect(rowCount()).toBe(2));
		expect(container.querySelector('[data-pointed]')).toBeNull();
		expect(onArrivalPoint).toHaveBeenLastCalledWith(null);
	});

	test.each(['manual', 'poll'])(
		'keeps the selected trip and route visible after a completed %s refresh',
		async (refreshType) => {
			const { departure } = makeLayoverPair(Date.now());
			const refreshedDeparture = {
				...departure,
				predictedArrivalTime: departure.predictedArrivalTime + 60000
			};
			global.fetch
				.mockResolvedValueOnce({ ok: true, json: async () => responseWith([departure]) })
				.mockResolvedValueOnce({ ok: true, json: async () => responseWith([refreshedDeparture]) });
			const tripSelected = vi.fn();
			const handleUpdateRouteMap = vi.fn();
			const intervalSpy = vi.spyOn(global, 'setInterval');
			const { container, component } = render(StopPane, {
				props: { stop: mockStopData, tripSelected, handleUpdateRouteMap }
			});

			try {
				await waitFor(() => expect(ArrivalDeparture).toHaveBeenCalledTimes(1));
				await tick();
				const button = container.querySelector('button[aria-expanded]');
				await fireEvent.click(button);
				expect(button).toHaveAttribute('aria-expanded', 'true');
				expect(tripSelected).toHaveBeenLastCalledWith({ detail: departure });
				expect(handleUpdateRouteMap).toHaveBeenLastCalledWith({ detail: { show: true } });
				const selectionCalls = tripSelected.mock.calls.length;
				const routeCalls = handleUpdateRouteMap.mock.calls.length;
				const analyticsCalls = analytics.reportArrivalClicked.mock.calls.length;

				if (refreshType === 'manual') {
					component.refresh();
				} else {
					const [poll] = intervalSpy.mock.calls.find(([, delay]) => delay === 30000);
					poll();
				}

				// Wait for the new arrival object to reach the row, proving that the
				// refresh completed and replaced the previous reactive response.
				await waitFor(() => {
					expect(ArrivalDeparture.mock.lastCall[1].arrivalDeparture).toEqual(refreshedDeparture);
				});
				await tick();
				expect(global.fetch).toHaveBeenCalledTimes(2);
				expect(button).toHaveAttribute('aria-expanded', 'true');
				expect(tripSelected).toHaveBeenCalledTimes(selectionCalls);
				expect(tripSelected).toHaveBeenLastCalledWith({ detail: departure });
				expect(handleUpdateRouteMap).toHaveBeenCalledTimes(routeCalls);
				expect(handleUpdateRouteMap).toHaveBeenLastCalledWith({ detail: { show: true } });
				expect(analytics.reportArrivalClicked).toHaveBeenCalledTimes(analyticsCalls);

				await fireEvent.click(button);
				expect(button).toHaveAttribute('aria-expanded', 'false');
				expect(tripSelected).toHaveBeenLastCalledWith({ detail: null });
				expect(handleUpdateRouteMap).toHaveBeenLastCalledWith({ detail: { show: false } });
			} finally {
				intervalSpy.mockRestore();
			}
		}
	);

	test('does not report an arrival click when an unselected list refreshes', async () => {
		const { departure } = makeLayoverPair(Date.now());
		const refreshedDeparture = {
			...departure,
			predictedArrivalTime: departure.predictedArrivalTime + 60000
		};
		global.fetch
			.mockResolvedValueOnce({ ok: true, json: async () => responseWith([departure]) })
			.mockResolvedValueOnce({ ok: true, json: async () => responseWith([refreshedDeparture]) });
		const { container, component } = render(StopPane, { props: defaultProps });
		await waitFor(() => expect(ArrivalDeparture).toHaveBeenCalledTimes(1));
		await tick();
		const analyticsCalls = analytics.reportArrivalClicked.mock.calls.length;

		component.refresh();
		await waitFor(() => {
			expect(ArrivalDeparture.mock.lastCall[1].arrivalDeparture).toEqual(refreshedDeparture);
		});
		await tick();
		expect(global.fetch).toHaveBeenCalledTimes(2);
		expect(container.querySelector('button[aria-expanded]')).toHaveAttribute(
			'aria-expanded',
			'false'
		);
		expect(analytics.reportArrivalClicked).toHaveBeenCalledTimes(analyticsCalls);
	});

	test('renders a single departure row for a laid-over vehicle', async () => {
		const { arrival, departure } = makeLayoverPair(Date.now());
		global.fetch.mockResolvedValue({
			ok: true,
			json: async () => responseWith([arrival, departure])
		});

		render(StopPane, { props: defaultProps });

		await waitFor(() => {
			expect(ArrivalDeparture).toHaveBeenCalledTimes(1);
		});

		expect(renderedTripIds()).toEqual(['1_layover_departure']);
	});

	test('keeps both rows when the same vehicle returns on a later, non-adjoining trip', async () => {
		const { arrival, departure } = makeLayoverPair(Date.now());
		const laterVisit = { ...departure, tripId: '1_later_visit', blockTripSequence: 7 };
		global.fetch.mockResolvedValue({
			ok: true,
			json: async () => responseWith([arrival, laterVisit])
		});

		render(StopPane, { props: defaultProps });

		await waitFor(() => {
			expect(ArrivalDeparture).toHaveBeenCalledTimes(2);
		});

		expect(renderedTripIds()).toEqual(['1_layover_arrival', '1_later_visit']);
	});

	test('collapses the layover in server-seeded data before the first client fetch', async () => {
		const { arrival, departure } = makeLayoverPair(Date.now());
		// Keep the client fetch pending so only the seeded response can render.
		global.fetch.mockImplementation(() => new Promise(() => {}));

		render(StopPane, {
			props: { ...defaultProps, arrivalsAndDeparturesResponse: responseWith([arrival, departure]) }
		});

		await waitFor(() => {
			expect(ArrivalDeparture).toHaveBeenCalledTimes(1);
		});

		expect(renderedTripIds()).toEqual(['1_layover_departure']);
	});
});
