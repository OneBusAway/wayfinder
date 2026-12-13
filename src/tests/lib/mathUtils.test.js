/* eslint-disable no-restricted-syntax */
import { describe, it, expect } from 'vitest';
import {
	toDirection,
	calculateMidpoint,
	calculateBoundsFromAgencies,
	calculateRadiusFromBounds,
	isValidCoordinate,
	calcDistanceBetweenTwoPoints,
	decodeRoutePolyline,
	calculateRouteProgress,
	isPlausibleGpsMovement
} from '$lib/mathUtils';

describe('toDirection', () => {
	it.for([
		['east', 0, 90],
		['north', 90, 0],
		['west', 180, 270],
		['south', 270, 180]
	])('converts %s orientation %d° to %d° direction', ([, orientation, direction]) => {
		expect(toDirection(orientation)).toBe(direction);
	});

	describe('handles negative orientations', () => {
		it.for([
			[-90, 180],
			[-180, 270],
			[-270, 0]
		])('converts orientation %d° to %d° direction', ([orientation, direction]) => {
			expect(toDirection(orientation)).toBe(direction);
		});
	});

	describe('handles orientations > 360°', () => {
		it.for([
			[450, 0],
			[720, 90]
		])('converts orientation %d° to %d° direction', ([orientation, direction]) => {
			expect(toDirection(orientation)).toBe(direction);
		});
	});

	describe('handles arbitrary angles', () => {
		it.for([
			[45, 45],
			[135, 315],
			[225, 225],
			[315, 135]
		])('converts orientation %d° to %d° direction', ([orientation, direction]) => {
			expect(toDirection(orientation)).toBe(direction);
		});
	});

	describe('handles non-numeric values by returning null', () => {
		it.for([
			[null, null],
			[undefined, null],
			[NaN, null],
			[Infinity, null],
			[-Infinity, null],
			['invalid', null]
		])('converts %s to %d° direction', ([orientation, direction]) => {
			expect(toDirection(orientation)).toBe(direction);
		});
	});
});

