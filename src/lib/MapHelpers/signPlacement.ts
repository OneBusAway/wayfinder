import { directionVector, POLE_HEIGHT, SIGN_HEIGHT, signWidth } from './stopSign';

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

/** Closer than this there is room for signs; further out, every stop is a dot. */
export const SIGN_ZOOM = 16;
const NAME_ZOOM = 15;

const MAX_RISE = 26;
const MIN_RISE = -13;
/** A point at the bottom of the sign needs the pole to show below it. */
const MIN_RISE_POINTING_DOWN = -6;
/** Around the hole each pole stands in. */
const HOLE = 3.6;
const OUTLINE = 2;
/** Two stops further apart than this can't touch, whatever their poles. */
const REACH_X = 44;
const REACH_Y = 80;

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

function project(stop: SignedStop, zoom: number) {
	const world = 256 * 2 ** zoom;
	const sin = Math.sin((stop.lat * Math.PI) / 180);
	return {
		x: ((stop.lon + 180) / 360) * world,
		y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world
	};
}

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
		const length = isCorner ? 2.6 : 6.5;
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

/** Fills in which stops are close enough to matter to each other. */
function findNeighbors(spots: Spot[]) {
	const cells = new Map<string, number[]>();
	const cellOf = ({ x, y }: Spot) => [Math.floor(x / REACH_Y), Math.floor(y / REACH_Y)];
	spots.forEach((spot, i) => {
		const key = cellOf(spot).join();
		cells.set(key, [...(cells.get(key) ?? []), i]);
	});
	spots.forEach((spot, i) => {
		const [column, row] = cellOf(spot);
		for (let c = column - 1; c <= column + 1; c++) {
			for (let r = row - 1; r <= row + 1; r++) {
				for (const j of cells.get(`${c},${r}`) ?? []) {
					if (j === i) continue;
					const other = spots[j];
					if (Math.abs(other.x - spot.x) < REACH_X && Math.abs(other.y - spot.y) < REACH_Y) {
						spot.near.push(j);
					}
				}
			}
		}
	});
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
	const dots = new Set<number>();
	for (;;) {
		const placed = new Map<number, { rise: number; boxes: Box[] }>();
		let dropped: number | null = null;
		for (const i of order) {
			if (dots.has(i)) continue;
			const fit = fitSign(spots, i, placed);
			if ('boxes' in fit) {
				placed.set(i, fit);
				continue;
			}
			const inTheWay = [i, ...fit.blockers];
			const busStops = inTheWay.filter((j) => !spots[j].stop.isStation);
			dropped = (busStops.length > 0 ? busStops : [i]).reduce((least, j) => {
				const difference = spots[j].stop.routeCount - spots[least].stop.routeCount;
				return difference < 0 || (difference === 0 && spots[j].stop.id < spots[least].stop.id)
					? j
					: least;
			});
			break;
		}
		if (dropped === null) {
			for (const i of group) rises.set(i, placed.get(i)?.rise ?? null);
			return;
		}
		dots.add(dropped);
	}
}

function fitSign(
	spots: Spot[],
	i: number,
	placed: Map<number, { rise: number; boxes: Box[] }>
): { rise: number; boxes: Box[] } | { blockers: Set<number> } {
	const spot = spots[i];
	const lowest = directionVector(spot.stop.direction)?.y === 1 ? MIN_RISE_POINTING_DOWN : MIN_RISE;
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
function placeLabels(spots: Spot[], rises: Map<number, number | null>) {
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
		const radius = stop.isStation ? 7 : 5;
		return [[x - radius, y - radius, x + radius, y + radius]];
	};
	/** What is drawn for the other stops within reach of a label this far to each side. */
	const boxesNear = (i: number, reach: number) =>
		spots.flatMap((other, j) =>
			j !== i &&
			Math.abs(other.x - spots[i].x) < reach + REACH_X &&
			Math.abs(other.y - spots[i].y) < REACH_Y + LABEL_HEIGHT * 2
				? boxesOf(j)
				: []
		);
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
	const spots: Spot[] = stops.map((stop) => ({ stop, ...project(stop, zoom), near: [] }));
	const rises = new Map<number, number | null>();
	if (zoom >= SIGN_ZOOM) {
		findNeighbors(spots);
		for (const group of groups(spots)) placeGroup(spots, group, rises);
	}
	const room = zoom >= NAME_ZOOM ? placeLabels(spots, rises) : null;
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
