import { describe, expect, it } from 'vitest';
import {
	hasChevrons,
	lanePath,
	lanesNeedRedraw,
	laneStyle,
	layOutLanes,
	type Lane,
	type LatLng
} from '$lib/routeLanes';

const ORIGIN = { lat: 47.6, lng: -122.33 };
const METERS_PER_DEGREE = 111_320;

/** A place so many meters east and north of downtown Seattle. */
const at = (east: number, north: number): LatLng => ({
	lat: ORIGIN.lat + north / METERS_PER_DEGREE,
	lng: ORIGIN.lng + east / (METERS_PER_DEGREE * Math.cos((ORIGIN.lat * Math.PI) / 180))
});
const eastward = [at(0, 0), at(1000, 0)];
const westward = [at(1000, 0), at(0, 0)];

function layOut(...paths: LatLng[][]): Lane[] {
	const lanes = layOutLanes(paths.map((path, i) => ({ id: `r${i}`, paths: [path] })));
	return paths.map((_, i) => lanes.get(`r${i}`)![0]);
}

/**
 * How far north a line runs of the street through ORIGIN, in pixels, at a place along
 * it. With the default spacing of a pixel, that is also in lanes.
 */
function lanesNorth(lane: Lane, east: number, spacing = 1): number {
	const zoom = 16;
	const target = at(east, 0).lng;
	const drawn = lanePath(lane, spacing, zoom);
	const nearest = drawn.reduce((a, b) =>
		Math.abs(a.lng - target) < Math.abs(b.lng - target) ? a : b
	);
	const metersPerPixel = (40_075_017 * Math.cos((ORIGIN.lat * Math.PI) / 180)) / (256 * 2 ** zoom);
	return ((nearest.lat - ORIGIN.lat) * METERS_PER_DEGREE) / metersPerPixel;
}

