import { expect, test } from 'vitest';
import { placeAtOffset } from '../pixelOffset';

const SEATTLE = { lat: 47.6, lng: -122.3 };

test('goes nowhere without an offset', () => {
	const place = placeAtOffset(SEATTLE, { x: 0, y: 0 }, 15);
	expect(place.lat).toBeCloseTo(SEATTLE.lat, 9);
	expect(place.lng).toBeCloseTo(SEATTLE.lng, 9);
});

test('a world of 256 pixels is 360 degrees wide', () => {
	expect(placeAtOffset({ lat: 0, lng: 0 }, { x: 64, y: 0 }, 0).lng).toBeCloseTo(90);
	expect(placeAtOffset({ lat: 0, lng: 0 }, { x: 0, y: -128 }, 0).lat).toBeCloseTo(85.0511, 3);
});

test('up is north, right is east, and back again is where it was', () => {
	const place = placeAtOffset(SEATTLE, { x: 200, y: -170 }, 15);
	expect(place.lat).toBeGreaterThan(SEATTLE.lat);
	expect(place.lng).toBeGreaterThan(SEATTLE.lng);
	const back = placeAtOffset(place, { x: -200, y: 170 }, 15);
	expect(back.lat).toBeCloseTo(SEATTLE.lat, 9);
	expect(back.lng).toBeCloseTo(SEATTLE.lng, 9);
});
