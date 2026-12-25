import { describe, expect, it } from 'vitest';
import { collapseLayovers } from '$lib/arrivalFiltering';
import { SituationList } from '$lib/server/pocket/alerts';
import {
	RouteCalls,
	basicRouteType,
	blockTripSequences,
	obaArrival,
	obaFrequency,
	occupancyStatus,
	orientationOf,
	otpMode,
	shapeKey,
	splitTripKey,
	statusOfTrip,
	tripKey,
	tripOfShape,
	type RegionIndex
} from '$lib/server/pocket/obaShapes';
import { encodePolyline, lineLength } from '$lib/server/pocket/polyline';
import type { ArrivalItem, RouteSchedule, TripPage } from '$lib/server/pocket/records';
import {
	addDays,
	serviceDateAt,
	serviceDateFromIso,
	serviceDateFromMs,
	serviceDateToMs
} from '$lib/server/pocket/time';

const index: RegionIndex = {
	regionId: 'r',
	timeZone: 'America/Los_Angeles',
	routes: new Map(),
	agencies: []
};

function arrival(overrides: Partial<ArrivalItem> = {}): ArrivalItem {
	return {
		trip_id: 'f_1',
		route_id: 'f_10',
		route_name: '10',
		route_color: null,
		route_text_color: null,
		headsign: 'Downtown',
		scheduled_time: 1000,
		predicted_time: null,
		minutes_until: 0,
		status: 'Scheduled',
		agency_name: null,
		stop_id: 'f_s1',
		service_date: 20261130,
		stop_sequence: 4,
		vehicle_id: null,
		stops_away: null,
		is_arrival: false,
		scheduled_arrival: 1000,
		scheduled_departure: 1000,
		predicted_arrival: null,
		predicted_departure: null,
		occupancy: null,
		route_type: 3,
		run_start_time: null,
		...overrides
	};
}

const context = {
	stopId: 'r_p1',
	call: null,
	vehicle: null,
	situationIds: [],
	blockTripSequence: 0
};

describe('service days', () => {
	const zone = 'America/Los_Angeles';

	it('start twelve hours before noon, also when clocks change', () => {
		expect(serviceDateToMs(20261130, zone)).toBe(Date.UTC(2026, 10, 30, 8));
		// Clocks go back at 2 AM on November 1: noon PST less twelve hours is 1 AM PDT.
		expect(serviceDateToMs(20261101, zone)).toBe(Date.UTC(2026, 10, 1, 8));
		for (const date of [20260308, 20261101, 20261231]) {
			expect(serviceDateFromMs(serviceDateToMs(date, zone), zone)).toBe(date);
		}
	});

	it('are read from a date and a time', () => {
		expect(serviceDateFromIso('2026-11-30')).toBe(20261130);
		for (const bad of ['2026-13-01', '11-30-2026', '', '2026-11-30T00:00'])
			expect(serviceDateFromIso(bad)).toBeNull();
		expect(serviceDateAt(Date.UTC(2026, 11, 1, 5) / 1000, zone)).toBe(20261130);
		expect(addDays(20261231, 1)).toBe(20270101);
	});
});

it('encodes lines as Google does', () => {
	expect(
		encodePolyline([
			{ lat: 38.5, lon: -120.2 },
			{ lat: 40.7, lon: -120.95 },
			{ lat: 43.252, lon: -126.453 }
		])
	).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
	expect(encodePolyline([])).toBe('');
	const degree = lineLength([
		{ lat: 0, lon: 0 },
		{ lat: 1, lon: 0 }
	]);
	expect(degree).toBeCloseTo(111_195, -2);
});

it('names route types as the map and the trip planner know them', () => {
	expect(
		[0, 3, 109, 204, 401, 405, 700, 800, 903, 1000, 1200, 1300, 1400].map(basicRouteType)
	).toEqual([0, 3, 2, 3, 1, 12, 3, 11, 0, 4, 4, 6, 7]);
	expect([0, 1, 2, 3, 4, 7, 12, 900, 903, 1700].map(otpMode)).toEqual([
		'TRAM',
		'SUBWAY',
		'RAIL',
		'BUS',
		'FERRY',
		'FUNICULAR',
		'MONORAIL',
		'TRAM',
		'LIGHT_RAIL',
		'BUS'
	]);
});

it('turns a compass bearing into an orientation', () => {
	expect([0, 90, 180, 270, 45, null].map(orientationOf)).toEqual([90, 0, 270, 180, 45, null]);
});

it('names how full a bus is as OneBusAway does', () => {
	expect(occupancyStatus('CrushedStandingRoomOnly')).toBe('CRUSHED_STANDING_ROOM_ONLY');
	expect(occupancyStatus('Full')).toBe('FULL');
	expect(occupancyStatus('NoDataAvailable')).toBe('');
	expect(occupancyStatus(null)).toBe('');
});

it('tells the runs of one trip apart', () => {
	expect(splitTripKey(tripKey('f_1', 1796076000))).toEqual({
		tripId: 'f_1',
		runStartTime: 1796076000
	});
	expect(splitTripKey(tripKey('f_1'))).toEqual({ tripId: 'f_1', runStartTime: null });
	expect(tripOfShape(shapeKey('f_1'))).toBe('f_1');
	expect(tripOfShape('f_1')).toBeNull();
	expect(obaArrival(index, arrival({ run_start_time: 5 }), context).tripId).toBe('r_f_1@run5');
});

