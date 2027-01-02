import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WAIT_FOR_ALERTS_MS } from '$lib/server/pocket/feeds';
import { PocketModule } from 'onebusaway-pocket-wasm';
import type { Pocket } from '$lib/server/pocket/service';
import {
	FEEDS,
	NOW,
	feed,
	lateBus,
	publishedRegion,
	testBucket,
	testPocket,
	type TestBucket
} from '../../../helpers/testPocket';

const holder = vi.hoisted(() => ({ pocket: null as unknown }));
vi.mock('$lib/server/pocket', () => ({ requirePocket: async () => holder.pocket as Pocket }));

import { requestedLanguages, runWithRegion } from '$lib/server/pocket/context';
import { contextAgencyAlerts, contextRoutes, pocketOba as oba } from '$lib/server/pocket/oba';

/** Midnight of the service day, Pacific time. */
const SERVICE_DATE = Date.UTC(2026, 10, 30, 8);
const at = (hour: number, minute: number) => SERVICE_DATE + (hour * 60 + minute) * 60_000;

let bucket: TestBucket;

function use(next: TestBucket) {
	bucket = next;
	holder.pocket = testPocket(bucket);
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'], now: NOW * 1000 });
	use(testBucket());
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const arrivalsOf = async (...args: Parameters<typeof oba.arrivalAndDeparture.list>) => {
	const response = await oba.arrivalAndDeparture.list(...args);
	const byTrip = Object.fromEntries(
		response.data.entry.arrivalsAndDepartures.map((arrival) => [arrival.tripId, arrival])
	);
	return { ...response.data, byTrip };
};

describe('stops', () => {
	it('retrieves a stop by its place, with its routes and their agency', async () => {
		const { code, data } = await oba.stop.retrieve('test-region_p1');

		expect(code).toBe(200);
		expect(data.entry).toMatchObject({
			id: 'test-region_p1',
			code: '1000',
			name: '3rd Ave & Pike St',
			direction: 'N',
			lat: 47.6097,
			lon: -122.3378
		});
		expect(data.entry.routeIds).toContain('test-region_kcm_100');
		expect(data.references.routes).toContainEqual(
			expect.objectContaining({
				id: 'test-region_kcm_100',
				shortName: '7',
				type: 3,
				color: 'FDB71A',
				agencyId: 'test-region_kcm_1'
			})
		);
		expect(data.references.agencies).toEqual([
			expect.objectContaining({ id: 'test-region_kcm_1', name: 'Metro Transit' })
		]);
	});

	it("retrieves an agency's own stop", async () => {
		const { data } = await oba.stop.retrieve('test-region_kcm_1000');
		expect(data.entry.id).toBe('test-region_kcm_1000');
	});

	it('finds the stops of an area of the map', async () => {
		const { data } = await oba.stopsForLocation.list({
			lat: 47.61,
			lon: -122.338,
			latSpan: 0.01,
			lonSpan: 0.01
		});
		expect(data.list.map((stop) => stop.name).sort()).toEqual([
			'3rd Ave & Pike St',
			'3rd Ave & Pine St',
			'3rd Ave & Union St'
		]);
		expect(data.limitExceeded).toBe(false);

		const near = await oba.stopsForLocation.list({ lat: 47.662, lon: -122.3497, radius: 100 });
		expect(near.data.list.map((stop) => stop.name)).toEqual(['Fremont Ave N & N 46th St']);
	});

	it('shows a stop two regions have once, and leaves out a region that fails', async () => {
		use(testBucket([publishedRegion('a'), publishedRegion('b')]));
		const area = { lat: 47.61, lon: -122.338, latSpan: 0.01, lonSpan: 0.01 };
		expect((await oba.stopsForLocation.list(area)).data.list).toHaveLength(3);

		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		use(testBucket([publishedRegion('a', { sha256: '0'.repeat(64) }), publishedRegion('b')]));
		const { data } = await oba.stopsForLocation.list(area);
		expect(data.list.map((stop) => stop.id.split('_')[0])).toEqual(['b', 'b', 'b']);
	});

	it('answers 503 when no region can be read', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		use(testBucket([publishedRegion('a', { sha256: '0'.repeat(64) })]));
		await expect(
			oba.stopsForLocation.list({ lat: 47.61, lon: -122.338, radius: 500 })
		).rejects.toMatchObject({ status: 503 });
	});

	it('has no stops outside every region, nor for an area too wide to show them', async () => {
		const nowhere = await oba.stopsForLocation.list({ lat: 10, lon: 10, radius: 500 });
		expect(nowhere.data).toMatchObject({ list: [], outOfRange: true });
		const wide = await oba.stopsForLocation.list({ lat: 47.6, lon: -122, latSpan: 5, lonSpan: 5 });
		expect(wide.data).toMatchObject({ list: [], limitExceeded: true });
		expect(bucket.count('https://bucket.example/prod/bundles/')).toBe(0);
	});
});

