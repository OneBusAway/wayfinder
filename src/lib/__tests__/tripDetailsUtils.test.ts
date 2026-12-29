import { describe, it, expect } from 'vitest';
import { resolveLiveState, resolveRiderStopIndex, vehicleProgress } from '$lib/tripDetailsUtils';

describe('resolveLiveState', () => {
	it('accepts status only when active trip and selected vehicle match', () => {
		expect(
			resolveLiveState(
				{ status: { activeTripId: 'trip-a', vehicleId: 'vehicle-a' } },
				'trip-a',
				'vehicle-a'
			)
		).toEqual('live');
	});

	it.each([null, ''])('treats a selected vehicle ID of %j as no vehicle filter', (vehicleId) => {
		expect(
			resolveLiveState(
				{ status: { activeTripId: 'trip-a', vehicleId: 'vehicle-a' } },
				'trip-a',
				vehicleId
			)
		).toEqual('live');
	});

	it('reports previous-trip only when the vehicle is on the immediately preceding trip', () => {
		expect(
			resolveLiveState(
				{
					status: { activeTripId: 'trip-prev', vehicleId: 'vehicle-a' },
					schedule: { previousTripId: 'trip-prev' }
				},
				'trip-a',
				'vehicle-a'
			)
		).toEqual('previous-trip');
	});

	it('does not claim a previous trip when the vehicle is already on a later trip', () => {
		expect(
			resolveLiveState(
				{
					status: { activeTripId: 'trip-next', vehicleId: 'vehicle-a' },
					schedule: { previousTripId: 'trip-prev', nextTripId: 'trip-next' }
				},
				'trip-a'
			)
		).toEqual('scheduled');
	});

	it('does not claim a previous trip when the schedule names no preceding trip', () => {
		expect(
			resolveLiveState({ status: { activeTripId: 'trip-b', vehicleId: 'vehicle-a' } }, 'trip-a')
		).toEqual('scheduled');
	});

	it('does not claim a previous trip when there is no vehicle', () => {
		expect(
			resolveLiveState(
				{
					status: { activeTripId: 'trip-prev' },
					schedule: { previousTripId: 'trip-prev' }
				},
				'trip-a'
			)
		).toEqual('scheduled');
		expect(resolveLiveState({ status: { vehicleId: 'vehicle-a' } }, 'trip-a')).toEqual('scheduled');
	});

	it('falls back to scheduled when a different vehicle than the selected one is on the trip', () => {
		expect(
			resolveLiveState(
				{ status: { activeTripId: 'trip-a', vehicleId: 'vehicle-b' } },
				'trip-a',
				'vehicle-a'
			)
		).toEqual('scheduled');
	});

	it.each([null, ''])(
		'falls back to scheduled when a headway run with no vehicle is selected (%j)',
		(vehicleId) => {
			expect(
				resolveLiveState(
					{
						status: { activeTripId: 'trip-a', vehicleId: 'vehicle-a' },
						frequency: { headway: 600 }
					},
					'trip-a',
					vehicleId
				)
			).toEqual('scheduled');
		}
	);

	it('falls back to scheduled state when no live status is available', () => {
		expect(resolveLiveState(null, 'trip-a')).toEqual('scheduled');
	});

	it.each([undefined, ''])(
		'does not classify a matching trip as previous when its response vehicle ID is unavailable (%j)',
		(responseVehicleId) => {
			expect(
				resolveLiveState(
					{ status: { activeTripId: 'trip-a', vehicleId: responseVehicleId } },
					'trip-a',
					'vehicle-a'
				)
			).toEqual('scheduled');
		}
	);

	it('requires the status to include a vehicle ID before marking it live', () => {
		expect(resolveLiveState({ status: { activeTripId: 'trip-a' } }, 'trip-a')).toEqual('scheduled');
	});
});

