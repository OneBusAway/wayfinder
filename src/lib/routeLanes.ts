import { darkenColor, contrastRatio } from '$lib/colorUtils.js';

/**
 * Spreads routes that share a street across it, side by side, instead of drawing
 * them one on top of the other, where only the last one drawn shows. Follows
 * RouteLaneLayout in the iOS app.
 *
 * Each route gets a lane at every point along it: 0, the middle of its street, or a
 * signed number of lane widths to one side where other routes share the street.
 * Lanes are counted in widths, not distances, because the lines they keep apart are
 * as wide in pixels at every zoom. `lanePath` turns them into places on the map for
 * the zoom it is at.
 *
 * Two routes share a street where they run close together and nearly parallel, in
 * either direction. Streets that only cross don't count.
 */

export interface LatLng {
	lat: number;
	lng: number;
}

/** A place in Web Mercator pixels at zoom 0, where the world is 256 across. */
interface Point {
	x: number;
	y: number;
}

/** One line of a route, ready to offset. */
export interface Lane {
	path: LatLng[];
	/** The line cut into short pieces, or null where it has its streets to itself. */
	points: Point[] | null;
	/** At each point, in lane widths. Positive is to the right of travel. */
	offsets: number[];
}

/** How the lines of a stop's routes are drawn, in pixels. */
export interface LaneStyle {
	weight: number;
	/** Between the middles of neighboring lanes. */
	spacing: number;
}

const WORLD_SIZE = 256;
const EARTH_CIRCUMFERENCE_METERS = 40_075_017;
/** At the equator. The zooms here are for a world 256 pixels wide at zoom 0. */
export const METERS_PER_PIXEL_AT_ZOOM_0 = EARTH_CIRCUMFERENCE_METERS / WORLD_SIZE;

/**
 * Agencies trace one street through different points, and some down either side of
 * it. Further apart than this is a different street.
 */
const SHARING_DISTANCE_METERS = 20;
/** How far from parallel two lines can run and still share the street. */
const MIN_ALIGNMENT = Math.cos((25 * Math.PI) / 180);
/** Long segments are cut up, so a line moves over where the sharing starts. */
const SAMPLE_SPACING_METERS = 20;
/** A change of lane is spread over this far either side, rather than a sharp jog. */
const EASING_METERS = 40;

/** A line's casing is this much wider than the line. */
export const LANE_CASING_EXTRA = 2;
/** A thinner line has no room for a chevron. */
const MIN_CHEVRON_WEIGHT = 6;
/** The opened route, over the others. */
export const OPENED_EXTRA_WEIGHT = 3;
export const FADED_OPACITY = 0.32;

/** An open chevron pointing along +x and centered on the line, in pixels. */
export const CHEVRON: readonly (readonly [number, number])[] = [
	[-2.2, -3.2],
	[1.6, 0],
	[-2.2, 3.2]
];
export const CHEVRON_STROKE = 2;
export const CHEVRON_SPACING = 100;

export function hasChevrons(weight: number): boolean {
	return weight >= MIN_CHEVRON_WEIGHT;
}

/** White reads on every route color but the palest. */
export function chevronColor(lineColor: string): string {
	return contrastRatio(lineColor, '#ffffff') < 3 ? '#1c1c1e' : '#ffffff';
}

/** Darker than the line, so it keeps an edge over a light or a dark basemap. */
export function laneCasingColor(lineColor: string): string {
	return darkenColor(lineColor, 0.3);
}

/**
 * Full lanes would cover whole neighborhoods once the map is zoomed out, so they
 * narrow there, and end up as a single tight bundle.
 */
export function laneStyle(zoom: number): LaneStyle {
	if (zoom >= 15) return { weight: 6, spacing: 8 };
	if (zoom >= 13) return { weight: 4, spacing: 5 };
	return { weight: 3, spacing: 1.5 };
}

/**
 * Whether lanes drawn for one zoom need drawing again at another. Within a quarter
 * of a level they are still about a line's width apart.
 */
export function lanesNeedRedraw(drawnAt: number | null, zoom: number): boolean {
	return (
		drawnAt === null ||
		Math.abs(zoom - drawnAt) >= 0.25 ||
		laneStyle(zoom).weight !== laneStyle(drawnAt).weight
	);
}

/**
 * @param routes - each route's lines. Where routes share a street they take slots in
 *   this order, so it must not change while they are on the map.
 * @returns each route's lines in the same order, with their lanes
 */