describe('searches in the region being looked at', () => {
	it('finds stops and routes by name', async () => {
		await runWithRegion('test-region', async () => {
			const stops = await oba.stopsForLocation.list({ query: 'pike' });
			expect(stops.data.list.map((stop) => stop.id)).toEqual(['test-region_p1']);
			const routes = await oba.routesForLocation.list({ query: 'E Line' });
			expect(routes.data.list.map((route) => route.shortName)).toEqual(['E Line']);
			expect(routes.data.references.agencies).toHaveLength(1);
		});
	});

	it('finds nothing when no region is known', async () => {
		await runWithRegion(null, async () => {
			expect((await oba.stopsForLocation.list({ query: 'pike' })).data.list).toEqual([]);
			expect((await oba.routesForLocation.list({ query: '7' })).data.list).toEqual([]);
			expect((await oba.agenciesWithCoverage.list()).data.list).toEqual([]);
			expect(await contextRoutes()).toEqual([]);
			expect(await contextAgencyAlerts()).toEqual([]);
		});
	});

	it('lists routes near a point', async () => {
		const { data } = await oba.routesForLocation.list({ lat: 47.6097, lon: -122.3378 });
		expect(data.list.map((route) => route.id)).toContain('test-region_kcm_200');
	});

	it('lists agencies and their routes', async () => {
		await runWithRegion('test-region', async () => {
			const { data } = await oba.agenciesWithCoverage.list();
			expect(data.list).toEqual([
				expect.objectContaining({ agencyId: 'test-region_kcm_1', lat: 47.6, lon: -122.3 })
			]);
			const routes = await oba.routesForAgency.list(data.list[0].agencyId);
			expect(routes.data.list).toHaveLength(4);
			expect(await contextRoutes()).toContainEqual(
				expect.objectContaining({
					id: 'test-region_kcm_200',
					agencyInfo: expect.objectContaining({ name: 'Metro Transit' })
				})
			);
		});
	});
});