describe('resolveRiderStopIndex', () => {
	// A loop trip that starts and ends at stop L.
	const loop = [
		{ stopId: 'L' },
		{ stopId: 'a' },
		{ stopId: 'b' },
		{ stopId: 'c' },
		{ stopId: 'L' }
	];

	it('uses stopSequence to pick the second visit of a stop', () => {
		expect(resolveRiderStopIndex(loop, 'L', 4)).toBe(4);
	});

	it('uses stopSequence to pick the first visit of a stop', () => {
		expect(resolveRiderStopIndex(loop, 'L', 0)).toBe(0);
	});

	it('ignores a stopSequence that points at a different stop', () => {
		expect(resolveRiderStopIndex(loop, 'L', 2)).toBe(0);
	});

	it('ignores an out-of-range or non-integer stopSequence', () => {
		expect(resolveRiderStopIndex(loop, 'L', 99)).toBe(0);
		expect(resolveRiderStopIndex(loop, 'L', -1)).toBe(0);
		expect(resolveRiderStopIndex(loop, 'L', 1.5)).toBe(0);
	});

	it('without stopSequence, takes the first visit at or after fromIndex', () => {
		expect(resolveRiderStopIndex(loop, 'L', null, 2)).toBe(4);
	});

	it('falls back to the first visit when none is at or after fromIndex', () => {
		expect(resolveRiderStopIndex(loop, 'a', null, 3)).toBe(1);
	});

	it('returns -1 when the stop is not in the trip or there are no stop times', () => {
		expect(resolveRiderStopIndex(loop, 'zzz', 0)).toBe(-1);
		expect(resolveRiderStopIndex([], 'L', 0)).toBe(-1);
		expect(resolveRiderStopIndex(null, 'L', 0)).toBe(-1);
	});
});

describe('vehicleProgress', () => {
	const stopTimes = ['a', 'b', 'c', 'd', 'e'].map((stopId) => ({ stopId }));
	const progress = (status: Record<string, unknown>, stopId = 'e', stopSequence?: number) =>
		vehicleProgress(status, stopTimes, stopId, stopSequence);

	it('counts the stops from the one it serves next', () => {
		expect(progress({ nextStop: 'b' }).stopsAway).toBe(3);
		expect(progress({ nextStop: 'e' }).stopsAway).toBe(0);
	});

	it('is near a stop only within a minute of it', () => {
		expect(progress({ closestStop: 'a', closestStopTimeOffset: -40, nextStop: 'b' })).toMatchObject(
			{ nearStopId: 'a', nextStopId: 'b' }
		);
		expect(
			progress({ closestStop: 'b', closestStopTimeOffset: 200, nextStop: 'b' }).nearStopId
		).toBeNull();
	});

	// After a long express stretch the rider's stop is the closest one while the
	// bus is still minutes away.
	it("doesn't put a bus that is minutes away at the rider's stop", () => {
		expect(progress({ closestStop: 'e', closestStopTimeOffset: 240, nextStop: 'e' })).toEqual({
			nearStopId: null,
			nextStopId: 'e',
			stopsAway: 0,
			riderIndex: 4
		});
	});

	it('gives no count once the stop is behind it, or when its position is unknown', () => {
		expect(progress({ nextStop: 'd' }, 'b').stopsAway).toBeNull();
		expect(progress({}).stopsAway).toBeNull();
		expect(progress({ nextStop: 'elsewhere' }).stopsAway).toBeNull();
		expect(vehicleProgress(null, null, 'e')).toEqual({
			nearStopId: null,
			nextStopId: null,
			stopsAway: null,
			riderIndex: -1
		});
	});

	it('counts to the right visit on a loop', () => {
		const loop = ['x', 'a', 'b', 'x'].map((stopId) => ({ stopId }));
		expect(vehicleProgress({ nextStop: 'b' }, loop, 'x', 3).stopsAway).toBe(1);
		expect(vehicleProgress({ nextStop: 'b' }, loop, 'x').stopsAway).toBe(1);
	});

	it('gives no count when the next stop could be either visit on a loop', () => {
		const loop = ['x', 'a', 'b', 'x'].map((stopId) => ({ stopId }));
		expect(vehicleProgress({ nextStop: 'x' }, loop, 'x', 3).stopsAway).toBeNull();
		expect(vehicleProgress({ nextStop: 'x' }, loop, 'a', 1).stopsAway).toBe(1);
	});
});
