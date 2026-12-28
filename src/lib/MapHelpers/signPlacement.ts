import { project } from '$lib/routeLanes';
import {
	directionVector,
	dotRadius,
	HOLE_RADIUS,
	POINT_LENGTH,
	pointsDown,
	POLE_HEIGHT,
	SIGN_HEIGHT,
	signWidth
} from './stopSign';

/**
 * Keeps the stop signs of a crowded street apart. Where two would overlap, the one
 * behind gets a taller pole or the one in front a shorter one, and if that can't
 * work, the stop with fewer routes is drawn as a dot.
 */

export interface SignedStop {
	id: string;
	lat: number;
	lon: number;
	name: string;
	direction?: string | null;
	routeCount: number;
	/** What the label below it says, if there is room for one. */
	routesText: string;
	/** Anything but a bus stop: it gets a wider sign, and its name on the map. */
	isStation: boolean;
}

export interface SignPlacement {
	/** Pixels to add to the pole, or null for a dot instead of a sign. */
	rise: number | null;
	/** Top left of the stop's name, from its place on the map. */
	label: { x: number; y: number } | null;
	/** Whether the routes that stop here can be listed below it. */
	hasRoutesRoom: boolean;
}

/** For a stop with nothing around it. */
export const ROOMY: SignPlacement = { rise: 0, label: null, hasRoutesRoom: true };
/** For a stop without room for a sign. */
export const DOT: SignPlacement = { rise: null, label: null, hasRoutesRoom: false };

/** Closer than this there is room for signs; further out, every stop is a dot. */
export const SIGN_ZOOM = 16;
const NAME_ZOOM = 15;

const MAX_RISE = 26;
const MIN_RISE = -13;
/** A point at the bottom of the sign needs the pole to show below it. */
const MIN_RISE_POINTING_DOWN = -6;
/** Kept clear around the hole each pole stands in. */
const HOLE = HOLE_RADIUS + 0.5;
const OUTLINE = 2;
/** Two stops further apart than this can't touch, whatever their poles. */
const REACH_X = 44;
const REACH_Y = 80;
/** Of the grid that stops are looked up in. */
const CELL = 80;

const LABEL_HEIGHT = 16;
const LABEL_FONT_SIZE = 12;
/** As in StopMarker: how far below the stop its routes are listed, and how wide. */
const ROUTES_TOP = 8;
const ROUTES_MAX_WIDTH = 140;
/** One name does for the platforms of a station. */
const SAME_STATION = 260;

type Box = [left: number, top: number, right: number, bottom: number];

interface Spot {
	stop: SignedStop;
	x: number;
	y: number;
	near: number[];
}

const touch = (a: Box, b: Box, gap = 0) =>
	a[0] < b[2] + gap && a[2] > b[0] - gap && a[1] < b[3] + gap && a[3] > b[1] - gap;

/** By closeness to the normal height, shorter first. */
const RISES = Array.from({ length: MAX_RISE - MIN_RISE + 1 }, (_, i) => MIN_RISE + i).sort(
	(a, b) => Math.abs(a) - Math.abs(b) || a - b
);

/** The sign and its point, on a pole this much taller. */
function signBoxes({ stop, x, y }: Spot, rise: number): Box[] {
	const halfWidth = signWidth(stop.isStation) / 2;
	const bottom = y - POLE_HEIGHT - rise;
	const top = bottom - SIGN_HEIGHT;
	const boxes: Box[] = [
		[x - halfWidth - OUTLINE, top - OUTLINE, x + halfWidth + OUTLINE, bottom + OUTLINE]
	];
	const toward = directionVector(stop.direction);
	if (toward) {
		const isCorner = Math.abs(toward.x) > 0.1 && Math.abs(toward.y) > 0.1;
		const length = isCorner ? 2.6 : POINT_LENGTH;
		const span = (component: number, low: number, high: number): [number, number] => {
			if (component > 0.1) return [high, high + length];
			if (component < -0.1) return [low - length, low];
			return [(low + high) / 2 - 3, (low + high) / 2 + 3];
		};
		const [left, right] = span(toward.x, x - halfWidth, x + halfWidth);
		const [above, below] = span(toward.y, top, bottom);
		boxes.push([left - 1, above - 1, right + 1, below + 1]);
	}
	return boxes;
}

/** Finds the stops around a place without going through all of them. */
class SpotIndex {
	private readonly cells = new Map<string, number[]>();

