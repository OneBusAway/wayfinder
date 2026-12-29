import { describe, expect, test } from 'vitest';
import { nearView } from '../nearView';

const SEATTLE = { north: 48, south: 47, east: -122, west: -123 };

describe('nearView', () => {
	test.each([
		['in view', 47.5, -122.5, true],
		['just past the west edge', 47.5, -123.4, true],
		['just past the north edge', 48.4, -122.5, true],
		['well east', 47.5, -121.4, false],
		['well west', 47.5, -123.6, false],
		['well south', 46.4, -122.5, false]
	])('%s', (_, lat, lon, expected) => {
		expect(nearView(SEATTLE)({ lat, lon })).toBe(expected);
	});

	test('a map that has gone around the world', () => {
		const isNear = nearView({ ...SEATTLE, east: 238, west: 237 });
		expect(isNear({ lat: 47.5, lon: -122.5 })).toBe(true);
		expect(isNear({ lat: 47.5, lon: -120 })).toBe(false);
	});

	test('a view across the antimeridian', () => {
		const isNear = nearView({ north: -17, south: -19, east: -179, west: 179 });
		expect(isNear({ lat: -18, lon: 179.5 })).toBe(true);
		expect(isNear({ lat: -18, lon: -179.5 })).toBe(true);
		expect(isNear({ lat: -18, lon: 0 })).toBe(false);
	});

	test('the whole world', () => {
		const isNear = nearView({ north: 85, south: -85, east: 200, west: -200 });
		expect(isNear({ lat: 0, lon: 0 })).toBe(true);
	});

	test('everywhere, while the map has no extent', () => {
		expect(nearView(null)({ lat: 0, lon: 0 })).toBe(true);
	});
});