describe('arrivals', () => {
	it('say the last day of a schedule that has run out, and nothing before then', async () => {
		expect((await arrivalsOf('test-region_p1')).entry.scheduleRanOutOn).toBeNull();

		vi.setSystemTime(Date.UTC(2030, 0, 15, 20));
		const { entry } = await arrivalsOf('test-region_p1');
		expect(entry.arrivalsAndDepartures).toEqual([]);
		expect(entry.scheduleRanOutOn).toBe('2026-12-31');
	});

	it('come from the schedule when the feeds fail', async () => {
		const { entry, references, byTrip } = await arrivalsOf('test-region_p1', { minutesAfter: 60 });

		expect(entry.stopId).toBe('test-region_p1');
		expect(Object.keys(byTrip).sort()).toEqual([
			'test-region_kcm_7-1',
			'test-region_kcm_E-1',
			'test-region_kcm_F-1'
		]);
		expect(byTrip['test-region_kcm_7-1']).toMatchObject({
			routeId: 'test-region_kcm_100',
			routeShortName: '7',
			tripHeadsign: 'Rainier Beach',
			serviceDate: SERVICE_DATE,
			scheduledArrivalTime: at(14, 22),
			scheduledDepartureTime: at(14, 23),
			predicted: false,
			predictedArrivalTime: 0,
			predictedDepartureTime: 0,
			stopSequence: 3,
			totalStopsInTrip: 5,
			departureEnabled: true,
			tripStatus: null,
			vehicleId: ''
		});
		// Its last stop: it only arrives.
		expect(byTrip['test-region_kcm_E-1']).toMatchObject({
			stopSequence: 3,
			totalStopsInTrip: 4,
			departureEnabled: false
		});
		expect(references.trips.map((trip) => trip.id)).toContain('test-region_kcm_7-1');
		expect(references.stops.map((stop) => stop.id)).toEqual(['test-region_p1']);
	});

	it('are predicted, with their bus, from the feeds', async () => {
		use(testBucket(undefined, lateBus()));
		const { byTrip, references } = await arrivalsOf('test-region_p1');

		// The map's popup names the bus's next stop from these.
		expect(references.stops.map((stop) => stop.id)).toEqual(['test-region_p1', 'test-region_p5']);
		expect(byTrip['test-region_kcm_7-1']).toMatchObject({
			predicted: true,
			predictedArrivalTime: at(14, 24),
			predictedDepartureTime: at(14, 25),
			vehicleId: 'kcm_4326',
			occupancyStatus: 'FEW_SEATS_AVAILABLE',
			tripStatus: {
				activeTripId: 'test-region_kcm_7-1',
				vehicleId: 'kcm_4326',
				status: 'SCHEDULED',
				predicted: true,
				scheduleDeviation: 120,
				orientation: 270,
				nextStop: 'test-region_p5'
			}
		});
		expect(byTrip['test-region_kcm_F-1'].predicted).toBe(false);
	});

	// The map draws a stop's buses from its arrivals.
	describe('place their bus', () => {
		const position = { latitude: 47.6, longitude: -122.34 };
		const placed = { lat: expect.closeTo(47.6), lon: expect.closeTo(-122.34) };

		it('as live when the feed has no prediction', async () => {
			const vehicle = { trip: { tripId: '7-1' }, vehicle: { id: '4326' }, position };
			use(testBucket(undefined, { 'vehicle-positions': feed({ vehicle }) }));
			const { byTrip } = await arrivalsOf('test-region_p1');
			expect(byTrip['test-region_kcm_7-1']).toMatchObject({
				predicted: false,
				tripStatus: { position: placed, predicted: true }
			});
		});

		it('when the feed gives it no ID', async () => {
			const vehicle = { trip: { tripId: '7-1' }, position };
			use(testBucket(undefined, { 'vehicle-positions': feed({ vehicle }) }));
			const { byTrip } = await arrivalsOf('test-region_p1');
			expect(byTrip['test-region_kcm_7-1'].tripStatus).toMatchObject({ position: placed });
		});

		// The same trip runs all day, and nothing says which run this bus is making.
		it('but not a headway run, when the feed gives it no ID', async () => {
			const vehicle = { trip: { tripId: '7-1' }, position };
			use(testBucket(undefined, { 'vehicle-positions': feed({ vehicle }) }));
			const pocket = holder.pocket as Pocket;
			const callLive = pocket.callLive.bind(pocket);
			vi.spyOn(pocket, 'callLive').mockImplementation(async (region, method, args) => {
				const result = (await callLive(region, method, args)) as {
					arrivals: { trip_id: string; run_start_time: number | null }[];
				};
				if (method !== 'arrivals') return result as never;
				const arrivals = result.arrivals.map((item) => ({ ...item, run_start_time: 50400 }));
				return { ...result, arrivals } as never;
			});
			const { arrivalsAndDepartures } = (await arrivalsOf('test-region_p1')).entry;
			expect(arrivalsAndDepartures.length).toBeGreaterThan(0);
			for (const { tripStatus } of arrivalsAndDepartures) {
				expect(tripStatus?.position ?? null).toBeNull();
			}
		});

		it('while it is still on an earlier trip', async () => {
			const vehicle = { trip: { tripId: '7-1' }, vehicle: { id: '4326' }, position };
			use(
				testBucket(undefined, {
					'vehicle-positions': feed({ vehicle }),
					'trip-updates': feed({
						tripUpdate: {
							trip: { tripId: 'F-1' },
							vehicle: { id: '4326' },
							stopTimeUpdate: [{ stopSequence: 1, arrival: { delay: 120 } }]
						}
					})
				})
			);
			const { byTrip } = await arrivalsOf('test-region_p1');
			expect(byTrip['test-region_kcm_F-1'].tripStatus).toMatchObject({
				activeTripId: 'test-region_kcm_7-1',
				vehicleId: 'kcm_4326',
				position: placed
			});
		});
	});

	it('are predicted for a rider who asks while the feeds are on their way to another', async () => {
		use(testBucket(undefined, lateBus()));
		const plain = bucket.fetch.getMockImplementation()!;
		let arrive!: () => void;
		const arrived = new Promise<void>((resolve) => (arrive = resolve));
		bucket.fetch.mockImplementation(async (input, init) => {
			if (String(input).startsWith(FEEDS)) await arrived;
			return plain(input, init);
		});

		const first = arrivalsOf('test-region_p1');
		await vi.waitFor(() => expect(bucket.count(FEEDS)).toBeGreaterThan(0));
		// The module has noted the feeds as failed for now: the second rider's
		// arrivals must wait for them, not come from the schedule alone.
		const second = arrivalsOf('test-region_p1');
		await new Promise((resolve) => setTimeout(resolve, 10));
		arrive();

		for (const { byTrip } of await Promise.all([first, second])) {
			expect(byTrip['test-region_kcm_7-1'].predicted).toBe(true);
		}
	});

	it('are predicted for every rider who asks while another feed is on its way', async () => {
		use(testBucket(undefined, lateBus()));
		const plain = bucket.fetch.getMockImplementation()!;
		let arrive!: () => void;
		const arrived = new Promise<void>((resolve) => (arrive = resolve));
		bucket.fetch.mockImplementation(async (input, init) => {
			if (String(input) === `${FEEDS}alerts`) await arrived;
			return plain(input, init);
		});

		const alerts = (holder.pocket as Pocket).callLive('test-region', 'alerts', { now: NOW });
		await vi.waitFor(() => expect(bucket.count(`${FEEDS}alerts`)).toBe(1));
		// The first rider's arrivals miss the bus's feeds, and the module notes
		// them as failed: the second's must not come from the schedule alone.
		const riders = [arrivalsOf('test-region_p1'), arrivalsOf('test-region_p1')];
		await new Promise((resolve) => setTimeout(resolve, 10));
		arrive();
		await alerts;

		for (const { byTrip } of await Promise.all(riders)) {
			expect(byTrip['test-region_kcm_7-1'].predicted).toBe(true);
		}
	});

	/** A late bus and an alert, the alert's feed answering when the test lets it. */
	function withSlowAlerts() {
		// The clock that the wait for alerts runs on, too.
		vi.useRealTimers();
		vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW * 1000 });
		const detour = {
			id: 'detour',
			alert: {
				informedEntity: [{ routeId: '100' }],
				headerText: { translation: [{ text: 'Route 7 detour' }] }
			}
		};
		use(testBucket(undefined, { ...lateBus(), alerts: feed(detour) }));
		const plain = bucket.fetch.getMockImplementation()!;
		let arrive!: () => void;
		const arrived = new Promise<void>((resolve) => (arrive = resolve));
		bucket.fetch.mockImplementation(async (input, init) => {
			if (String(input) === `${FEEDS}alerts`) await arrived;
			return plain(input, init);
		});
		return arrive;
	}

	it("don't wait long for alerts, which the rider's next arrivals have", async () => {
		const arrive = withSlowAlerts();
		const hold = vi.spyOn(PocketModule.prototype, 'hold');

		const first = arrivalsOf('test-region_p1');
		await vi.waitFor(() => expect(bucket.count(`${FEEDS}alerts`)).toBe(1));
		await vi.advanceTimersByTimeAsync(WAIT_FOR_ALERTS_MS);
		const { entry, byTrip } = await first;
		expect(byTrip['test-region_kcm_7-1'].predicted).toBe(true);
		expect(entry.situationIds).toEqual([]);

		// They come with no one waiting, and are there when the page asks again.
		arrive();
		await vi.waitFor(() => expect(hold).toHaveBeenCalledWith(`${FEEDS}alerts`, expect.anything()));
		vi.setSystemTime(Date.now() + 30_000);
		const next = await arrivalsOf('test-region_p1');
		expect(next.entry.situationIds).toEqual(['test-region_detour']);
		expect(bucket.count(`${FEEDS}alerts`)).toBe(1);
	});

	it('leave a page of alerts, which has nothing else to show, waiting for them', async () => {
		const arrive = withSlowAlerts();
		const page = (holder.pocket as Pocket).callLive<unknown[]>('test-region', 'alerts', {
			now: NOW
		});
		const answered = vi.fn();
		void page.then(answered);
		await vi.waitFor(() => expect(bucket.count(`${FEEDS}alerts`)).toBe(1));

		await vi.advanceTimersByTimeAsync(WAIT_FOR_ALERTS_MS * 2);
		expect(answered).not.toHaveBeenCalled();
		arrive();
		expect(await page).toHaveLength(1);
	});

	it("read each route's day once, however many of its buses are listed", async () => {
		const calls = vi.spyOn(holder.pocket as Pocket, 'call');
		const { entry } = await arrivalsOf('test-region_p1', { minutesAfter: 600 });

		const days = new Set(
			entry.arrivalsAndDepartures.map((arrival) => `${arrival.routeId} ${arrival.serviceDate}`)
		);
		expect(entry.arrivalsAndDepartures.length).toBeGreaterThan(days.size);
		expect(calls.mock.calls.filter(([, method]) => method === 'route_schedule')).toHaveLength(
			days.size
		);
	});

	it('say a canceled trip is canceled, and one that skips the stop too', async () => {
		use(
			testBucket(undefined, {
				'trip-updates': feed(
					{
						tripUpdate: { trip: { tripId: '7-1', scheduleRelationship: 'CANCELED' } }
					},
					{
						tripUpdate: {
							trip: { tripId: 'F-1' },
							stopTimeUpdate: [{ stopSequence: 2, scheduleRelationship: 'SKIPPED' }]
						}
					}
				)
			})
		);
		const { byTrip } = await arrivalsOf('test-region_p1');
		for (const trip of ['7-1', 'F-1']) {
			expect(byTrip[`test-region_kcm_${trip}`]).toMatchObject({
				predicted: false,
				tripStatus: { status: 'CANCELED' }
			});
		}
	});

	it('come with the alerts about them as situations', async () => {
		use(
			testBucket(undefined, {
				alerts: feed({
					id: 'detour',
					alert: {
						activePeriod: [{ start: NOW - 60, end: NOW + 3600 }],
						informedEntity: [{ routeId: '100' }],
						cause: 'CONSTRUCTION',
						effect: 'DETOUR',
						severityLevel: 'WARNING',
						headerText: { translation: [{ text: 'Route 7 detour' }] },
						descriptionText: { translation: [{ text: 'Use 4th Ave.' }] },
						url: { translation: [{ text: 'https://example.com/7' }] }
					}
				})
			})
		);
		const { entry, references, byTrip } = await arrivalsOf('test-region_p1');
		expect(references.situations).toEqual([
			expect.objectContaining({
				id: 'test-region_detour',
				summary: { lang: '', value: 'Route 7 detour' },
				description: { lang: '', value: 'Use 4th Ave.' },
				url: { lang: '', value: 'https://example.com/7' },
				reason: 'CONSTRUCTION',
				consequences: [{ condition: 'DETOUR' }],
				severity: 'warning',
				activeWindows: [{ from: (NOW - 60) * 1000, to: (NOW + 3600) * 1000 }],
				allAffects: [expect.objectContaining({ routeId: 'test-region_kcm_100' })]
			})
		]);
		expect(entry.situationIds).toEqual(['test-region_detour']);
		expect(byTrip['test-region_kcm_7-1'].situationIds).toEqual(['test-region_detour']);
		expect(byTrip['test-region_kcm_F-1'].situationIds).toEqual([]);
	});
});

