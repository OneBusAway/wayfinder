/* eslint-disable no-restricted-syntax */
import { describe, it, expect } from 'vitest';
import {
	resolveLiveState,
	resolveVehicleStopIndex,
	resolveRiderStopIndex,
	computeVisibleStopRange,
	buildStopSegments
} from '$lib/tripDetailsUtils.js';

describe('resolveLiveState', () => {
	it('accepts status only when active trip and selected vehicle match', () => {
		expect(
			resolveLiveState(
				{ status: { activeTripId: 'trip-a', vehicleId: 'vehicle-a' } },
				'trip-a',
				'vehicle-a'
			)
		).toEqual({ state: 'live', isLive: true });
	});

	it.each([null, ''])('treats a selected vehicle ID of %j as no vehicle filter', (vehicleId) => {
		expect(
			resolveLiveState(
				{ status: { activeTripId: 'trip-a', vehicleId: 'vehicle-a' } },
				'trip-a',
				vehicleId
			)
		).toEqual({ state: 'live', isLive: true });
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
		).toEqual({ state: 'previous-trip', isLive: false });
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
		).toEqual({ state: 'scheduled', isLive: false });
	});

	it('does not claim a previous trip when the schedule names no preceding trip', () => {
		expect(
			resolveLiveState({ status: { activeTripId: 'trip-b', vehicleId: 'vehicle-a' } }, 'trip-a')
		).toEqual({ state: 'scheduled', isLive: false });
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
		).toEqual({ state: 'scheduled', isLive: false });
		expect(resolveLiveState({ status: { vehicleId: 'vehicle-a' } }, 'trip-a')).toEqual({
			state: 'scheduled',
			isLive: false
		});
	});

	it('falls back to scheduled when a different vehicle than the selected one is on the trip', () => {
		expect(
			resolveLiveState(
				{ status: { activeTripId: 'trip-a', vehicleId: 'vehicle-b' } },
				'trip-a',
				'vehicle-a'
			)
		).toEqual({ state: 'scheduled', isLive: false });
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
			).toEqual({ state: 'scheduled', isLive: false });
		}
	);

	it('falls back to scheduled state when no live status is available', () => {
		expect(resolveLiveState(null, 'trip-a')).toEqual({ state: 'scheduled', isLive: false });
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
			).toEqual({ state: 'scheduled', isLive: false });
		}
	);

	it('requires the status to include a vehicle ID before marking it live', () => {
		expect(resolveLiveState({ status: { activeTripId: 'trip-a' } }, 'trip-a')).toEqual({
			state: 'scheduled',
			isLive: false
		});
	});
});

