import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pocket } from '$lib/server/pocket/service';
import type { TripItinerary } from '$lib/server/pocket/records';
import { PocketError } from 'onebusaway-pocket-wasm';
import { NOW, publishedRegion, testBucket, testPocket } from '../../../helpers/testPocket';

const holder = vi.hoisted(() => ({ pocket: null as unknown }));
vi.mock('$lib/server/pocket', () => ({ requirePocket: async () => holder.pocket as Pocket }));

import {
	DIFFERENT_REGIONS,
	otpPlan,
	planPocketTrip,
	tripPlanRequest
} from '$lib/server/pocket/tripPlan';

const FROM = '47.7245,-122.3448';
const TO = '47.6097,-122.3378';
const plan = (params: Record<string, string> = {}) =>
	planPocketTrip(
		new URLSearchParams({
			fromPlace: FROM,
			toPlace: TO,
			date: '11-30-2026',
			time: '1:50 PM',
			...params
		})
	);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'], now: NOW * 1000 });
	holder.pocket = testPocket();
});
afterEach(() => vi.useRealTimers());

describe('a trip', () => {
	it("is planned in OpenTripPlanner's shape, in the region's time", async () => {
		const { itineraries } = (await plan()).plan;
		const ride = itineraries[0].legs.find((leg) => leg.mode === 'BUS')!;
		expect(ride).toMatchObject({
			routeShortName: '7',
			headsign: 'Rainier Beach',
			routeColor: 'FDB71A',
			from: { name: 'Aurora Ave N & N 130th St', stopId: 'test-region_p6' },
			to: { name: '3rd Ave & Pike St' },
			startTime: NOW * 1000,
			endTime: (NOW + 22 * 60) * 1000,
			duration: 22 * 60,
			steps: []
		});
		expect(ride.legGeometry.points).not.toBe('');
		expect(ride.distance).toBeGreaterThan(10_000);
		expect('intermediateStops' in ride && ride.intermediateStops.map((stop) => stop.name)).toEqual([
			'Fremont Ave N & N 46th St',
			'3rd Ave & Pine St'
		]);
	});

	it('arrives by a time', async () => {
		const { itineraries } = (await plan({ arriveBy: 'true', time: '2:30 PM' })).plan;
		expect(itineraries.length).toBeGreaterThan(0);
		expect(itineraries.every(({ endTime }) => endTime <= (NOW + 30 * 60) * 1000)).toBe(true);
	});

	it('has no itineraries when there is no service that day or the next', async () => {
		expect((await plan({ date: '11-28-2026', time: '6:00 PM' })).plan.itineraries).toEqual([]);
	});

	it('is refused, saying why, when it cannot be asked for', async () => {
		// Only the reasons a rider can act on are marked as written for riders.
		const REFUSED = 'REQUEST_REFUSED';
		for (const [params, message, code] of [
			[{ toPlace: '40.7,-74' }, DIFFERENT_REGIONS, REFUSED],
			[{ fromPlace: '0,0', toPlace: '0,0' }, DIFFERENT_REGIONS, REFUSED],
			[{ fromPlace: '47.6' }, /Invalid fromPlace/],
			[{ fromPlace: '95,200' }, /Invalid fromPlace/],
			[{ toPlace: '' }, /Missing required/],
			[{ time: '25:00' }, /Invalid date\/time/],
			[{ date: '11-30-2030' }, /Choose a time in those days\.$/, REFUSED]
		] as [Record<string, string>, string | RegExp, string?][]) {
			const refusal = await plan(params).catch((cause) => cause);
			expect(refusal).toMatchObject({
				status: 400,
				body: { message: expect.stringMatching(message) }
			});
			expect(refusal.body.code).toBe(code);
		}
	});

	it('is planned in a region both ends are in', async () => {
		const bounds = { min_lat: 47.7, min_lon: -122.4, max_lat: 47.8, max_lon: -122.3 };
		const center = { lat: 47.7245, lon: -122.3448 };
		holder.pocket = testPocket(
			testBucket([publishedRegion('suburb', { bounds, center }), publishedRegion('metro')])
		);
		const [itinerary] = (await plan()).plan.itineraries;
		const ride = itinerary.legs.find((leg) => 'routeId' in leg);
		expect(ride).toMatchObject({ routeId: 'metro_kcm_100' });
	});

	it('is asked for again when the walk file was opened again meanwhile', async () => {
		const pocket = holder.pocket as Pocket;
		const walk = vi.spyOn(pocket, 'walk').mockResolvedValue(9);
		const call = vi
			.spyOn(pocket, 'call')
			.mockRejectedValueOnce(new PocketError('UnknownHandle', 'No such handle'))
			.mockResolvedValueOnce([]);
		expect((await plan()).plan.itineraries).toEqual([]);
		expect(walk).toHaveBeenCalledTimes(2);
		expect(call).toHaveBeenCalledWith(
			'test-region',
			'plan_trip',
			expect.objectContaining({ walk: 9 })
		);
	});
});

it("reads the trip planner's options", () => {
	const here = { lat: 1, lon: 2 };
	const request = (params: Record<string, string>) =>
		tripPlanRequest(new URLSearchParams(params), here, here, 'America/Los_Angeles');
	// Now, in the region, when no time is given.
	expect(request({})).toMatchObject({
		when: { DepartAt: { time: NOW } },
		optimize: 'Fastest',
		wheelchair: false,
		max_walk_metres: 4828
	});
	expect(
		request({ transferPenalty: '600', wheelchair: 'true', maxWalkDistance: '804.67' })
	).toMatchObject({ optimize: 'FewestTransfers', wheelchair: true, max_walk_metres: 805 });
});

it('names the two ends of a trip that is all walking', () => {
	const end = (lat: number) => ({ coordinate: { lat, lon: 2 }, name: '', stop: null });
	const walk = {
		from: end(1),
		to: end(1.001),
		start_time: 10,
		end_time: 20,
		metres: 111,
		seconds: 10,
		line: [
			{ lat: 1, lon: 2 },
			{ lat: 1.001, lon: 2 }
		]
	};
	const itinerary: TripItinerary = {
		start_time: 10,
		end_time: 20,
		duration_secs: 10,
		transfers: 0,
		walk_metres: 111,
		legs: [{ Walk: { walk } }]
	};
	expect(otpPlan('r', [itinerary]).plan.itineraries[0].legs[0]).toMatchObject({
		mode: 'WALK',
		from: { name: 'Origin', lat: 1 },
		to: { name: 'Destination' },
		distance: 111,
		startTime: 10_000
	});
});
