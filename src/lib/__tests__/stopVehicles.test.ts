import type { ArrivalAndDepartureListResponse } from 'onebusaway-sdk/resources/arrival-and-departure';
import { describe, expect, test } from 'vitest';
import { arrivalVehicleKey, stopVehiclesFromArrivals } from '$lib/stopVehicles';

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const ALL_ROUTES = new Set(['r_1', 'r_2']);

function arrival(tripId: string, minutes: number, overrides: Record<string, unknown> = {}) {
	const vehicleId = `v_${tripId}`;
	return {
		tripId,
		routeId: 'r_1',
		routeShortName: '1',
		tripHeadsign: 'Downtown',
		serviceDate: 0,
		stopSequence: 5,
		totalStopsInTrip: 20,
		predicted: true,
		predictedArrivalTime: NOW + minutes * MINUTE,
		scheduledArrivalTime: NOW + minutes * MINUTE,
		vehicleId,
		tripStatus: {
			vehicleId,
			activeTripId: tripId,
			position: { lat: 47.6, lon: -122.3 },
			nextStop: 's_next',
			status: 'SCHEDULED',
			predicted: true,
			lastUpdateTime: NOW
		},
		...overrides
	};
}

function vehiclesFor(arrivals: unknown[], routeIds = ALL_ROUTES) {
	const response = {
		data: {
			entry: { arrivalsAndDepartures: arrivals },
			references: {
				routes: [
					{ id: 'r_1', type: 3, shortName: '1' },
					{ id: 'r_2', type: 0, shortName: '2' }
				],
				trips: [],
				stops: [{ id: 's_next', name: 'Pine St' }]
			}
		}
	} as unknown as ArrivalAndDepartureListResponse;
	return stopVehiclesFromArrivals(response, { routeIds, now: NOW });
}

describe('stopVehiclesFromArrivals', () => {
	test('returns the vehicle behind each listed arrival, with what its popup needs', () => {
		const [vehicle] = vehiclesFor([arrival('a', 3)]);
		expect(vehicle).toMatchObject({
			key: 'v_a',
			routeId: 'r_1',
			routeType: 3,
			tripIds: ['a'],
			trip: { id: 'a', tripHeadsign: 'Downtown', routeShortName: '1', nextStopName: 'Pine St' }
		});
	});

	test('says when each vehicle reaches the stop, and when it was due', () => {
		const late = arrival('a', 5, { scheduledArrivalTime: NOW + MINUTE });
		expect(vehiclesFor([late])[0].trip).toMatchObject({
			arrivalTime: NOW + 5 * MINUTE,
			scheduledArrivalTime: NOW + MINUTE
		});
	});

	test('keeps the arrival time of a vehicle waiting at the stop', () => {
		const waiting = arrival('a', -2, {
			scheduledDepartureTime: NOW + 3 * MINUTE,
			predictedDepartureTime: NOW + 3 * MINUTE
		});
		expect(vehiclesFor([waiting])[0].trip.arrivalTime).toBe(NOW - 2 * MINUTE);
	});

	// A bus can report its position with no prediction for this stop. Its scheduled
	// time isn't evidence that it's on time.
	test('has no due time to compare with when the arrival is not predicted', () => {
		const unpredicted = arrival('a', 5, { predicted: false, predictedArrivalTime: 0 });
		const { trip } = vehiclesFor([unpredicted])[0];
		expect(trip.arrivalTime).toBe(NOW + 5 * MINUTE);
		expect(trip.scheduledArrivalTime).toBeUndefined();
	});

	test('gives an arrival the same key as its vehicle', () => {
		const listed = arrival('a', 3);
		expect(arrivalVehicleKey(listed as never)).toBe(vehiclesFor([listed])[0].key);
	});

	test('leaves out buses that have already gone, and routes the map is not drawing', () => {
		const arrivals = [
			arrival('gone', -3),
			arrival('here', 2),
			arrival('other', 4, { routeId: 'r_2' })
		];
		expect(vehiclesFor(arrivals, new Set(['r_1'])).map((v) => v.key)).toEqual(['v_here']);
	});

	// A laid-over bus is still reported on the trip it is finishing.
	test('includes a bus that is still finishing its previous trip', () => {
		const next = arrival('next', 8);
		next.tripStatus.activeTripId = 'previous';
		const [vehicle] = vehiclesFor([next]);
		expect(vehicle.tripIds).toEqual(['next']);
		expect(vehicle.trip.id).toBe('next');
	});

	test('draws a bus once when it serves the stop more than once', () => {
		const loop = arrival('later', 40, { vehicleId: 'v_a' });
		const vehicles = vehiclesFor([arrival('a', 3), loop]);
		expect(vehicles).toHaveLength(1);
		expect(vehicles[0].tripIds).toEqual(['a', 'later']);
	});

	test('falls back to the trip before a vehicle is assigned', () => {
		const scheduled = arrival('a', 3, { vehicleId: '' });
		scheduled.tripStatus.vehicleId = '';
		expect(vehiclesFor([scheduled])[0].key).toBe('a');
	});

	test('draws a bus with no id once when it serves the stop more than once', () => {
		const first = arrival('a', 3, { vehicleId: '' });
		const later = arrival('later', 40, { vehicleId: '' });
		first.tripStatus.vehicleId = '';
		later.tripStatus.vehicleId = '';
		later.tripStatus.activeTripId = 'a';
		const vehicles = vehiclesFor([first, later]);
		expect(vehicles).toHaveLength(1);
		expect(vehicles[0].tripIds).toEqual(['a', 'later']);
	});

	test.each([
		['no trip status', { tripStatus: undefined }],
		['no position', { tripStatus: { status: 'SCHEDULED' } }],
		['a (0, 0) position', { tripStatus: { position: { lat: 0, lon: 0 } } }],
		['a canceled trip', { tripStatus: { position: { lat: 1, lon: 1 }, status: 'CANCELED' } }]
	])('skips an arrival with %s', (_name, overrides) => {
		expect(vehiclesFor([arrival('a', 3, overrides)])).toEqual([]);
	});

	// OneBusAway places a scheduled trip at its first stop before it starts.
	test('skips a scheduled trip that has not started, but not one under way', () => {
		const status = { position: { lat: 1, lon: 1 }, predicted: false, status: 'default' };
		const waiting = arrival('waiting', 30, {
			vehicleId: '',
			tripStatus: { ...status, activeTripId: 'waiting', scheduledDistanceAlongTrip: 0 }
		});
		const underWay = arrival('under_way', 5, {
			vehicleId: '',
			tripStatus: { ...status, activeTripId: 'under_way', scheduledDistanceAlongTrip: 1200 }
		});
		expect(vehiclesFor([underWay, waiting]).map((v) => v.key)).toEqual(['under_way']);
	});

	test('keeps a live bus waiting at the start of its trip', () => {
		const live = arrival('a', 10);
		Object.assign(live.tripStatus, { scheduledDistanceAlongTrip: 0 });
		expect(vehiclesFor([live])).toHaveLength(1);
	});

	test('returns nothing without a response', () => {
		expect(stopVehiclesFromArrivals(null, { routeIds: ALL_ROUTES })).toEqual([]);
	});
});