describe('calculateMidpoint', () => {
	it('calculates midpoint for two stops', () => {
		const stops = [
			{ lat: 47.6062, lon: -122.3321 },
			{ lat: 47.6092, lon: -122.3331 }
		];

		const result = calculateMidpoint(stops);

		expect(result.lat).toBeCloseTo(47.6077);
		expect(result.lon).toBeCloseTo(-122.3326);
	});

	it('calculates midpoint for multiple stops', () => {
		const stops = [
			{ lat: 47.6062, lon: -122.3321 },
			{ lat: 47.6092, lon: -122.3331 },
			{ lat: 47.6082, lon: -122.3341 }
		];

		const result = calculateMidpoint(stops);

		expect(result.lat).toBeCloseTo(47.6079);
		expect(result.lon).toBeCloseTo(-122.3331);
	});

	it('returns same point for single stop', () => {
		const stops = [{ lat: 47.6062, lon: -122.3321 }];

		const result = calculateMidpoint(stops);

		expect(result.lat).toBe(47.6062);
		expect(result.lon).toBe(-122.3321);
	});

	it('handles positive and negative coordinates', () => {
		const stops = [
			{ lat: -33.8688, lon: 151.2093 }, // Sydney
			{ lat: 40.7128, lon: -74.006 } // New York
		];

		const result = calculateMidpoint(stops);

		expect(result.lat).toBeCloseTo(3.422);
		expect(result.lon).toBeCloseTo(38.6017);
	});

	it('handles coordinates around the same area', () => {
		const stops = [
			{ lat: 47.6062, lon: -122.3321 },
			{ lat: 47.6065, lon: -122.3324 },
			{ lat: 47.6068, lon: -122.3327 }
		];

		const result = calculateMidpoint(stops);

		expect(result.lat).toBeCloseTo(47.6065);
		expect(result.lon).toBeCloseTo(-122.3324);
	});

	it('returns the same point for identical stops', () => {
		const stops = [
			{ lat: 47.6062, lon: -122.3321 },
			{ lat: 47.6062, lon: -122.3321 }
		];
		const result = calculateMidpoint(stops);
		expect(result.lat).toBe(47.6062);
		expect(result.lon).toBe(-122.3321);
	});

	it('calculates correct midpoint for large input', () => {
		const stops = Array.from({ length: 1000 }, (_, i) => ({
			lat: 47.6062 + i / 100,
			lon: -122.3321 + i / 100
		}));
		const result = calculateMidpoint(stops);
		expect(result.lat).toBeCloseTo(52.6012);
		expect(result.lon).toBeCloseTo(-117.3371);
	});

	it('returns null for empty stops array', () => {
		const result = calculateMidpoint([]);
		expect(result).toBeNull();
	});

	it('returns null for undefined input', () => {
		const result = calculateMidpoint(undefined);
		expect(result).toBeNull();
	});

	it('returns null for null input', () => {
		const result = calculateMidpoint(null);
		expect(result).toBeNull();
	});

	it('returns null when any stop has NaN coordinates', () => {
		const stops = [
			{ lat: NaN, lon: -122.3321 },
			{ lat: 47.6092, lon: -122.3331 }
		];
		expect(calculateMidpoint(stops)).toBeNull();
	});

	it('returns null when any stop has undefined coordinates', () => {
		const stops = [
			{ lat: 47.6062, lon: -122.3321 },
			{ lat: undefined, lon: -122.3331 }
		];
		expect(calculateMidpoint(stops)).toBeNull();
	});

	it('returns null when any stop has non-finite coordinates', () => {
		const stops = [
			{ lat: Infinity, lon: -122.3321 },
			{ lat: 47.6092, lon: -122.3331 }
		];
		expect(calculateMidpoint(stops)).toBeNull();
	});

	it('returns null when a stop element is null or malformed', () => {
		const stops = [{ lat: 47.6062, lon: -122.3321 }, null, {}];
		expect(calculateMidpoint(stops)).toBeNull();
	});

	it('returns null when latitude or longitude is out of geographic range', () => {
		// Out-of-range latitude in stop objects
		expect(
			calculateMidpoint([
				{ lat: 120, lon: -122.3321 },
				{ lat: 47.6092, lon: -122.3331 }
			])
		).toBeNull();
		expect(
			calculateMidpoint([
				{ lat: -95, lon: -122.3321 },
				{ lat: 47.6092, lon: -122.3331 }
			])
		).toBeNull();

		// Out-of-range longitude in stop objects
		expect(
			calculateMidpoint([
				{ lat: 47.6062, lon: 185 },
				{ lat: 47.6092, lon: -122.3331 }
			])
		).toBeNull();
		expect(
			calculateMidpoint([
				{ lat: 47.6062, lon: -190 },
				{ lat: 47.6092, lon: -122.3331 }
			])
		).toBeNull();
	});

	it('accepts coordinates at the geographic range boundaries', () => {
		const result = calculateMidpoint([
			{ lat: 90, lon: 180 },
			{ lat: -90, lon: -180 }
		]);
		expect(result).toEqual({ lat: 0, lon: 0 });
	});
});

