/* eslint-disable no-restricted-syntax */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	dateToServiceDay,
	fetchScheduleForStop,
	getRouteSchedules,
	groupStopTimesByHour,
	serviceDayToDate
} from '$lib/scheduleForStop';

describe('fetchScheduleForStop', () => {
	it('requests the service day from the API route and returns its data', async () => {
		const data = { entry: { stopId: 'MTA NYCT_1/2' } };
		const fetch = vi.fn().mockResolvedValue({ json: async () => ({ data }), ok: true });
		const { signal } = new AbortController();

		const result = await fetchScheduleForStop(fetch, 'MTA NYCT_1/2', '2026-10-05', { signal });

		expect(fetch).toHaveBeenCalledWith(
			'/api/oba/schedule-for-stop/MTA%20NYCT_1%2F2?date=2026-10-05',
			{ signal }
		);
		expect(result).toBe(data);
	});

	it("throws an error carrying the API's status when the request fails", async () => {
		const fetch = vi.fn().mockResolvedValue({ ok: false, status: 503 });

		await expect(fetchScheduleForStop(fetch, '1_75403', '2026-10-05')).rejects.toMatchObject({
			status: 503
		});
	});
});

describe('service day conversions', () => {
	const originalTimeZone = process.env.TZ;

	afterEach(() => {
		process.env.TZ = originalTimeZone;
	});

	it('keeps the calendar day in timezones east of UTC', () => {
		// Local midnight in Berlin is still the previous day in UTC, so
		// `toISOString()` would give 2026-10-04.
		process.env.TZ = 'Europe/Berlin';

		const date = serviceDayToDate('2026-10-05');

		expect(date.toISOString()).toBe('2026-10-04T22:00:00.000Z');
		expect(dateToServiceDay(date)).toBe('2026-10-05');
	});

	it('uses the local day of a time late in the evening west of UTC', () => {
		// 8pm on Oct 2 in Los Angeles is already Oct 3 in UTC.
		process.env.TZ = 'America/Los_Angeles';

		expect(dateToServiceDay(new Date('2026-10-03T03:00:00Z'))).toBe('2026-10-02');
	});
});

