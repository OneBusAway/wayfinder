import { describe, expect, test } from 'vitest';
import { delayInMinutes, getArrivalTimes } from '$lib/arrivalTimes';

const MIN = 60000;
const T = new Date('2026-07-22T12:00:00Z').valueOf();

describe('delayInMinutes', () => {
	test.each([
		[0, 0],
		[MIN, 0],
		[-MIN, 0],
		[89 * 1000, 0],
		[-89 * 1000, 0],
		[90 * 1000, 2],
		[-90 * 1000, -2],
		[5 * MIN, 5]
	])('%i ms is %i minutes', (ms, minutes) => {
		// `+ 0` turns -0 into 0, which toBe treats as different.
		expect(delayInMinutes(ms) + 0).toBe(minutes);
	});
});

describe('getArrivalTimes', () => {
	const arrival = {
		stopSequence: 4,
		predicted: true,
		scheduledArrivalTime: T,
		predictedArrivalTime: T - 3 * MIN,
		scheduledDepartureTime: T + 5 * MIN,
		predictedDepartureTime: T + 9 * MIN
	};

	test('uses the arrival times past the first stop', () => {
		expect(getArrivalTimes(arrival)).toEqual({
			isArrival: true,
			scheduled: T,
			displayTime: T - 3 * MIN,
			isPredicted: true,
			delay: -3,
			differsFromSchedule: true
		});
	});

	test('uses the departure times at the first stop', () => {
		expect(getArrivalTimes({ ...arrival, stopSequence: 0 })).toMatchObject({
			isArrival: false,
			scheduled: T + 5 * MIN,
			displayTime: T + 9 * MIN,
			delay: 4
		});
	});

	test('falls back to the schedule without a usable prediction', () => {
		for (const unusable of [{ predicted: false }, { predictedArrivalTime: 0 }]) {
			expect(getArrivalTimes({ ...arrival, ...unusable })).toMatchObject({
				displayTime: T,
				isPredicted: false,
				delay: 0,
				differsFromSchedule: false
			});
		}
	});

	test('has no schedule to compare with on a headway trip', () => {
		expect(getArrivalTimes({ ...arrival, frequency: { headway: 600 } }).differsFromSchedule).toBe(
			false
		);
	});
});
