import { describe, expect, test } from 'vitest';
import { frameWithVehicle } from '$lib/vehicleFraming';

const stop = { lat: 47.6, lon: -122.33 };

describe('frameWithVehicle', () => {
	test('holds both the stop and the vehicle', () => {
		const { bounds, isFar } = frameWithVehicle(stop, { lat: 47.62, lon: -122.35 })!;
		expect(isFar).toBe(false);
		expect(bounds.north).toBeGreaterThanOrEqual(47.62);
		expect(bounds.south).toBeLessThanOrEqual(47.6);
		expect(bounds.west).toBeLessThanOrEqual(-122.35);
		expect(bounds.east).toBeGreaterThanOrEqual(-122.33);
	});

	test("doesn't zoom in on a vehicle that is already at the stop", () => {
		const { bounds } = frameWithVehicle(stop, stop)!;
		// About 600 m, or a few blocks.
		expect(bounds.north - bounds.south).toBeGreaterThan(0.005);
		expect(bounds.east - bounds.west).toBeGreaterThan(0.007);
	});

	test('a vehicle too far off to see both clearly is far, with how far', () => {
		const { isFar, meters } = frameWithVehicle(stop, { lat: 47.66, lon: -122.33 })!;
		expect(isFar).toBe(true);
		expect(meters).toBeCloseTo(6672, -2);
	});

	test('there is nothing to frame without a position', () => {
		expect(frameWithVehicle(stop, null)).toBeNull();
		expect(frameWithVehicle(stop, {})).toBeNull();
	});
});
