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
 * Agencies trace one street through different points, so lanes are counted from the
 * middle of all the traces on it. Counted from each route's own, they could close the
 * gap between two traces and put one line on top of the other.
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
	/** From each point to the middle of its street, in zoom 0 pixels, the same way. */
	toMiddle: number[];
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

/** Traces of one street can run down either side of it. Further apart is another street. */
const SHARING_DISTANCE_METERS = 20;
/** How far from parallel two lines can run and still share the street. */
const MIN_ALIGNMENT = Math.cos((25 * Math.PI) / 180);
/** Long segments are cut up, so a line moves over where the sharing starts. */
const SAMPLE_SPACING_METERS = 20;
/** A change of lane is spread over this far either side, rather than a sharp jog. */
const EASING_METERS = 40;
/**
 * No route goes this far in a straight line. It's a bad point in the feed, and cutting
 * up the line to it would freeze the page.
 */
const MAX_SEGMENT_METERS = 100_000;

/** A line's casing is this much wider than the line. */
export const LANE_CASING_EXTRA = 2;
/** A thinner line has no room for a chevron. Only the opened and pointed routes are ever this wide. */
const MIN_CHEVRON_WEIGHT = 7;
/** The opened route, over the others. */
export const OPENED_EXTRA_WEIGHT = 1.5;
/** The route the rider is pointing at, over the others. */
export const POINTED_EXTRA_WEIGHT = 3;
export const FADED_OPACITY = 0.32;

/** An open chevron pointing along +x and centered on the line, in pixels. */
export const CHEVRON: readonly (readonly [number, number])[] = [
	[-2.2, -3.2],
	[1.6, 0],
	[-2.2, 3.2]
];
export const CHEVRON_STROKE = 2;
export const CHEVRON_SPACING = 180;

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
		route.paths.map((path) => {
			const points = path.map(project);
			const isBroken = points.some(
				(point, i) => i > 0 && distance(points[i - 1], point) > MAX_SEGMENT_METERS * perMeter
			);
			return isBroken ? [] : resample(points, SAMPLE_SPACING_METERS * perMeter);
		})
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
				const here = sharers[routeIndex][i];
				if (here.every(({ size }) => size < 2)) {
					return { path, points: null, offsets: [], toMiddle: [] };
				}
				const eased = (values: number[]) => ease(points, values, EASING_METERS * perMeter);
				return {
					path,
					points,
					offsets: eased(here.map((sharing) => offsetOf(routeIndex, sharing, facings))),
					toMiddle: eased(here.map(middleOf))
				};
			})
		])
	);
}

/**
 * The line at a zoom, as `getScaleZoom` gives it, off the middle of the street wherever it shares it.
 */
export function lanePath(lane: Lane, spacing: number, zoom: number): LatLng[] {
	const { path, points, offsets, toMiddle } = lane;
	if (!points) return path;
	const laneWidth = spacing / 2 ** zoom;
	return points.map((point, i) => {
		const normal = normalAt(points, i);
		const distance = toMiddle[i] + offsets[i] * laneWidth;
		return unproject({ x: point.x + normal.x * distance, y: point.y + normal.y * distance });
	});
}

interface Segment {
	route: number;
	/** Counts up through all the segments, along each line in turn, with a gap between lines. */
	order: number;
	start: Point;
	end: Point;
	direction: Point;
}

/** One of the routes on the street at a point. */
interface Sharer {
	/** Whether it runs the same way as the line the point is on. */
	sameWay: boolean;
	/** How far to the right of the point it was traced, in zoom 0 pixels. */
	toRight: number;
}

/** The routes on the street at a point, by index, the line's own among them. */
type Sharers = Map<number, Sharer>;

function sharersAt(points: Point[], at: number, index: SegmentIndex): Sharers {
	const point = points[at];
	// Into and out of the point, not their average: at a corner, that runs
	// diagonally, along neither street.
	const directions = directionsAt(points, at);
	// Each route is placed by its first pass along this street, because one that comes
	// back down the street it went out on must stay in one lane both ways. The pass is
	// measured where it comes nearest the point. It goes on past a jog in the street, and
	// ends where the route leaves or turns back.
	const passes = new Map<number, Sharer & { direction: Point; lastOrder: number; away: number }>();
	for (const segment of index.near(point)) {
		const pass = passes.get(segment.route);
		if (pass && segment.order > pass.lastOrder + 1) continue;
		const direction = (pass ? [pass.direction] : directions).find(
			(candidate) => Math.abs(dot(candidate, segment.direction)) >= MIN_ALIGNMENT
		);
		const sameWay = direction !== undefined && dot(direction, segment.direction) > 0;
		if (pass && direction && sameWay !== pass.sameWay) continue;
		if (pass) pass.lastOrder = segment.order;
		if (!direction) continue;
		const nearest = nearestOn(segment, point);
		const away = distance(point, nearest);
		if (pass && pass.away <= away) continue;
		const right = rightOf(direction);
		passes.set(segment.route, {
			sameWay,
			toRight: dot({ x: nearest.x - point.x, y: nearest.y - point.y }, right),
			direction,
			lastOrder: segment.order,
			away
		});
	}
	return passes;
}