describe('trips', () => {
	it('give their schedule in seconds of the service day', async () => {
		const { data } = await oba.tripDetails.retrieve('test-region_kcm_7-1', {
			serviceDate: String(SERVICE_DATE)
		});
		expect(data.entry).toMatchObject({
			tripId: 'test-region_kcm_7-1',
			serviceDate: SERVICE_DATE,
			frequency: null
		});
		const { stopTimes } = data.entry.schedule!;
		expect(stopTimes).toHaveLength(5);
		expect(stopTimes[3]).toMatchObject({
			stopId: 'test-region_p1',
			arrivalTime: (14 * 60 + 22) * 60,
			departureTime: (14 * 60 + 23) * 60
		});
		expect(data.references.stops.map((stop) => stop.id)).toContain('test-region_p1');
		expect(data.references.trips[0]).toMatchObject({
			id: 'test-region_kcm_7-1',
			routeId: 'test-region_kcm_100',
			tripHeadsign: 'Rainier Beach'
		});
		expect(data.entry.status).toMatchObject({ predicted: false, vehicleId: '', nextStop: '' });
	});

	it('say where their bus is and how late', async () => {
		use(testBucket(undefined, lateBus()));
		const { data } = await oba.tripDetails.retrieve('test-region_kcm_7-1', {
			serviceDate: SERVICE_DATE,
			vehicleId: 'kcm_4326'
		});
		expect(data.entry.status).toMatchObject({
			activeTripId: 'test-region_kcm_7-1',
			vehicleId: 'kcm_4326',
			predicted: true,
			scheduleDeviation: 120,
			closestStop: 'test-region_p5',
			nextStop: 'test-region_p5',
			position: { lat: expect.closeTo(47.67), lon: expect.closeTo(-122.349) }
		});
	});

	it('leave out what a request does without', async () => {
		const { data } = await oba.tripDetails.retrieve('test-region_kcm_7-1', {
			includeTrip: 'false',
			includeSchedule: 'false',
			includeStatus: 'false'
		});
		expect(data.entry).toMatchObject({ schedule: null, status: null });
		expect(data.references).toMatchObject({ trips: [], stops: [] });
	});

	it("find a night bus's service day when none is given", async () => {
		// 1 AM on Tuesday: Monday's 24:50 bus is under way.
		vi.setSystemTime(at(25, 0));
		const { data } = await oba.tripDetails.retrieve('test-region_kcm_E-2');
		expect(data.entry.serviceDate).toBe(SERVICE_DATE);
	});

	it('have a shape, straight between stops when the feed gives none', async () => {
		const { data } = await oba.trip.retrieve('test-region_kcm_7-1');
		expect(data.entry.routeShortName).toBe('7');
		const shape = await oba.shape.retrieve(data.entry.shapeId);
		expect(shape.data.entry.length).toBeGreaterThan(1);
		expect(shape.data.entry.points).not.toBe('');
		await expect(oba.shape.retrieve('test-region_7-1')).rejects.toMatchObject({ status: 404 });
	});

	it("are listed for a route's vehicles, read once for riders asking together", async () => {
		use(testBucket(undefined, lateBus()));
		const { data } = await oba.tripsForRoute.list('test-region_kcm_100', {
			includeSchedule: 'false'
		});
		expect(data.list).toEqual([
			expect.objectContaining({
				tripId: 'test-region_kcm_7-1',
				schedule: null,
				status: expect.objectContaining({ vehicleId: 'kcm_4326', scheduleDeviation: 120 })
			})
		]);
		expect(data.references.trips.map((trip) => trip.routeId)).toEqual(['test-region_kcm_100']);
		expect(data.references.stops.map((stop) => stop.id)).toContain('test-region_p5');

		const calls = vi.spyOn(holder.pocket as Pocket, 'callLive');
		const again = await oba.tripsForRoute.list('test-region_kcm_100');
		expect(again.data.list[0].schedule?.stopTimes).toHaveLength(5);
		expect(calls).not.toHaveBeenCalled();
	});

	it('are none for a route without vehicles', async () => {
		const { data } = await oba.tripsForRoute.list('test-region_kcm_300');
		expect(data.list).toEqual([]);
	});
});