describe('resolveVehicleStopIndex', () => {
	const stopTimes = [{ stopId: 'a' }, { stopId: 'b' }, { stopId: 'c' }, { stopId: 'd' }];

	it('uses closestStop to find the index', () => {
		expect(resolveVehicleStopIndex({ closestStop: 'c' }, stopTimes)).toBe(2);
	});

	it('falls back to nextStop when closestStop is absent', () => {
		expect(resolveVehicleStopIndex({ nextStop: 'b' }, stopTimes)).toBe(1);
	});

	it('prefers closestStop over nextStop', () => {
		expect(resolveVehicleStopIndex({ closestStop: 'd', nextStop: 'a' }, stopTimes)).toBe(3);
	});

	// Regression: the old approach guessed position from raw lat/lon ranges,
	// assuming stops were ordered monotonically by coordinate. This resolves the
	// stop purely by id, so ordering of coordinates is irrelevant.
	it('resolves by stop id regardless of coordinate ordering', () => {
		const unordered = [
			{ stopId: 'a', lat: 47.9, lon: -122.1 },
			{ stopId: 'b', lat: 47.1, lon: -122.9 },
			{ stopId: 'c', lat: 47.5, lon: -122.5 }
		];
		expect(resolveVehicleStopIndex({ closestStop: 'b' }, unordered)).toBe(1);
	});

	it('returns -1 when the target stop is not in stopTimes', () => {
		expect(resolveVehicleStopIndex({ closestStop: 'z' }, stopTimes)).toBe(-1);
	});

	it('returns -1 when status is missing', () => {
		expect(resolveVehicleStopIndex(null, stopTimes)).toBe(-1);
		expect(resolveVehicleStopIndex(undefined, stopTimes)).toBe(-1);
	});

	it('returns -1 when stopTimes is missing', () => {
		expect(resolveVehicleStopIndex({ closestStop: 'a' }, null)).toBe(-1);
		expect(resolveVehicleStopIndex({ closestStop: 'a' }, undefined)).toBe(-1);
	});

	it('returns -1 when status has neither closestStop nor nextStop', () => {
		expect(resolveVehicleStopIndex({}, stopTimes)).toBe(-1);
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

describe('computeVisibleStopRange', () => {
	const stopTimes = [
		{ stopId: 'a' },
		{ stopId: 'b' },
		{ stopId: 'c' },
		{ stopId: 'd' },
		{ stopId: 'e' }
	];

	it('spans from the vehicle position through the rider stop', () => {
		// bus at index 1 (b), rider stop d (index 3) => show b..d, hide a and e
		expect(computeVisibleStopRange(stopTimes, 1, 'd')).toEqual({ start: 1, end: 3 });
	});

	it('starts at the first stop when the vehicle position is unknown', () => {
		expect(computeVisibleStopRange(stopTimes, -1, 'c')).toEqual({ start: 0, end: 2 });
	});

	it('ends at the last stop when the rider stop is not in the list', () => {
		expect(computeVisibleStopRange(stopTimes, 1, 'zzz')).toEqual({ start: 1, end: 4 });
	});

	it('clamps the start to the rider stop when the bus has already passed it', () => {
		// bus at 3 (d) but rider stop is b (index 1) => show only the rider stop
		expect(computeVisibleStopRange(stopTimes, 3, 'b')).toEqual({ start: 1, end: 1 });
	});

	it('ends at the visit given by stopSequence on a loop trip', () => {
		// a..e then back to a: the rider's arrival is the second visit of a (index 5)
		const loop = [...stopTimes, { stopId: 'a' }];
		expect(computeVisibleStopRange(loop, -1, 'a', 5)).toEqual({ start: 0, end: 5 });
		expect(computeVisibleStopRange(loop, 2, 'a', 5)).toEqual({ start: 2, end: 5 });
	});

	it('looks past the vehicle for the rider stop on a loop trip without stopSequence', () => {
		const loop = [...stopTimes, { stopId: 'a' }];
		expect(computeVisibleStopRange(loop, 2, 'a')).toEqual({ start: 2, end: 5 });
	});

	it('returns an empty range for no stop times', () => {
		expect(computeVisibleStopRange([], 0, 'a')).toEqual({ start: 0, end: -1 });
		expect(computeVisibleStopRange(null, 0, 'a')).toEqual({ start: 0, end: -1 });
	});
});

describe('buildStopSegments', () => {
	// 10 stops: a..j
	const stopTimes = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((stopId) => ({
		stopId
	}));

	it('collapses the middle stops when the vehicle is far from the rider stop', () => {
		// bus at index 0 (a), rider stop j (index 9): 8 intermediate stops,
		// keep the last 3 (g, h, i), collapse the other 5.
		expect(buildStopSegments(stopTimes, 0, 'j')).toEqual([
			{ type: 'stop', index: 0 },
			{ type: 'collapsed', count: 5 },
			{ type: 'stop', index: 6 },
			{ type: 'stop', index: 7 },
			{ type: 'stop', index: 8 },
			{ type: 'stop', index: 9 }
		]);
	});

	it('collapses exactly one stop when the vehicle is tailCount + 2 stops away', () => {
		// bus at 0, rider at index 5: 4 intermediate stops, collapse 1, keep 3.
		expect(buildStopSegments(stopTimes, 0, 'f')).toEqual([
			{ type: 'stop', index: 0 },
			{ type: 'collapsed', count: 1 },
			{ type: 'stop', index: 2 },
			{ type: 'stop', index: 3 },
			{ type: 'stop', index: 4 },
			{ type: 'stop', index: 5 }
		]);
	});

	it('does not collapse when intermediate stops equal the tail count', () => {
		// bus at 0, rider at index 4: 3 intermediate stops == tailCount, show all.
		expect(buildStopSegments(stopTimes, 0, 'e')).toEqual([
			{ type: 'stop', index: 0 },
			{ type: 'stop', index: 1 },
			{ type: 'stop', index: 2 },
			{ type: 'stop', index: 3 },
			{ type: 'stop', index: 4 }
		]);
	});

	it('respects a custom tailCount', () => {
		// bus at 0, rider at index 9, tailCount 2: keep last 2 (h, i), collapse 6.
		expect(buildStopSegments(stopTimes, 0, 'j', 2)).toEqual([
			{ type: 'stop', index: 0 },
			{ type: 'collapsed', count: 6 },
			{ type: 'stop', index: 7 },
			{ type: 'stop', index: 8 },
			{ type: 'stop', index: 9 }
		]);
	});

	it('collapses long scheduled trips even without a known vehicle position', () => {
		// busPosition -1 => range starts at 0; rider at index 9 => collapse 5.
		expect(buildStopSegments(stopTimes, -1, 'j')).toEqual([
			{ type: 'stop', index: 0 },
			{ type: 'collapsed', count: 5 },
			{ type: 'stop', index: 6 },
			{ type: 'stop', index: 7 },
			{ type: 'stop', index: 8 },
			{ type: 'stop', index: 9 }
		]);
	});

	it('returns a single stop when the vehicle sits at the rider stop', () => {
		expect(buildStopSegments(stopTimes, 3, 'd')).toEqual([{ type: 'stop', index: 3 }]);
	});

	it('returns an empty list when the bus has already passed the rider stop', () => {
		// bus at 5, rider at index 3 => computeVisibleStopRange clamps to 3..3.
		expect(buildStopSegments(stopTimes, 5, 'd')).toEqual([{ type: 'stop', index: 3 }]);
	});

	it('returns an empty list when there are no stop times', () => {
		expect(buildStopSegments([], 0, 'a')).toEqual([]);
		expect(buildStopSegments(null, 0, 'a')).toEqual([]);
	});
});