it('gives a headway only for trips without exact times', () => {
	const frequency = { start_time: 100, end_time: 200, headway_secs: 600, exact_times: false };
	const trip = { tripId: 'f_1', serviceDate: 20261130 };
	expect(obaFrequency(index, trip, frequency)).toMatchObject({
		headway: 600,
		startTime: 100_000,
		endTime: 200_000,
		tripId: 'r_f_1'
	});
	expect(obaFrequency(index, trip, { ...frequency, exact_times: true })).toBeNull();
});

describe('where in its trip a call is', () => {
	const stop = (id: string) => ({ id, stop_ids: [`f_${id}`] });
	const calls = new RouteCalls({
		directions: [
			{
				// A loop, and a stop this trip doesn't call at.
				stops: [stop('p1'), stop('p2'), stop('p3'), stop('p1')],
				trips: [
					{ trip_id: 'f_1', run_start_time: null, frequency: null, times: [100, null, 200, 300] }
				]
			}
		]
	} as unknown as RouteSchedule);
	const find = (overrides: Partial<ArrivalItem>) => calls.find(arrival(overrides), 'p1');

	it('counts the stops before it, telling a loop’s two calls apart', () => {
		const first = { stop_id: 'f_p1', scheduled_arrival: 100, scheduled_departure: 100 };
		const last = { stop_id: 'f_p1', scheduled_arrival: 300, scheduled_departure: 300 };
		expect(find(first)).toMatchObject({ index: 0, total: 3 });
		expect(find(last)).toMatchObject({ index: 2, total: 3 });
		expect(find({ ...first, stop_id: null })).toMatchObject({ index: 0 });
	});

	it('is unknown for another trip or stop, which is then not called the first', () => {
		expect(find({ trip_id: 'f_2' })).toBeNull();
		expect(find({ stop_id: 'f_p9' })).toBeNull();
		expect(obaArrival(index, arrival({ stop_sequence: 0 }), context).stopSequence).toBe(1);
		expect(new RouteCalls(null).find(arrival(), 'p1')).toBeNull();
	});
});

it('joins the two rows of a bus that ends one trip and starts the next', () => {
	const ending = arrival({
		trip_id: 'f_1',
		vehicle_id: '7',
		is_arrival: true,
		scheduled_time: 100,
		scheduled_arrival: 100
	});
	const starting = arrival({ trip_id: 'f_2', vehicle_id: '7', scheduled_time: 200 });
	const later = arrival({ trip_id: 'f_3', vehicle_id: '7', scheduled_time: 900 });
	const other = arrival({ trip_id: 'f_4', scheduled_time: 150 });
	const sequences = blockTripSequences(
		[later, ending, other, starting],
		(first, second) => first === ending && second === starting
	);
	expect([ending, starting, later, other].map((item) => sequences.get(item))).toEqual([0, 1, 3, 0]);

	const rows = [ending, starting].map((item, i) =>
		obaArrival(index, item, {
			...context,
			call:
				i === 0
					? { index: 9, total: 10, frequency: null }
					: { index: 0, total: 10, frequency: null },
			blockTripSequence: sequences.get(item)!
		})
	);
	expect(collapseLayovers(rows as unknown as Parameters<typeof collapseLayovers>[0])).toHaveLength(
		1
	);
});

it('says nothing of when a bus gets there without a prediction', () => {
	const trip = {
		details: {
			trip_id: 'f_1',
			service_date: 20261130,
			stops: [
				{ place_id: 'p1', scheduled_arrival: 50, scheduled_departure: 50 },
				{ place_id: 'p2', scheduled_arrival: 150, scheduled_departure: 150 }
			].map((stop) => ({ ...stop, predicted_arrival: null, predicted_departure: null })),
			vehicle: { id: 'f_7', lat: 1, lon: 2, bearing: null, timestamp: 90, occupancy: null },
			status: 'Scheduled',
			frequency: null,
			run_start_time: null
		},
		position: { place: { index: 0, at_stop: true }, passed: 0 }
	} as unknown as TripPage;
	expect(statusOfTrip(index, trip, 100)).toMatchObject({
		vehicleId: 'f_7',
		closestStop: 'r_p1',
		nextStop: 'r_p2',
		nextStopTimeOffset: null,
		scheduleDeviation: null,
		predicted: true
	});
	const canceled = { ...trip, details: { ...trip.details, status: 'Canceled' as const } };
	expect(statusOfTrip(index, canceled, 100)).toMatchObject({
		status: 'CANCELED',
		predicted: false
	});
});

it('keeps two alerts with one ID apart, and shows those without periods', () => {
	const alert = { id: '1', title: 'A', body: null, url: null, route_ids: ['f_10'] };
	const { ids, situations } = new SituationList(index, [alert, { ...alert, title: 'B' }], []);
	expect(ids).toEqual(['r_1', 'r_1.2']);
	expect(situations[0]).toMatchObject({
		activeWindows: [{ from: 0, to: 0 }],
		allAffects: [{ routeId: 'r_f_10' }],
		severity: '',
		url: null
	});
});