describe('routes and schedules', () => {
	it("list a route's stops and lines by direction", async () => {
		const { data } = await oba.stopsForRoute.list('test-region_kcm_400');
		expect(data.entry.routeId).toBe('test-region_kcm_400');
		expect(data.entry.stopIds).toContain('test-region_p1');
		expect(data.entry.polylines.length).toBeGreaterThan(0);
		expect(data.entry.stopGroupings[0].stopGroups[0]).toMatchObject({
			name: { name: 'Rainier Beach', type: 'destination' }
		});
		expect(data.references.stops.map((stop) => stop.id).sort()).toEqual(
			[...data.entry.stopIds].sort()
		);
	});

	it("give a stop's day, each time with its headsign", async () => {
		const { data } = await oba.scheduleForStop.retrieve('test-region_p1', { date: '2026-11-30' });
		expect(data.entry).toMatchObject({ date: SERVICE_DATE, stopId: 'test-region_p1' });
		const seven = data.entry.stopRouteSchedules.find(
			(route) => route.routeId === 'test-region_kcm_100'
		)!;
		expect(seven.stopRouteDirectionSchedules).toHaveLength(1);
		expect(seven.stopRouteDirectionSchedules[0].scheduleStopTimes).toMatchObject([
			{ tripId: 'test-region_kcm_7-1', departureTime: at(14, 23), tripHeadsign: 'Rainier Beach' },
			{ tripId: 'test-region_kcm_7-2', departureTime: at(15, 22), tripHeadsign: 'Rainier Beach' }
		]);
		expect(data.references.stops.map((stop) => stop.id)).toEqual(['test-region_p1']);

		const today = await oba.scheduleForStop.retrieve('test-region_p1');
		expect(today.data.entry.date).toBe(SERVICE_DATE);
		await expect(
			oba.scheduleForStop.retrieve('test-region_p1', { date: 'someday' })
		).rejects.toMatchObject({ status: 404 });
	});

	it('refuse a date that is none for a stop that is none, leaving no read unwaited for', async () => {
		const unhandled: unknown[] = [];
		const onUnhandled = (reason: unknown) => unhandled.push(reason);
		process.on('unhandledRejection', onUnhandled);
		try {
			await expect(
				oba.scheduleForStop.retrieve('test-region_nowhere', { date: 'someday' })
			).rejects.toMatchObject({ status: 404 });
			// Long enough for a read left behind to fail.
			await new Promise((resolve) => setTimeout(resolve, 50));
		} finally {
			process.off('unhandledRejection', onUnhandled);
		}
		expect(unhandled).toEqual([]);
	});

	it("give a route's day with its trips' headsigns", async () => {
		const { data } = await oba.scheduleForRoute.retrieve('test-region_kcm_100', {
			date: '2026-11-30'
		});
		expect(data.references.trips).toContainEqual(
			expect.objectContaining({ id: 'test-region_kcm_7-1', tripHeadsign: 'Rainier Beach' })
		);
		expect(data.entry.stopTripGroupings[0].tripsWithStopTimes[0].stopTimes).toHaveLength(5);
	});
});