describe('groupStopTimesByHour', () => {
	it('uses the per-trip headsign when schedule-for-stop omits stopHeadsign', () => {
		const grouped = groupStopTimesByHour(
			[
				{
					arrivalTime: new Date('2026-08-24T08:05:00').getTime(),
					stopHeadsign: '',
					tripHeadsign: 'Kearny Mesa'
				},
				{
					arrivalTime: new Date('2026-08-24T08:25:00').getTime(),
					stopHeadsign: '',
					tripHeadsign: 'Fashion Valley'
				}
			],
			'Kearny Mesa',
			'2026-08-24'
		);

		expect(grouped[8]).toEqual([
			{ minute: 5, destination: 'Kearny Mesa', isShortLine: false },
			{ minute: 25, destination: 'Fashion Valley', isShortLine: true }
		]);
	});

	it('does not mark a trip as short when its per-trip headsign matches the direction', () => {
		const grouped = groupStopTimesByHour(
			[
				{
					arrivalTime: new Date('2026-08-24T08:05:00').getTime(),
					tripHeadsign: 'Kearny Mesa'
				}
			],
			'Kearny Mesa',
			'2026-08-24'
		);

		expect(grouped[8][0]).toMatchObject({ isShortLine: false, destination: 'Kearny Mesa' });
	});

	it('goes by when a trip that waits at the stop leaves, unless it only drops riders off', () => {
		const waiting = {
			arrivalTime: new Date('2026-08-24T08:55:00').getTime(),
			departureTime: new Date('2026-08-24T09:05:00').getTime()
		};
		const grouped = groupStopTimesByHour(
			[
				{ ...waiting, departureEnabled: true },
				{ ...waiting, departureEnabled: false }
			],
			'Kearny Mesa',
			'2026-08-24'
		);

		expect(grouped).toEqual({
			8: [{ minute: 55, destination: 'Kearny Mesa', isShortLine: false }],
			9: [{ minute: 5, destination: 'Kearny Mesa', isShortLine: false }]
		});
	});

	it('skips stop times without a valid arrival time', () => {
		const grouped = groupStopTimesByHour(
			[
				null,
				{},
				{ arrivalTime: NaN },
				{ arrivalTime: new Date('2026-08-24T08:05:00').getTime(), tripHeadsign: 'Kearny Mesa' }
			],
			'Kearny Mesa',
			'2026-08-24'
		);

		expect(grouped).toEqual({
			8: [{ minute: 5, destination: 'Kearny Mesa', isShortLine: false }]
		});
	});

	it("groups and shows times in the given timezone, not the runtime's", () => {
		// 8:05am in Los Angeles is 3:05pm UTC, the test runner's timezone.
		const grouped = groupStopTimesByHour(
			[{ arrivalTime: new Date('2026-08-24T15:05:00Z').getTime(), tripHeadsign: 'Kearny Mesa' }],
			'Kearny Mesa',
			'2026-08-24',
			'America/Los_Angeles'
		);

		expect(grouped).toEqual({
			8: [{ minute: 5, destination: 'Kearny Mesa', isShortLine: false }]
		});
	});

	it('keeps trips after midnight at the end of their service day', () => {
		// Route 21 at 3rd Ave & Pike St: Saturday's service runs into Sunday morning.
		const grouped = groupStopTimesByHour(
			[
				{ arrivalTime: new Date('2026-12-05T05:58:00-08:00').getTime() },
				{ arrivalTime: new Date('2026-12-05T23:38:00-08:00').getTime() },
				{ arrivalTime: new Date('2026-12-06T00:23:00-08:00').getTime() },
				{ arrivalTime: new Date('2026-12-06T01:15:00-08:00').getTime() }
			],
			'Westwood Village',
			'2026-12-05',
			'America/Los_Angeles'
		);

		expect(Object.keys(grouped)).toEqual(['5', '23', '24', '25']);
		expect(grouped[24]).toEqual([
			{ minute: 23, destination: 'Westwood Village', isShortLine: false }
		]);
		expect(grouped[25]).toEqual([
			{ minute: 15, destination: 'Westwood Village', isShortLine: false }
		]);
	});

	it("leaves a trip in the service day's own first hour where it is", () => {
		// 12:15 AM on the service day itself, not the morning after it
		const grouped = groupStopTimesByHour(
			[{ arrivalTime: new Date('2026-12-05T00:15:00-08:00').getTime() }],
			'Westwood Village',
			'2026-12-05',
			'America/Los_Angeles'
		);

		expect(Object.keys(grouped)).toEqual(['0']);
	});
});

describe('getRouteSchedules', () => {
	const schedule = (routeId, tripHeadsign) => ({
		routeId,
		stopRouteDirectionSchedules: [{ scheduleStopTimes: [], tripHeadsign }]
	});

	it('describes each route, in the order routes are listed in elsewhere', () => {
		const schedules = getRouteSchedules(
			{
				entry: {
					stopRouteSchedules: [
						schedule('1_c', 'Alaska Junction'),
						schedule('1_10', 'Capitol Hill'),
						schedule('1_2', 'Madrona')
					]
				},
				references: {
					routes: [
						{ id: '1_c', shortName: 'C Line', color: '9C182F', textColor: 'FFFFFF', type: 3 },
						{ id: '1_10', shortName: '10' },
						{ id: '1_2', shortName: '2' }
					]
				}
			},
			'2026-12-28'
		);

		expect(schedules.map(({ headsign }) => headsign)).toEqual([
			'Madrona',
			'Capitol Hill',
			'Alaska Junction'
		]);
		expect(schedules[2].route).toEqual({
			id: '1_c',
			name: 'C Line',
			color: '9C182F',
			textColor: 'FFFFFF',
			type: 3
		});
	});
});