describe('calculateBoundsFromAgencies', () => {
	it('calculates bounds for a single agency', () => {
		const agencies = [
			{
				lat: 47.5,
				lon: -122.0,
				latSpan: 2.0,
				lonSpan: 3.0
			}
		];

		const result = calculateBoundsFromAgencies(agencies);

		expect(result).toEqual({
			north: 48.5, // 47.5 + 1.0
			south: 46.5, // 47.5 - 1.0
			east: -120.5, // -122.0 + 1.5
			west: -123.5 // -122.0 - 1.5
		});
	});

	it('calculates bounds for multiple agencies (union)', () => {
		const agencies = [
			{
				lat: 47.5,
				lon: -122.0,
				latSpan: 2.0,
				lonSpan: 3.0
			},
			{
				lat: 48.0,
				lon: -121.5,
				latSpan: 1.0,
				lonSpan: 2.0
			}
		];

		const result = calculateBoundsFromAgencies(agencies);

		expect(result).toEqual({
			north: 48.5, // max(47.5 + 1.0, 48.0 + 0.5) = 48.5
			south: 46.5, // min(47.5 - 1.0, 48.0 - 0.5) = 46.5
			east: -120.5, // max(-122.0 + 1.5, -121.5 + 1.0) = -120.5
			west: -123.5 // min(-122.0 - 1.5, -121.5 - 1.0) = -123.5
		});
	});

	it('handles agencies with overlapping coverage areas', () => {
		const agencies = [
			{
				lat: 47.6062,
				lon: -122.3321,
				latSpan: 0.5,
				lonSpan: 0.5
			},
			{
				lat: 47.6065,
				lon: -122.3324,
				latSpan: 0.5,
				lonSpan: 0.5
			}
		];

		const result = calculateBoundsFromAgencies(agencies);

		expect(result.north).toBeCloseTo(47.8565, 2);
		expect(result.south).toBeCloseTo(47.3562, 2);
		expect(result.east).toBeCloseTo(-122.0821, 2);
		expect(result.west).toBeCloseTo(-122.5824, 2);
	});

	it('returns null for empty agencies array', () => {
		const result = calculateBoundsFromAgencies([]);
		expect(result).toBeNull();
	});

	it('returns null for null input', () => {
		const result = calculateBoundsFromAgencies(null);
		expect(result).toBeNull();
	});

	it('returns null for undefined input', () => {
		const result = calculateBoundsFromAgencies(undefined);
		expect(result).toBeNull();
	});

	it('skips agencies with missing required fields', () => {
		const agencies = [
			{
				lat: 47.5,
				lon: -122.0,
				latSpan: 2.0,
				lonSpan: 3.0
			},
			{
				lat: 48.0,
				lon: -121.5
				// Missing latSpan and lonSpan
			},
			{
				lat: 46.0,
				lon: -123.0,
				latSpan: 1.0,
				lonSpan: 1.0
			}
		];

		const result = calculateBoundsFromAgencies(agencies);

		// Should only use first and third agencies
		expect(result).toEqual({
			north: 48.5, // max(47.5 + 1.0, 46.0 + 0.5) = 48.5
			south: 45.5, // min(47.5 - 1.0, 46.0 - 0.5) = 45.5
			east: -120.5, // max(-122.0 + 1.5, -123.0 + 0.5) = -120.5
			west: -123.5 // min(-122.0 - 1.5, -123.0 - 0.5) = -123.5
		});
	});

	it('includes an agency on the equator', () => {
		const result = calculateBoundsFromAgencies([{ lat: 0, lon: 36.8, latSpan: 1, lonSpan: 1 }]);

		expect(result).toEqual({
			north: 0.5,
			south: -0.5,
			east: 37.3,
			west: 36.3
		});
	});

	it('includes an agency on the prime meridian', () => {
		const result = calculateBoundsFromAgencies([{ lat: 51.5, lon: 0, latSpan: 1, lonSpan: 2 }]);

		expect(result).toEqual({
			north: 52,
			south: 51,
			east: 1,
			west: -1
		});
	});

	it('includes an agency at the origin', () => {
		const result = calculateBoundsFromAgencies([{ lat: 0, lon: 0, latSpan: 1, lonSpan: 1 }]);

		expect(result).toEqual({
			north: 0.5,
			south: -0.5,
			east: 0.5,
			west: -0.5
		});
	});

	it('includes a zero coverage span as a point', () => {
		const result = calculateBoundsFromAgencies([{ lat: 0, lon: 0, latSpan: 0, lonSpan: 0 }]);

		expect(result).toEqual({
			north: 0,
			south: 0,
			east: 0,
			west: 0
		});
	});

	it('returns null when no agency has finite coordinates', () => {
		const result = calculateBoundsFromAgencies([
			{ lat: NaN, lon: 1, latSpan: 1, lonSpan: 1 },
			{ lat: 1, lon: Infinity, latSpan: 1, lonSpan: 1 },
			{ lat: '0', lon: 1, latSpan: 1, lonSpan: 1 },
			{ lat: 1, lon: 1, latSpan: 1 },
			null
		]);

		expect(result).toBeNull();
	});

	it('skips non-finite agencies and keeps valid ones, including zero coordinates', () => {
		const result = calculateBoundsFromAgencies([
			{ lat: Infinity, lon: 10, latSpan: 1, lonSpan: 1 },
			{ lat: 0, lon: 0, latSpan: 2, lonSpan: 4 },
			null
		]);

		expect(result).toEqual({
			north: 1,
			south: -1,
			east: 2,
			west: -2
		});
	});

	it('handles real Puget Sound region data', () => {
		// Realistic data from OBA Puget Sound region
		const agencies = [
			{
				lat: 47.6097,
				lon: -122.3331,
				latSpan: 1.5,
				lonSpan: 2.0
			}
		];

		const result = calculateBoundsFromAgencies(agencies);

		expect(result.north).toBeCloseTo(48.3597);
		expect(result.south).toBeCloseTo(46.8597);
		expect(result.east).toBeCloseTo(-121.3331);
		expect(result.west).toBeCloseTo(-123.3331);
	});
});

