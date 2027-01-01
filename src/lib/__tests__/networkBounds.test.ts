import { describe, expect, it } from 'vitest';
import { networkBounds } from '$lib/network/bounds';
import { encodePolyline } from '$lib/server/pocket/polyline';

const route = (...points: [lat: number, lon: number][]) => ({
	id: 'r',
	color: null,
	isBus: true,
	lines: [encodePolyline(points.map(([lat, lon]) => ({ lat, lon })))]
});

describe('networkBounds', () => {
	it('takes in every line', () => {
		const bounds = networkBounds([route([47.5, -122.4], [47.6, -122.3]), route([47.2, -122.5])]);
		expect(bounds?.north).toBeCloseTo(47.6);
		expect(bounds?.south).toBeCloseTo(47.2);
		expect(bounds?.east).toBeCloseTo(-122.3);
		expect(bounds?.west).toBeCloseTo(-122.5);
	});

	it('takes the short way over the 180th meridian', () => {
		const bounds = networkBounds([route([-16.8, 179.8]), route([-16.9, -179.8])]);
		expect(bounds?.west).toBeCloseTo(179.8);
		expect(bounds?.east).toBeCloseTo(180.2);
	});

	it('stays as it is over the prime meridian', () => {
		const bounds = networkBounds([route([51.5, -0.2], [51.5, 0.1])]);
		expect(bounds?.west).toBeCloseTo(-0.2);
		expect(bounds?.east).toBeCloseTo(0.1);
	});

	it('has none without lines', () => {
		expect(networkBounds([{ ...route(), lines: [] }])).toBeNull();
	});
});