describe('layOutLanes', () => {
	it('leaves a route with its streets to itself exactly where it is', () => {
		const [lane] = layOut(eastward);
		expect(lanePath(lane, 8, 16)).toBe(eastward);
	});

	it('spreads routes evenly across the street they share', () => {
		const lanes = layOut(eastward, eastward, eastward);
		const north = lanes.map((lane) => lanesNorth(lane, 500));
		expect(north[0]).toBeCloseTo(1, 1);
		expect(north[1]).toBeCloseTo(0, 1);
		expect(north[2]).toBeCloseTo(-1, 1);
	});

	it('keeps routes that run opposite ways on opposite sides', () => {
		const north = layOut(eastward, westward).map((lane) => lanesNorth(lane, 500));
		expect(north[0]).toBeCloseTo(0.5, 1);
		expect(north[1]).toBeCloseTo(-0.5, 1);
	});

	it('keeps the rest on their sides of the street when the first route turns off it', () => {
		const turningOff = [at(0, 0), at(500, 0), at(500, 500)];
		const [, west, east] = layOut(turningOff, westward, eastward);
		expect(lanesNorth(west, 250)).toBeGreaterThan(lanesNorth(east, 250));
		expect(lanesNorth(west, 800)).toBeCloseTo(0.5, 1);
		expect(lanesNorth(east, 800)).toBeCloseTo(-0.5, 1);
	});

	it('counts streets traced a little apart as one, and further apart as two', () => {
		const beside = (meters: number) => [at(0, meters), at(1000, meters)];
		expect(layOut(eastward, beside(12))[0].points).not.toBeNull();
		expect(layOut(eastward, beside(40))[0].points).toBeNull();
	});

	it('keeps lanes apart however far apart, and whichever way round, the routes were traced', () => {
		const beside = (meters: number) => [at(0, meters), at(1000, meters)];
		for (const meters of [-18, -12, -5, 5, 12, 18]) {
			for (const other of [beside(meters), beside(meters).reverse()]) {
				const north = layOut(eastward, other).map((lane) => lanesNorth(lane, 500, 8));
				expect(north[0] - north[1]).toBeCloseTo(8, 1);
			}
		}
	});

	it('gives a route one lane when its two ways are traced down either side of the street', () => {
		const lanes = layOutLanes([
			{ id: 'both ways', paths: [eastward, [at(1000, 15), at(0, 15)]] },
			{ id: 'other', paths: [eastward] }
		]);
		const [out, back] = lanes.get('both ways')!.map((lane) => lanesNorth(lane, 500, 8));
		expect(back).toBeCloseTo(out, 1);
		expect(out - lanesNorth(lanes.get('other')![0], 500, 8)).toBeCloseTo(8, 1);
	});

	it('keeps the way back in its lane right up to where it starts', () => {
		const lanes = layOutLanes([
			{ id: 'other', paths: [eastward] },
			{ id: 'both ways', paths: [eastward, [at(1000, 15), at(0, 15)]] }
		]);
		const other = lanesNorth(lanes.get('other')![0], 1000, 8);
		for (const lane of lanes.get('both ways')!) {
			expect(other - lanesNorth(lane, 1000, 8)).toBeCloseTo(8, 1);
		}
	});

	it('keeps a line that doubles back in its lane all the way through the turn', () => {
		const doublesBack = [at(0, 0), at(1000, 0), at(0, 0)];
		const [turning, other] = layOut(doublesBack, [at(0, 12), at(1000, 12)]);
		const edge = lanesNorth(other, 500, 8);
		const metersPerPixel = (40_075_017 * Math.cos((ORIGIN.lat * Math.PI) / 180)) / (256 * 2 ** 16);
		for (const { lat } of lanePath(turning, 8, 16)) {
			const north = ((lat - ORIGIN.lat) * METERS_PER_DEGREE) / metersPerPixel;
			expect(north - edge).toBeCloseTo(8, 1);
		}
	});

	it('turns within its lane where it does not double back quite along itself', () => {
		const doublesBack = [at(0, 0), at(1000, 0), at(0, 5)];
		const [turning, other] = layOut(doublesBack, [at(0, 12), at(1000, 12)]);
		expect(lanesNorth(turning, 1000, 8) - lanesNorth(other, 1000, 8)).toBeCloseTo(8, 0);
		const end = Math.max(...lanePath(turning, 8, 16).map(({ lng }) => lng));
		expect((end - ORIGIN.lng) / (at(1000, 0).lng - ORIGIN.lng)).toBeCloseTo(1, 3);
	});

	it('keeps its lane up to a turn back down the other side of the street', () => {
		const turnsBack = [at(0, 0), at(1000, 0), at(1000, 15), at(0, 15)];
		const [turning, other] = layOut(turnsBack, eastward);
		const street = lanesNorth(other, 500, 8);
		const drawn = lanePath(turning, 8, 16);
		const metersPerPixel = (40_075_017 * Math.cos((ORIGIN.lat * Math.PI) / 180)) / (256 * 2 ** 16);
		// All but the two corners of the turn itself.
		const straights = drawn.filter(({ lng }) => lng < at(985, 0).lng);
		expect(straights.length).toBeGreaterThan(90);
		for (const { lat } of straights) {
			const north = ((lat - ORIGIN.lat) * METERS_PER_DEGREE) / metersPerPixel;
			expect(north - street).toBeCloseTo(8, 1);
		}
	});

	it('keeps its lane through a small step back just before a corner', () => {
		const stepsBack = [at(0, 0), at(485, 0), at(483, 0), at(500, 0), at(500, 500)];
		const [stepping] = layOut(stepsBack, [at(0, 0), at(500, 0), at(500, 500)]);
		expect(lanesNorth(stepping, 485, 8)).toBeCloseTo(4, 1);
		expect(lanesNorth(stepping, 483, 8)).toBeCloseTo(4, 1);
	});

	it('stays on the street past a jog in it', () => {
		const jog = [at(0, 0), at(500, 0), at(500, 15), at(1000, 15)];
		for (const other of [jog, [...jog].reverse()]) {
			for (const { points, toMiddle } of layOut(jog, other)) {
				expect(points).not.toBeNull();
				for (const distance of toMiddle) expect(distance).toBeCloseTo(0, 9);
			}
		}
	});

	it('leaves a line with an impossibly long segment as it is, and lays out the rest', () => {
		const corrupt = [at(0, 0), at(1000, 0), { lat: 0, lng: 0 }];
		const [broken, ...rest] = layOut(corrupt, eastward, eastward);
		expect(lanePath(broken, 8, 16)).toBe(corrupt);
		const north = rest.map((lane) => lanesNorth(lane, 500));
		expect(north[0] - north[1]).toBeCloseTo(1, 1);
	});

	it('ignores a street that only crosses', () => {
		const crossing = [at(500, -500), at(500, 500)];
		for (const lane of layOut(eastward, crossing)) expect(lane.points).toBeNull();
	});

	it('moves over where the sharing starts, gradually', () => {
		const joining = [at(500, 500), at(500, 0), at(1000, 0)];
		const [lane] = layOut(eastward, joining);
		expect(lanesNorth(lane, 300)).toBeCloseTo(0, 1);
		expect(lanesNorth(lane, 800)).toBeCloseTo(0.5, 1);
		const steps = lane.offsets.slice(1).map((offset, i) => Math.abs(offset - lane.offsets[i]));
		expect(Math.max(...steps)).toBeLessThan(0.25);
	});

	it('gives a route one lane however many lines it is drawn from', () => {
		const lanes = layOutLanes([
			{ id: 'both ways', paths: [eastward, westward] },
			{ id: 'other', paths: [eastward] }
		]);
		const [out, back] = lanes.get('both ways')!;
		expect(lanesNorth(out, 500)).toBeCloseTo(0.5, 1);
		expect(lanesNorth(back, 500)).toBeCloseTo(0.5, 1);
		expect(lanesNorth(lanes.get('other')![0], 500)).toBeCloseTo(-0.5, 1);
	});

	it('keeps a route that comes back down the same street in its lane', () => {
		const outAndBack = [at(0, 0), at(1000, 0), at(0, 0)];
		const [lane, other] = layOut(outAndBack, eastward);
		const zoom = 16;
		const drawn = lanePath(lane, 1, zoom);
		const quarter = Math.floor(drawn.length / 4);
		expect(drawn[quarter].lat).toBeCloseTo(drawn[drawn.length - 1 - quarter].lat, 7);
		expect(lanesNorth(other, 500)).toBeCloseTo(-0.5, 1);
	});

	it('stays close to the street around a hairpin', () => {
		const hairpin = [at(0, 0), at(500, 0), at(0, 1)];
		for (const lane of layOut(hairpin, eastward)) {
			for (const { lat, lng } of lanePath(lane, 8, 16)) {
				expect(Math.abs(lat - ORIGIN.lat) * METERS_PER_DEGREE).toBeLessThan(40);
				expect(Number.isFinite(lng)).toBe(true);
			}
		}
	});

	it('copes with lines of one place, and with none', () => {
		const still = [at(0, 0), at(0, 0)];
		expect(layOut(still, eastward)[0].points).toBeNull();
		expect(layOutLanes([{ id: 'r', paths: [[]] }]).get('r')?.[0].path).toEqual([]);
		expect(layOutLanes([]).size).toBe(0);
	});
});

describe('lane style', () => {
	it('keeps neighbors from covering each other until the map is zoomed out', () => {
		for (const zoom of [13, 14, 15, 16, 18]) {
			const { weight, spacing } = laneStyle(zoom);
			expect(spacing).toBeGreaterThan(weight);
		}
	});

	it('shrinks to one bundle, no wider than a street sign, at city zooms', () => {
		const { weight, spacing } = laneStyle(12);
		expect(6 * spacing + weight).toBeLessThanOrEqual(12);
		expect(hasChevrons(weight)).toBe(false);
	});

	it('redraws once the lanes have visibly spread or closed up', () => {
		expect(lanesNeedRedraw(null, 15)).toBe(true);
		expect(lanesNeedRedraw(15, 15.1)).toBe(false);
		expect(lanesNeedRedraw(15, 15.3)).toBe(true);
		expect(lanesNeedRedraw(15, 14.99)).toBe(true);
	});
});