export function layOutLanes(routes: readonly { id: string; paths: LatLng[][] }[]) {
	const start = routes.flatMap((route) => route.paths.flat()).at(0);
	// One scale for all: a stop's routes span little enough that it barely changes.
	const perMeter = 1 / (METERS_PER_PIXEL_AT_ZOOM_0 * Math.cos(((start?.lat ?? 0) * Math.PI) / 180));

	const index = new SegmentIndex(SHARING_DISTANCE_METERS * perMeter);
	const sampled = routes.map((route) =>
		route.paths.map((path) => resample(path.map(project), SAMPLE_SPACING_METERS * perMeter))
	);
	sampled.forEach((lines, route) => lines.forEach((points) => index.add(route, points)));

	const sharers = sampled.map((lines) =>
		lines.map((points) => points.map((_, at) => sharersAt(points, at, index)))
	);
	const facings = facingsOf(sharers);

	return new Map(
		routes.map((route, routeIndex) => [
			route.id,
			route.paths.map((path, i): Lane => {
				const points = sampled[routeIndex][i];
				const offsets = sharers[routeIndex][i].map((here) => offsetOf(routeIndex, here, facings));
				if (offsets.every((offset) => offset === 0)) return { path, points: null, offsets: [] };
				return { path, points, offsets: ease(points, offsets, EASING_METERS * perMeter) };
			})
		])
	);
}

/**
 * The line at a zoom, as `getScaleZoom` gives it, off the middle of the street wherever it shares it.
 */
export function lanePath(lane: Lane, spacing: number, zoom: number): LatLng[] {
	const { path, points, offsets } = lane;
	if (!points) return path;
	const laneWidth = spacing / 2 ** zoom;
	return points.map((point, i) => {
		const normal = normalAt(points, i);
		const distance = offsets[i] * laneWidth;
		return unproject({ x: point.x + normal.x * distance, y: point.y + normal.y * distance });
	});
}

interface Segment {
	route: number;
	/** Counts up through all the segments, along each line in turn. */
	order: number;
	start: Point;
	end: Point;
	direction: Point;
}

/** The routes on the street at a point, the line's own among them. */
type Sharers = Map<number, { order: number; sameWay: boolean }>;

function sharersAt(points: Point[], at: number, index: SegmentIndex): Sharers {
	// Into and out of the point, not their average: at a corner, that runs
	// diagonally, along neither street.
	const directions = directionsAt(points, at);
	// For each route on this street, the first of its segments here, with whether it
	// runs the same way as this line. The first, because a route that comes back
	// down the street it went out on must stay in one lane both ways.
	const sharers: Sharers = new Map();
	for (const segment of index.near(points[at])) {
		const known = sharers.get(segment.route);
		if (known && known.order <= segment.order) continue;
		const alignment = directions
			.map((direction) => dot(direction, segment.direction))
			.find((value) => Math.abs(value) >= MIN_ALIGNMENT);
		if (alignment === undefined) continue;
		sharers.set(segment.route, { order: segment.order, sameWay: alignment > 0 });
	}
	return sharers;
}

/**
 * Whether each route mostly runs along with the ones before it (1) or against them
 * (-1). Slots are counted from the first route on a street, so when that one turns
 * off, this keeps the next from counting them from the other side.
 */
function facingsOf(sharers: Sharers[][][]): number[] {
	const facings: number[] = [];
	sharers.forEach((lines, route) => {
		let votes = 0;
		for (const here of lines.flat()) {
			const own = here.get(route);
			if (!own) continue;
			for (const [other, { sameWay }] of here) {
				if (other < route) votes += sameWay === own.sameWay ? facings[other] : -facings[other];
			}
		}
		facings.push(votes < 0 ? -1 : 1);
	});
	return facings;
}

function offsetOf(route: number, sharers: Sharers, facings: number[]): number {
	if (sharers.size < 2) return 0;

	const sharing = [...sharers.keys()].sort((a, b) => a - b);
	const centered = sharing.indexOf(route) - (sharing.length - 1) / 2;
	// Slots count from the first route's side of the street. Otherwise two routes
	// running opposite ways would each move to their own right, onto the same side.
	const side = sharers.get(sharing[0])?.sameWay ? 1 : -1;
	return centered * side * facings[sharing[0]];
}

/** Averages each offset with those around it, weighted by how much line they cover. */
function ease(points: Point[], offsets: number[], reach: number): number[] {
	const along = [0];
	for (let i = 1; i < points.length; i++) {
		along.push(along[i - 1] + distance(points[i - 1], points[i]));
	}
	const covers = points.map(
		(_, i) => (along[Math.min(i + 1, points.length - 1)] - along[Math.max(i - 1, 0)]) / 2
	);
	let first = 0;
	return points.map((_, i) => {
		while (along[i] - along[first] > reach) first++;
		let total = 0;
		let weight = 0;
		for (let j = first; j < points.length && along[j] - along[i] <= reach; j++) {
			total += offsets[j] * covers[j];
			weight += covers[j];
		}
		return total / weight;
	});
}