describe("the region's alerts about whole agencies", () => {
	const alert = (overrides: Record<string, unknown>) => ({
		alert: {
			informedEntity: [{ agencyId: '1' }],
			severityLevel: 'SEVERE',
			headerText: { translation: [{ text: 'No service today' }] },
			activePeriod: [{ start: NOW - 3600 }],
			...overrides
		}
	});
	const shown = () => runWithRegion('test-region', () => contextAgencyAlerts());

	it('are all of those that matter, as situations that say which agency', async () => {
		const headerText = { translation: [{ text: 'Reduced service' }] };
		use(
			testBucket(undefined, {
				alerts: feed(alert({}), alert({ headerText, severityLevel: 'WARNING' }))
			})
		);
		const alerts = await shown();
		expect(alerts).toHaveLength(2);
		expect(alerts).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					severity: 'severe',
					summary: { lang: '', value: 'No service today' },
					activeWindows: [{ from: (NOW - 3600) * 1000, to: 0 }],
					allAffects: [expect.objectContaining({ agencyId: 'test-region_kcm_1' })]
				}),
				expect.objectContaining({
					severity: 'warning',
					summary: { lang: '', value: 'Reduced service' }
				})
			])
		);
		expect(new Set(alerts.map(({ id }) => id)).size).toBe(2);
	});

	it('leave out minor ones, and ones about a route or stop', async () => {
		use(
			testBucket(undefined, {
				alerts: feed(
					alert({ severityLevel: 'INFO' }),
					alert({ informedEntity: [{ routeId: '100' }] }),
					alert({ informedEntity: [{ stopId: '1000' }] }),
					alert({ activePeriod: [{ start: NOW + 3600 }] })
				)
			})
		);
		expect(await shown()).toEqual([]);
	});

	it("are in the rider's language, else in English", async () => {
		const headerText = {
			translation: [
				{ text: 'Sin servicio hoy', language: 'es' },
				{ text: 'No service today', language: 'en' }
			]
		};
		use(testBucket(undefined, { alerts: feed(alert({ headerText })) }));
		const title = async (acceptLanguage: string | null) =>
			(
				await runWithRegion(
					'test-region',
					() => contextAgencyAlerts(),
					requestedLanguages(acceptLanguage)
				)
			)[0]?.summary.value;
		// Together, since every rider's calls share the one open bundle.
		expect(
			await Promise.all(['en-US,en;q=0.9', 'es-MX,es;q=0.9,en;q=0.5', 'fr', null].map(title))
		).toEqual(['No service today', 'Sin servicio hoy', 'No service today', 'No service today']);
	});

	it('leave out one that began more than a day ago, or says no start', async () => {
		use(
			testBucket(undefined, {
				alerts: feed(
					alert({ activePeriod: [{ start: NOW - 2 * 86400 }] }),
					alert({ activePeriod: [] })
				)
			})
		);
		expect(await shown()).toEqual([]);
	});
});

it('answers 404 for IDs it does not know', async () => {
	for (const id of ['1_75403', 'nowhere_p1', 'test-region_nope', 'nonsense', '']) {
		for (const retrieve of [
			oba.stop.retrieve,
			oba.arrivalAndDeparture.list,
			oba.scheduleForStop.retrieve,
			oba.scheduleForRoute.retrieve,
			oba.stopsForRoute.list,
			oba.tripsForRoute.list,
			oba.routesForAgency.list,
			oba.tripDetails.retrieve,
			oba.trip.retrieve,
			oba.shape.retrieve
		]) {
			await expect(retrieve(id), `${retrieve.name} ${id}`).rejects.toMatchObject({ status: 404 });
		}
	}
});
