/* eslint-disable no-restricted-syntax */
import { afterEach, describe, expect, test, vi } from 'vitest';

const mockPrivateEnv = vi.hoisted(() => ({
	PRIVATE_OBA_AGENCY_FILTER: ''
}));

vi.mock('$env/dynamic/private', () => ({
	get env() {
		return mockPrivateEnv;
	}
}));

const getScheduleForStop = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/obaScheduleForStop', () => ({ getScheduleForStop }));

vi.mock('$env/dynamic/public', () => ({
	env: { PUBLIC_OBA_TIMEZONE: 'America/Los_Angeles' }
}));

import { load } from '../../routes/stops/[stopID]/schedule/+page.server';

const stop = { id: '1_75403', name: 'Pine St & 3rd Ave' };

function scheduleResponse(stopRouteSchedules = []) {
	return {
		code: 200,
		data: {
			entry: { stopId: stop.id, stopRouteSchedules },
			references: { routes: [{ id: '1_100', shortName: '8' }], stops: [stop] }
		}
	};
}

describe('/stops/[stopID]/schedule load', () => {
	afterEach(() => {
		mockPrivateEnv.PRIVATE_OBA_AGENCY_FILTER = '';
		vi.useRealTimers();
		vi.resetAllMocks();
	});

	test("loads today's schedule in the region's timezone", async () => {
		// 8pm on Oct 2 in Los Angeles, when it's already Oct 3 in UTC
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-10-03T03:00:00Z'));
		getScheduleForStop.mockResolvedValue(scheduleResponse());

		const result = await load({ params: { stopID: stop.id } });

		expect(getScheduleForStop).toHaveBeenCalledWith(stop.id, '2026-10-02');
		expect(result).toEqual({
			routes: [{ id: '1_100', shortName: '8' }],
			schedules: [],
			serviceDay: '2026-10-02',
			stop,
			stopId: stop.id
		});
	});

	test("sends the schedules grouped in the region's timezone, ready to render", async () => {
		getScheduleForStop.mockResolvedValue(
			scheduleResponse([
				{
					routeId: '1_100',
					stopRouteDirectionSchedules: [
						{
							// 8:05am in Los Angeles is 3:05pm UTC, the test runner's timezone.
							scheduleStopTimes: [
								{ arrivalTime: new Date('2026-10-02T15:05:00Z').getTime(), tripId: '1_trip' }
							],
							tripHeadsign: 'Capitol Hill'
						}
					]
				}
			])
		);

		const { schedules } = await load({ params: { stopID: stop.id } });

		expect(schedules).toEqual([
			{
				stopTimes: {
					8: [{ arrivalMinute: 5, destination: 'Capitol Hill', isShortLine: false }]
				},
				headsign: 'Capitol Hill',
				route: { id: '1_100', name: '8' }
			}
		]);
	});

	test('keeps trips after midnight at the end of the service day it loads', async () => {
		// Noon on Saturday Dec 5 in Los Angeles
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-05T20:00:00Z'));
		getScheduleForStop.mockResolvedValue(
			scheduleResponse([
				{
					routeId: '1_100',
					stopRouteDirectionSchedules: [
						{
							// 11:38pm Saturday and 12:23am Sunday in Los Angeles
							scheduleStopTimes: [
								{ arrivalTime: new Date('2026-12-06T07:38:00Z').getTime(), tripId: '1_late' },
								{ arrivalTime: new Date('2026-12-06T08:23:00Z').getTime(), tripId: '1_owl' }
							],
							tripHeadsign: 'Capitol Hill'
						}
					]
				}
			])
		);

		const { schedules } = await load({ params: { stopID: stop.id } });

		expect(Object.keys(schedules[0].stopTimes)).toEqual(['23', '24']);
	});

	test('skips malformed entries instead of failing the page', async () => {
		getScheduleForStop.mockResolvedValue(
			scheduleResponse([
				null,
				{ routeId: '1_missing' },
				{ routeId: '1_invalid', stopRouteDirectionSchedules: {} },
				{
					routeId: '1_100',
					stopRouteDirectionSchedules: [
						null,
						{},
						{ scheduleStopTimes: null },
						{
							scheduleStopTimes: [
								null,
								{},
								{ arrivalTime: new Date('2026-10-02T15:05:00Z').getTime(), tripId: '1_trip' }
							],
							tripHeadsign: 'Capitol Hill'
						}
					]
				}
			])
		);

		const { schedules } = await load({ params: { stopID: stop.id } });

		expect(schedules).toEqual([
			{
				stopTimes: {
					8: [{ arrivalMinute: 5, destination: 'Capitol Hill', isShortLine: false }]
				},
				headsign: 'Capitol Hill',
				route: { id: '1_100', name: '8' }
			}
		]);
	});

	test("fails when OBA can't return the schedule", async () => {
		getScheduleForStop.mockResolvedValue({ code: 500 });

		await expect(load({ params: { stopID: stop.id } })).rejects.toMatchObject({ status: 500 });
	});

	test("fails when OBA's references leave out the stop", async () => {
		const response = scheduleResponse();
		response.data.references.stops = [];
		getScheduleForStop.mockResolvedValue(response);

		await expect(load({ params: { stopID: stop.id } })).rejects.toMatchObject({ status: 500 });
	});

	test.each([
		['an empty response', null],
		['code 404', { code: 404 }]
	])('is not found when OBA answers for the stop with %s', async (_, response) => {
		getScheduleForStop.mockResolvedValue(response);

		await expect(load({ params: { stopID: '1_99999999' } })).rejects.toMatchObject({
			status: 404
		});
	});

	test('filters references.routes, entry.stopRouteSchedules, and stop.routeIds when agency filter is configured', async () => {
		mockPrivateEnv.PRIVATE_OBA_AGENCY_FILTER = '1';
		const multiAgencyStop = {
			id: '1_75403',
			name: 'Pine St & 3rd Ave',
			routeIds: ['1_100', '40_550']
		};
		const response = {
			code: 200,
			data: {
				entry: {
					stopId: multiAgencyStop.id,
					stopRouteSchedules: [
						{
							routeId: '1_100',
							stopRouteDirectionSchedules: [
								{
									scheduleStopTimes: [
										{ arrivalTime: new Date('2026-10-02T15:05:00Z').getTime(), tripId: '1_trip' }
									],
									tripHeadsign: 'Capitol Hill'
								}
							]
						},
						{
							routeId: '40_550',
							stopRouteDirectionSchedules: [
								{
									scheduleStopTimes: [
										{ arrivalTime: new Date('2026-10-02T15:10:00Z').getTime(), tripId: '40_trip' }
									],
									tripHeadsign: 'Bellevue'
								}
							]
						}
					]
				},
				references: {
					routes: [
						{ id: '1_100', shortName: '8' },
						{ id: '40_550', shortName: '550' }
					],
					stops: [multiAgencyStop]
				}
			}
		};
		getScheduleForStop.mockResolvedValue(response);

		const result = await load({ params: { stopID: multiAgencyStop.id } });

		expect(result.routes).toEqual([{ id: '1_100', shortName: '8' }]);
		expect(result.stop.routeIds).toEqual(['1_100']);
		// Filtered-out agency 40 schedule is removed, and kept route 1_100 displays its short name ("8")
		expect(result.schedules).toHaveLength(1);
		expect(result.schedules[0].route).toMatchObject({ id: '1_100', name: '8' });
	});
});
