import { describe, expect, it } from 'vitest';
import { placeSigns, SIGN_ZOOM, type SignedStop } from '$lib/MapHelpers/signPlacement';
import { directionVector, POLE_HEIGHT, SIGN_HEIGHT, signWidth } from '$lib/MapHelpers/stopSign';

const ZOOM = 17;
const LAT = 47.6;
const PIXELS_PER_DEGREE = (256 * 2 ** ZOOM) / 360;
const PIXELS_PER_DEGREE_LAT = PIXELS_PER_DEGREE / Math.cos((LAT * Math.PI) / 180);

/** A stop this many pixels right of and below the first. */
function stopAt(id: string, x: number, y: number, rest: Partial<SignedStop> = {}): SignedStop {
	return {
		id,
		lat: LAT - y / PIXELS_PER_DEGREE_LAT,
		lon: -122.3 + x / PIXELS_PER_DEGREE,
		name: `Stop ${id}`,
		direction: null,
		routeCount: 1,
		routesText: '',
		isStation: false,
		...rest
	};
}

function expectApart(a: [number, number, number, boolean], b: [number, number, number, boolean]) {
	const box = ([x, y, rise, isStation]: typeof a) => {
		const bottom = y - POLE_HEIGHT - rise;
		const half = signWidth(isStation) / 2;
		return { left: x - half, right: x + half, top: bottom - SIGN_HEIGHT, bottom };
	};
	const [one, two] = [box(a), box(b)];
	expect(
		one.right <= two.left || two.right <= one.left || one.bottom <= two.top || two.bottom <= one.top
	).toBe(true);
}

describe('placeSigns', () => {
	it('gives stops with room around them signs of the same height', () => {
		const placements = placeSigns([stopAt('a', 0, 0), stopAt('b', 100, 0)], ZOOM);
		expect(placements.get('a')).toMatchObject({ rise: 0, label: null });
		expect(placements.get('b')).toMatchObject({ rise: 0, label: null });
	});

	it('raises or lowers a sign that would cover its neighbor', () => {
		const placements = placeSigns([stopAt('front', 0, 8), stopAt('back', 6, 0)], ZOOM);
		const front = placements.get('front')!.rise!;
		const back = placements.get('back')!.rise!;
		expect(front === 0 && back === 0).toBe(false);
		expectApart([0, 8, front, false], [6, 0, back, false]);
	});

	it('draws the least served stop as a dot when there is no room for them all', () => {
		const stops = [3, 5, 2, 9, 4].map((routeCount, i) =>
			stopAt(`${routeCount} routes`, i * 3, i * 2, { routeCount })
		);
		const placements = placeSigns(stops, ZOOM);
		expect(placements.get('2 routes')!.rise).toBeNull();
		expect(placements.get('9 routes')!.rise).not.toBeNull();
	});

	it('keeps a station over a bus stop with more routes', () => {
		const stops = [0, 1, 2, 3].map((i) => stopAt(`bus ${i}`, i * 2, i, { routeCount: 20 }));
		const placements = placeSigns([...stops, stopAt('rail', 3, 2, { isStation: true })], ZOOM);
		expect(placements.get('rail')!.rise).not.toBeNull();
	});

	it('has the same answer whatever order the stops come in', () => {
		const stops = Array.from({ length: 12 }, (_, i) =>
			stopAt(`${i}`, (i * 17) % 40, (i * 11) % 30, { routeCount: i % 4, direction: 'NE' })
		);
		const byId = (list: SignedStop[]) => [...placeSigns(list, ZOOM)].sort();
		expect(byId([...stops].reverse())).toEqual(byId(stops));
	});

	it('draws dots when zoomed out', () => {
		const placements = placeSigns([stopAt('a', 0, 0)], SIGN_ZOOM - 1);
		expect(placements.get('a')!.rise).toBeNull();
	});

	it('names a station once, however many platforms it has', () => {
		const platform = { isStation: true, name: 'Westlake' };
		const placements = placeSigns(
			[stopAt('north', 0, 0, platform), stopAt('south', 60, 0, platform)],
			ZOOM
		);
		expect([...placements.values()].filter(({ label }) => label)).toHaveLength(1);
	});

	it('lists the routes of the busier of two stops too close for both', () => {
		const placements = placeSigns(
			[
				stopAt('quiet', 0, 0, { routesText: '1, 2', routeCount: 2 }),
				stopAt('busy', 40, 0, { routesText: '3, 4, 5 +6', routeCount: 9 }),
				stopAt('apart', 300, 0, { routesText: '7' })
			],
			ZOOM
		);
		const listed = [...placements].filter(([, { hasRoutesRoom }]) => hasRoutesRoom);
		expect(listed.map(([id]) => id)).toEqual(['busy', 'apart']);
	});

	it('leaves out a name with nowhere to go', () => {
		const crowd = Array.from({ length: 80 }, (_, i) =>
			stopAt(`${i}`, ((i % 10) - 5) * 30, (Math.floor(i / 10) - 4) * 30)
		);
		const station = stopAt('rail', 0, 0, { isStation: true, name: 'International District' });
		expect(placeSigns([...crowd, station], ZOOM).get('rail')!.label).toBeNull();
	});
});

describe('directionVector', () => {
	it.each([
		['N', 0, -1],
		['e', 1, 0],
		['S', 0, 1]
	])('points %s', (direction, x, y) => {
		expect(directionVector(direction)!.x).toBeCloseTo(x);
		expect(directionVector(direction)!.y).toBeCloseTo(y);
	});

	it.each([null, undefined, '', 'UNKNOWN'])('has no answer for %s', (direction) => {
		expect(directionVector(direction)).toBeNull();
	});
});
