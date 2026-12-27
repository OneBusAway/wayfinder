import { describe, expect, test } from 'vitest';
import { isStaleVehicle, STALE_AFTER_MS } from '$lib/vehicleFreshness';

describe('isStaleVehicle', () => {
	const now = 1_800_000_000_000;

	test.each([
		['a fresh report', { predicted: true, lastUpdateTime: now - 1000 }, false],
		[
			'a report exactly at the limit',
			{ predicted: true, lastUpdateTime: now - STALE_AFTER_MS },
			false
		],
		['an old report', { predicted: true, lastUpdateTime: now - STALE_AFTER_MS - 1 }, true],
		['a scheduled vehicle, which was never live', { predicted: false, lastUpdateTime: 0 }, false],
		['a missing report time', { predicted: true }, false]
	])('%s', (_name, vehicle, expected) => {
		expect(isStaleVehicle(vehicle, now)).toBe(expected);
	});
});