describe('calculateRadiusFromBounds', () => {
	it('calculates radius for a simple bounding box', () => {
		const bounds = {
			north: 48.0,
			south: 47.0,
			east: -121.0,
			west: -122.0
		};

		const radius = calculateRadiusFromBounds(bounds);

		// Distance from center (47.5, -121.5) to northeast corner (48.0, -121.0)
		// Should be approximately 69-70 km
		expect(radius).toBeGreaterThan(65000); // meters
		expect(radius).toBeLessThan(75000); // meters
	});

	it('calculates radius for Puget Sound region bounds', () => {
		const bounds = {
			north: 48.3597,
			south: 46.8597,
			east: -121.3331,
			west: -123.3331
		};

		const radius = calculateRadiusFromBounds(bounds);

		// Distance from center to corner should be around 110-115 km
		expect(radius).toBeGreaterThan(105000); // meters
		expect(radius).toBeLessThan(120000); // meters
	});

	it('calculates radius for a small area', () => {
		const bounds = {
			north: 47.61,
			south: 47.6,
			east: -122.32,
			west: -122.33
		};

		const radius = calculateRadiusFromBounds(bounds);

		// Small area should have small radius (around 650-750 meters)
		expect(radius).toBeGreaterThan(600);
		expect(radius).toBeLessThan(800);
	});

	it('calculates radius for a square bounding box', () => {
		const bounds = {
			north: 48.0,
			south: 47.0,
			east: -121.0,
			west: -122.0
		};

		const radius = calculateRadiusFromBounds(bounds);

		// 1 degree lat ≈ 111 km, 1 degree lon at 47.5° ≈ 75 km
		// Diagonal should be √(111² + 75²)/2 ≈ 67 km
		expect(radius).toBeGreaterThan(60000);
		expect(radius).toBeLessThan(75000);
	});

	it('handles wide east-west bounds', () => {
		const bounds = {
			north: 47.6,
			south: 47.5,
			east: -120.0,
			west: -124.0
		};

		const radius = calculateRadiusFromBounds(bounds);

		// Wide east-west, narrow north-south
		// Should be dominated by longitude span
		expect(radius).toBeGreaterThan(140000); // meters
		expect(radius).toBeLessThan(160000); // meters
	});

	it('handles tall north-south bounds', () => {
		const bounds = {
			north: 50.0,
			south: 45.0,
			east: -122.1,
			west: -122.0
		};

		const radius = calculateRadiusFromBounds(bounds);

		// Tall north-south, narrow east-west
		// Should be dominated by latitude span
		expect(radius).toBeGreaterThan(275000); // meters
		expect(radius).toBeLessThan(285000); // meters
	});
});