/**
 * Which way, and how far, one lane width moves a point: to the right of travel, and
 * further at a corner so the line keeps its distance from the one beside it.
 */
function normalAt(points: Point[], at: number): Point {
	const [incoming, outgoing] = directionsAt(points, at).map(({ x, y }) => ({ x: -y, y: x }));
	if (!outgoing) return incoming;
	const sum = { x: incoming.x + outgoing.x, y: incoming.y + outgoing.y };
	const length = Math.hypot(sum.x, sum.y);
	if (length < 1e-6) return incoming;
	const bisector = { x: sum.x / length, y: sum.y / length };
	// Capped, so a hairpin doesn't throw the point off into the distance.
	const alignment = Math.max(dot(bisector, incoming), 0.5);
	return { x: bisector.x / alignment, y: bisector.y / alignment };
}

/** The directions into and out of a point: just one at either end of the line. */
function directionsAt(points: Point[], at: number): Point[] {
	const directions = [];
	if (at > 0) directions.push(directionOf(points[at - 1], points[at]));
	if (at < points.length - 1) directions.push(directionOf(points[at], points[at + 1]));
	return directions;
}

function directionOf(start: Point, end: Point): Point {
	const length = distance(start, end);
	return { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
}

/** Drops repeated points, and cuts longer segments into pieces of at most `spacing`. */
function resample(points: Point[], spacing: number): Point[] {
	const resampled = points.slice(0, 1);
	for (const point of points.slice(1)) {
		const previous = resampled[resampled.length - 1];
		const length = distance(previous, point);
		if (length === 0) continue;
		const pieces = Math.ceil(length / spacing);
		for (let piece = 1; piece < pieces; piece++) {
			const fraction = piece / pieces;
			resampled.push({
				x: previous.x + (point.x - previous.x) * fraction,
				y: previous.y + (point.y - previous.y) * fraction
			});
		}
		resampled.push(point);
	}
	return resampled;
}

function dot(a: Point, b: Point): number {
	return a.x * b.x + a.y * b.y;
}

function distance(a: Point, b: Point): number {
	return Math.hypot(b.x - a.x, b.y - a.y);
}

function distanceToSegment(point: Point, { start, end, direction }: Segment): number {
	const along = dot({ x: point.x - start.x, y: point.y - start.y }, direction);
	const clamped = Math.max(0, Math.min(distance(start, end), along));
	return Math.hypot(
		point.x - (start.x + direction.x * clamped),
		point.y - (start.y + direction.y * clamped)
	);
}

function project({ lat, lng }: LatLng): Point {
	const sin = Math.sin((lat * Math.PI) / 180);
	return {
		x: ((lng + 180) / 360) * WORLD_SIZE,
		y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * WORLD_SIZE
	};
}

function unproject({ x, y }: Point): LatLng {
	const mercator = Math.PI * (1 - (2 * y) / WORLD_SIZE);
	return {
		lat: (Math.atan(Math.sinh(mercator)) * 180) / Math.PI,
		lng: (x / WORLD_SIZE) * 360 - 180
	};
}

/** Finds the lines near a point without measuring every segment of every route. */
class SegmentIndex {
	#cells = new Map<string, Segment[]>();
	#count = 0;

	/** @param reach - how near `near` is, and the size of the cells it looks in */
	constructor(private readonly reach: number) {}

	add(route: number, points: Point[]) {
		for (let i = 1; i < points.length; i++) {
			const [start, end] = [points[i - 1], points[i]];
			const segment = {
				route,
				order: this.#count++,
				start,
				end,
				direction: directionOf(start, end)
			};
			for (const key of this.#keys(
				Math.min(start.x, end.x),
				Math.min(start.y, end.y),
				Math.max(start.x, end.x),
				Math.max(start.y, end.y)
			)) {
				const cell = this.#cells.get(key);
				if (cell) cell.push(segment);
				else this.#cells.set(key, [segment]);
			}
		}
	}

	/** A segment that spans several cells can come back more than once. */
	near(point: Point): Segment[] {
		const { reach } = this;
		return this.#keys(point.x - reach, point.y - reach, point.x + reach, point.y + reach)
			.flatMap((key) => this.#cells.get(key) ?? [])
			.filter((segment) => distanceToSegment(point, segment) <= reach);
	}

	#keys(minX: number, minY: number, maxX: number, maxY: number): string[] {
		const cell = (value: number) => Math.floor(value / this.reach);
		const keys = [];
		for (let x = cell(minX); x <= cell(maxX); x++) {
			for (let y = cell(minY); y <= cell(maxY); y++) keys.push(`${x},${y}`);
		}
		return keys;
	}
}