/** How far to the right of a point the middle of its street is. */
function middleOf(sharers: Sharers): number {
	if (sharers.size < 2) return 0;
	let total = 0;
	for (const { toRight } of sharers.values()) total += toRight;
	return total / sharers.size;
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

/**
 * Averages each offset with those around it, weighted by how much line they cover.
 * Past a point where the line doubles back, right and left trade places, so offsets
 * there count the other way round. Where it turns back down the other side of the
 * street, those from the other way along don't count: they are measured from there.
 */
function ease(points: Point[], offsets: number[], reach: number): number[] {
	const along = [0];
	for (let i = 1; i < points.length; i++) {
		along.push(along[i - 1] + distance(points[i - 1], points[i]));
	}
	const covers = points.map(
		(_, i) => (along[Math.min(i + 1, points.length - 1)] - along[Math.max(i - 1, 0)]) / 2
	);
	const directions = points.map((_, i) => directionsAt(points, i));
	// 1, or -1 after an odd number of doublings back, where the line has one direction
	// at a point in the middle of it.
	let hand = 1;
	const hands = points.map((_, i) => {
		const here = hand;
		if (i > 0 && i < points.length - 1 && directions[i].length === 1) hand = -hand;
		return here;
	});
	let first = 0;
	return points.map((_, i) => {
		while (along[i] - along[first] > reach) first++;
		let total = 0;
		let weight = 0;
		for (let j = first; j < points.length && along[j] - along[i] <= reach; j++) {
			const side = hands[i] * hands[j];
			const turnsBack = directions[i].some((a) =>
				directions[j].some((b) => isReversal(a, { x: b.x * side, y: b.y * side }))
			);
			if (turnsBack) continue;
			total += offsets[j] * side * covers[j];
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
	const [incoming, outgoing] = directionsAt(points, at).map(rightOf);
	if (!outgoing) return incoming;
	const sum = { x: incoming.x + outgoing.x, y: incoming.y + outgoing.y };
	const length = Math.hypot(sum.x, sum.y);
	const bisector = { x: sum.x / length, y: sum.y / length };
	// Capped, so a sharp turn doesn't throw the point off into the distance.
	const alignment = Math.max(dot(bisector, incoming), 0.5);
	return { x: bisector.x / alignment, y: bisector.y / alignment };
}

/**
 * The directions into and out of a point: just one at either end of the line, or where
 * it doubles back. Halfway between the two there is along the street, not across it.
 */
function directionsAt(points: Point[], at: number): Point[] {
	const directions: Point[] = [];
	if (at > 0) directions.push(directionOf(points[at - 1], points[at]));
	if (at < points.length - 1) {
		const outgoing = directionOf(points[at], points[at + 1]);
		if (!directions.some((incoming) => isReversal(incoming, outgoing))) directions.push(outgoing);
	}
	return directions;
}

function isReversal(a: Point, b: Point): boolean {
	return dot(a, b) <= -MIN_ALIGNMENT;
}

function directionOf(start: Point, end: Point): Point {
	const length = distance(start, end);
	return { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
}

/** To the right of a direction, since y runs down the map. */
function rightOf({ x, y }: Point): Point {
	return { x: -y, y: x };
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

function nearestOn({ start, end, direction }: Segment, point: Point): Point {
	const along = dot({ x: point.x - start.x, y: point.y - start.y }, direction);
	const clamped = Math.max(0, Math.min(distance(start, end), along));
	return { x: start.x + direction.x * clamped, y: start.y + direction.y * clamped };
}

/** A place on the world as a square of 256 by 256 pixels, as web maps draw it at zoom 0. */
export function project({ lat, lng }: LatLng): Point {
	const sin = Math.sin((lat * Math.PI) / 180);
	return {
		x: ((lng + 180) / 360) * WORLD_SIZE,
		y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * WORLD_SIZE
	};
}

export function unproject({ x, y }: Point): LatLng {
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
		// So the end of one line and the start of the next don't pass for one stretch.
		this.#count++;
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

	/** In order along each line. */
	near(point: Point): Segment[] {
		const { reach } = this;
		// A segment that spans several cells is in each of them.
		const found = new Set(
			this.#keys(point.x - reach, point.y - reach, point.x + reach, point.y + reach).flatMap(
				(key) => this.#cells.get(key) ?? []
			)
		);
		return [...found]
			.filter((segment) => distance(point, nearestOn(segment, point)) <= reach)
			.sort((a, b) => a.order - b.order);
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