describe('isValidCoordinate', () => {
	it('returns true for valid coordinates', () => {
		expect(isValidCoordinate(0, 0)).toBe(true);
		expect(isValidCoordinate(47.6062, -122.3321)).toBe(true);
		expect(isValidCoordinate(-90, -180)).toBe(true);
		expect(isValidCoordinate(90, 180)).toBe(true);
	});

	it('returns false for out of bounds coordinates', () => {
		expect(isValidCoordinate(90.1, 0)).toBe(false);
		expect(isValidCoordinate(-90.1, 0)).toBe(false);
		expect(isValidCoordinate(0, 180.1)).toBe(false);
		expect(isValidCoordinate(0, -180.1)).toBe(false);
	});

	it('returns false for non-numeric or non-finite inputs', () => {
		expect(isValidCoordinate(null, 0)).toBe(false);
		expect(isValidCoordinate(0, null)).toBe(false);
		expect(isValidCoordinate(undefined, 0)).toBe(false);
		expect(isValidCoordinate(NaN, 0)).toBe(false);
		expect(isValidCoordinate(Infinity, 0)).toBe(false);
		expect(isValidCoordinate('47.6', '-122.3')).toBe(false);
	});
});

describe('calcDistanceBetweenTwoPoints', () => {
	it('calculates 0 distance between identical points', () => {
		expect(calcDistanceBetweenTwoPoints(47.6062, -122.3321, 47.6062, -122.3321)).toBe(0);
	});

	it('calculates correct distance between two known points', () => {
		// Seattle (47.6062, -122.3321) to Bellevue (47.6101, -122.2015) is ~9.8 km
		const distance = calcDistanceBetweenTwoPoints(47.6062, -122.3321, 47.6101, -122.2015);
		expect(distance).toBeGreaterThan(9.0);
		expect(distance).toBeLessThan(10.5);
	});

	it('returns null if coordinates are invalid, null, undefined, or non-finite', () => {
		expect(calcDistanceBetweenTwoPoints(null, null, 47.6062, -122.3321)).toBeNull();
		expect(calcDistanceBetweenTwoPoints(undefined, -122.3321, 47.6062, -122.3321)).toBeNull();
		expect(calcDistanceBetweenTwoPoints(47.6062, NaN, 47.6062, -122.3321)).toBeNull();
		expect(calcDistanceBetweenTwoPoints(47.6062, -122.3321, Infinity, 0)).toBeNull();
		expect(calcDistanceBetweenTwoPoints(95, 0, 47.6062, -122.3321)).toBeNull();
		expect(calcDistanceBetweenTwoPoints(47.6062, -122.3321, 0, 200)).toBeNull();
	});
});

describe('decodeRoutePolyline', () => {
	it('decodes an encoded route into latitude and longitude objects', () => {
		const result = decodeRoutePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');

		expect(result).toHaveLength(3);
		expect(result[0].lat).toBeCloseTo(38.5);
		expect(result[0].lng).toBeCloseTo(-120.2);
		expect(result[1].lat).toBeCloseTo(40.7);
		expect(result[1].lng).toBeCloseTo(-120.95);
		expect(result[2].lat).toBeCloseTo(43.252);
		expect(result[2].lng).toBeCloseTo(-126.453);
	});

	it('returns an empty array for invalid or empty shapes', () => {
		expect(decodeRoutePolyline('')).toEqual([]);
		expect(decodeRoutePolyline(null)).toEqual([]);
		expect(decodeRoutePolyline(undefined)).toEqual([]);
		expect(decodeRoutePolyline('invalid')).toEqual([]);
	});
});