	constructor(private readonly spots: Spot[]) {
		spots.forEach(({ x, y }, i) => {
			const key = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
			const cell = this.cells.get(key);
			if (cell) cell.push(i);
			else this.cells.set(key, [i]);
		});
	}

	/** The other stops less than this far to each side, and above and below. */
	near(i: number, reachX: number, reachY: number): number[] {
		const { x, y } = this.spots[i];
		const found: number[] = [];
		for (let c = Math.floor((x - reachX) / CELL); c <= Math.floor((x + reachX) / CELL); c++) {
			for (let r = Math.floor((y - reachY) / CELL); r <= Math.floor((y + reachY) / CELL); r++) {
				for (const j of this.cells.get(`${c},${r}`) ?? []) {
					const other = this.spots[j];
					if (j !== i && Math.abs(other.x - x) < reachX && Math.abs(other.y - y) < reachY) {
						found.push(j);
					}
				}
			}
		}
		return found;
	}
}

/** Stops that affect each other, directly or through others. */
function groups(spots: Spot[]): number[][] {
	const seen = new Set<number>();
	const found: number[][] = [];
	spots.forEach((_, start) => {
		if (seen.has(start)) return;
		const group = [start];
		seen.add(start);
		for (const i of group) {
			for (const j of spots[i].near) {
				if (seen.has(j)) continue;
				seen.add(j);
				group.push(j);
			}
		}
		found.push(group);
	});
	return found;
}

function placeGroup(spots: Spot[], group: number[], rises: Map<number, number | null>) {
	// Front to back, so a sign further up the map is the one to rise over the others.
	const order = [...group].sort(
		(a, b) => spots[b].y - spots[a].y || (spots[a].stop.id < spots[b].stop.id ? -1 : 1)
	);
	const placed = new Map<number, { rise: number; boxes: Box[] }>();
	const dots = new Set<number>();
	for (let next = 0; next < order.length; next++) {
		const i = order[next];
		if (dots.has(i)) continue;
		const fit = fitSign(spots, i, placed);
		if ('boxes' in fit) {
			placed.set(i, fit);
			continue;
		}
		const inTheWay = [i, ...fit.blockers];
		const busStops = inTheWay.filter((j) => !spots[j].stop.isStation);
		const dropped = (busStops.length > 0 ? busStops : [i]).reduce((least, j) => {
			const difference = spots[j].stop.routeCount - spots[least].stop.routeCount;
			return difference < 0 || (difference === 0 && spots[j].stop.id < spots[least].stop.id)
				? j
				: least;
		});
		dots.add(dropped);
		// The signs placed since then went around it, so they are placed again. Those
		// before it stay: going through a whole city again for each dot takes seconds.
		const start = order.indexOf(dropped);
		for (const j of order.slice(start, next)) placed.delete(j);
		next = start - 1;
	}
	for (const i of group) rises.set(i, placed.get(i)?.rise ?? null);
}

function fitSign(
	spots: Spot[],
	i: number,
	placed: Map<number, { rise: number; boxes: Box[] }>
): { rise: number; boxes: Box[] } | { blockers: Set<number> } {
	const spot = spots[i];
	const lowest = pointsDown(spot.stop.direction) ? MIN_RISE_POINTING_DOWN : MIN_RISE;
	const holes = spot.near.map(
		(j): Box => [spots[j].x - HOLE, spots[j].y - HOLE, spots[j].x + HOLE, spots[j].y + HOLE]
	);
	const blockers = new Set<number>();
	for (const rise of RISES) {
		if (rise < lowest) continue;
		const boxes = signBoxes(spot, rise);
		const hits = spot.near.filter((j) =>
			placed.get(j)?.boxes.some((other) => boxes.some((box) => touch(box, other)))
		);
		if (rise === 0) hits.forEach((j) => blockers.add(j));
		if (hits.length === 0 && !holes.some((hole) => boxes.some((box) => touch(box, hole)))) {
			return { rise, boxes };
		}
	}
	return { blockers };
}

