import type { ArrivalAndDepartureListResponse } from 'onebusaway-sdk/resources/arrival-and-departure';
import { describe, expect, it } from 'vitest';
import { nextArrivalFrom } from '$lib/nextArrival';

const NOW = Date.UTC(2026, 0, 5, 18);
const MIN = 60_000;

let trip = 0;
const arrival = (minutes: number, rest: Record<string, unknown> = {}) => ({
	tripId: `trip-${trip++}`,
	serviceDate: 1,
	routeShortName: '8',
	stopSequence: 3,
	totalStopsInTrip: 20,
	predicted: true,
	scheduledArrivalTime: NOW + minutes * MIN,
	predictedArrivalTime: NOW + minutes * MIN,
	...rest
});

const next = (...arrivals: unknown[]) =>
	nextArrivalFrom(
		{
			data: { entry: { arrivalsAndDepartures: arrivals } }
		} as unknown as ArrivalAndDepartureListResponse,
		NOW
	);

describe('nextArrivalFrom', () => {
	it('is the soonest, by the live time', () => {
		expect(
			next(
				arrival(9),
				arrival(4, { routeShortName: '40', predictedArrivalTime: NOW + 7 * MIN }),
				arrival(12)
			)
		).toEqual({ routeName: '40', minutes: 7, isPredicted: true, delay: 3, isHeadway: false });
	});

	it('leaves out what a rider cannot board', () => {
		expect(
			next(
				arrival(-2),
				arrival(1, { tripStatus: { status: 'CANCELED' } }),
				arrival(2, { stopSequence: 19 }),
				arrival(5, { predicted: false })
			)
		).toMatchObject({ minutes: 5, isPredicted: false });
	});

	it('is nothing when nothing is coming', () => {
		expect(next()).toBeNull();
		expect(nextArrivalFrom(null, NOW)).toBeNull();
	});
});