describe('calculateRouteProgress', () => {
	const route = [
		{ lat: 0, lng: 0 },
		{ lat: 0, lng: 0.01 },
		{ lat: 0, lng: 0.02 }
	];
	it('does not jump to a nearby return leg beyond the forward progress window', () => {
		const loopRoute = [
			...Array.from({ length: 11 }, (_, i) => ({
				lat: 0,
				lng: i * 0.001
			})),
			...Array.from({ length: 10 }, (_, i) => ({
				lat: 0.00005,
				lng: 0.009 - i * 0.001
			}))
		];

		const result = calculateRouteProgress(loopRoute, { lat: 0.00005, lng: 0.005 }, 0.5);

		expect(result).not.toBeNull();
		expect(result.progress).toBeLessThanOrEqual(10.5);
	});

	it('searches the full route on the first fix when previous progress is null', () => {
		const loopRoute = [
			...Array.from({ length: 11 }, (_, i) => ({
				lat: 0,
				lng: i * 0.001
			})),
			...Array.from({ length: 10 }, (_, i) => ({
				lat: 0.00005,
				lng: 0.009 - i * 0.001
			}))
		];

		const result = calculateRouteProgress(loopRoute, { lat: 0.00005, lng: 0.005 }, null);

		expect(result).not.toBeNull();
		expect(result.progress).toBeGreaterThan(10);
	});
	it('projects the GPS location onto the nearest route segment', () => {
		const result = calculateRouteProgress(route, {
			lat: 0.0001,
			lng: 0.005
		});

		expect(result).not.toBeNull();
		expect(result.progress).toBeCloseTo(0.5);
		expect(result.points).toHaveLength(2);
		expect(result.points[1].lat).toBeCloseTo(0);
		expect(result.points[1].lng).toBeCloseTo(0.005);
		expect(result.distanceMeters).toBeGreaterThan(10);
		expect(result.distanceMeters).toBeLessThan(12);
	});

	it('continues onto later route segments', () => {
		const result = calculateRouteProgress(route, {
			lat: 0,
			lng: 0.015
		});

		expect(result.progress).toBeCloseTo(1.5);
		expect(result.points).toHaveLength(3);
		expect(result.points[2].lng).toBeCloseTo(0.015);
	});

	it('does not move backwards from previous progress', () => {
		const result = calculateRouteProgress(route, { lat: 0, lng: 0.00595 }, 0.6);

		expect(result).not.toBeNull();
		expect(result.progress).toBeCloseTo(0.6);
		expect(result.points[1].lng).toBeCloseTo(0.006);
	});

	it('rejects locations too far from the route', () => {
		const result = calculateRouteProgress(route, { lat: 0.01, lng: 0.005 }, 0, 100);

		expect(result).toBeNull();
	});

	it('returns null for invalid route or GPS coordinates', () => {
		expect(calculateRouteProgress([], { lat: 0, lng: 0 })).toBeNull();
		expect(calculateRouteProgress([{ lat: 0, lng: 0 }], { lat: 0, lng: 0 })).toBeNull();
		expect(calculateRouteProgress(route, { lat: 95, lng: 0 })).toBeNull();
		expect(
			calculateRouteProgress(
				[
					{ lat: 0, lng: 0 },
					{ lat: 0, lng: Infinity }
				],
				{ lat: 0, lng: 0 }
			)
		).toBeNull();
	});
});

describe('isPlausibleGpsMovement', () => {
	it('accepts normal GPS movement', () => {
		expect(isPlausibleGpsMovement({ lat: 0, lng: 0 }, { lat: 0, lng: 0.0001 }, 1000)).toBe(true);
	});

	it('rejects an impossible GPS jump', () => {
		expect(isPlausibleGpsMovement({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, 1000)).toBe(false);
	});

	it('supports a custom speed limit for high-speed transit', () => {
		expect(isPlausibleGpsMovement({ lat: 0, lng: 0 }, { lat: 0, lng: 0.005 }, 1000, 600)).toBe(
			true
		);
	});

	it('rejects invalid elapsed time', () => {
		const previous = { lat: 0, lng: 0 };
		const current = { lat: 0, lng: 0.0001 };

		expect(isPlausibleGpsMovement(previous, current, 0)).toBe(false);
		expect(isPlausibleGpsMovement(previous, current, -1000)).toBe(false);
		expect(isPlausibleGpsMovement(previous, current, NaN)).toBe(false);
	});

	it('rejects invalid coordinates and speed limits', () => {
		expect(isPlausibleGpsMovement({ lat: 95, lng: 0 }, { lat: 0, lng: 0 }, 1000)).toBe(false);

		expect(isPlausibleGpsMovement({ lat: 0, lng: 0 }, { lat: 0, lng: 0.0001 }, 1000, 0)).toBe(
			false
		);
	});
});