/** Finds room beside or above each station for its name, and below each stop for its routes. */
function placeLabels(spots: Spot[], index: SpotIndex, rises: Map<number, number | null>) {
	const labels = new Map<number, { x: number; y: number }>();
	const withRoutes = new Set<number>();
	const boxesOf = (i: number): Box[] => {
		const { x, y, stop } = spots[i];
		const rise = rises.get(i) ?? null;
		if (rise !== null) {
			return [
				...signBoxes(spots[i], rise),
				[x - 4, y - POLE_HEIGHT - Math.max(rise, 0), x + 4, y + 4]
			];
		}
		const radius = dotRadius(stop.isStation) + 1;
		return [[x - radius, y - radius, x + radius, y + radius]];
	};
	/** What is drawn for the other stops within reach of a label this far to each side. */
	const boxesNear = (i: number, reach: number) =>
		index.near(i, reach + REACH_X, REACH_Y + LABEL_HEIGHT * 2).flatMap(boxesOf);
	const named: { name: string; x: number; y: number; box: Box }[] = [];
	spots.forEach(({ stop, x, y }, i) => {
		if (!stop.isStation) return;
		const isNamed = named.some(
			(other) =>
				other.name === stop.name && Math.abs(other.x - x) + Math.abs(other.y - y) < SAME_STATION
		);
		if (isNamed) return;

		const width = stop.name.length * 0.6 * LABEL_FONT_SIZE + 4;
		const own = boxesOf(i);
		const left = Math.min(...own.map((box) => box[0]));
		const right = Math.max(...own.map((box) => box[2]));
		const top = Math.min(...own.map((box) => box[1]));
		const middle = (own[0][1] + own[0][3]) / 2 - LABEL_HEIGHT / 2;
		const obstacles = boxesNear(i, width);
		const spotsToTry: [number, number][] = [
			[right + 3, middle],
			[left - 3 - width, middle],
			[x - width / 2, top - LABEL_HEIGHT - 1],
			[x - width / 2, y + 6]
		];
		for (const [labelX, labelY] of spotsToTry) {
			const box: Box = [labelX, labelY, labelX + width, labelY + LABEL_HEIGHT];
			if (obstacles.some((other) => touch(box, other, 3))) continue;
			if (named.some((other) => touch(box, other.box, 1))) continue;
			labels.set(i, { x: labelX - x, y: labelY - y });
			named.push({ name: stop.name, x, y, box });
			return;
		}
	});

	// The busiest stops first: their riders have the most to tell apart.
	const listed: Box[] = named.map(({ box }) => box);
	const order = spots
		.map((_, i) => i)
		.sort(
			(a, b) =>
				spots[b].stop.routeCount - spots[a].stop.routeCount ||
				(spots[a].stop.id < spots[b].stop.id ? -1 : 1)
		);
	for (const i of order) {
		const { stop, x, y } = spots[i];
		if (!stop.routesText) continue;
		const textWidth = stop.routesText.length * 0.6 * LABEL_FONT_SIZE;
		const halfWidth = Math.min(textWidth, ROUTES_MAX_WIDTH) / 2;
		const top = y + ROUTES_TOP;
		const lines = Math.ceil(textWidth / ROUTES_MAX_WIDTH);
		const box: Box = [x - halfWidth, top, x + halfWidth, top + lines * LABEL_HEIGHT];
		const obstacles = boxesNear(i, halfWidth);
		if ([...obstacles, ...listed].some((other) => touch(box, other))) continue;
		withRoutes.add(i);
		listed.push(box);
	}
	return { labels, withRoutes };
}

/**
 * @param zoom - at which the world is 256 * 2^zoom pixels wide
 * @returns every stop's placement, by id
 */
export function placeSigns(stops: SignedStop[], zoom: number): Map<string, SignPlacement> {
	const scale = 2 ** zoom;
	const spots: Spot[] = stops.map((stop) => {
		const { x, y } = project({ lat: stop.lat, lng: stop.lon });
		return { stop, x: x * scale, y: y * scale, near: [] };
	});
	const index = new SpotIndex(spots);
	const rises = new Map<number, number | null>();
	if (zoom >= SIGN_ZOOM) {
		spots.forEach((spot, i) => (spot.near = index.near(i, REACH_X, REACH_Y)));
		for (const group of groups(spots)) placeGroup(spots, group, rises);
	}
	const room = zoom >= NAME_ZOOM ? placeLabels(spots, index, rises) : null;
	return new Map(
		spots.map(({ stop }, i) => [
			stop.id,
			{
				rise: rises.get(i) ?? null,
				label: room?.labels.get(i) ?? null,
				hasRoutesRoom: room?.withRoutes.has(i) ?? false
			}
		])
	);
}
