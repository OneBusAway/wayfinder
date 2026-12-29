import { faBus } from '@fortawesome/free-solid-svg-icons';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import { prioritizedRouteTypeForDisplay, routePriorities, RouteType } from '$config/routeConfig';

/**
 * The shape of a stop on the map: an upright sign on a pole, with a small point on
 * the side its buses leave toward. Everything is in pixels around the middle of the
 * sign, or for the pole, around the stop's exact place on the map.
 */

export const SIGN_HEIGHT = 21;
/** From the ground to the bottom of the sign, before crowding moves it. */
export const POLE_HEIGHT = 19;
/** The hole the pole stands in, at the stop's exact place. */
export const HOLE_RADIUS = 3.08;
const CORNER = 4;
export const POINT_LENGTH = 6.5;
const POINT_HALF_WIDTH = 5;

const DIRECTIONS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

/** Which way a compass code points, as steps right and down, or null if it names none. */
export function directionVector(direction?: string | null): { x: number; y: number } | null {
	const degrees = directionDegrees(direction);
	if (degrees === null) return null;
	const angle = (degrees * Math.PI) / 180;
	return { x: Math.sin(angle), y: -Math.cos(angle) };
}

/** Degrees clockwise from north, or null. */
export function directionDegrees(direction?: string | null): number | null {
	const index = DIRECTIONS.indexOf(direction?.toLowerCase() ?? '');
	return index < 0 ? null : index * 45;
}

/** Whether the point is at the bottom of the sign, where the pole has to clear it. */
export const pointsDown = (direction?: string | null) => directionDegrees(direction) === 180;

/** Only buses fit the narrow sign. */
export const signWidth = (isWide: boolean) => (isWide ? 24 : 18);
/** For a stop without room for a sign. */
export const dotRadius = (isWide: boolean) => (isWide ? 5.75 : 4);

const side = (value: number) => (value > 0.1 ? 1 : value < -0.1 ? -1 : 0);
const round = (value: number) => Number(value.toFixed(2));

/** The outline of a sign, its point included, around its middle. */
export function signPath(direction: string | null | undefined, isWide: boolean): string {
	const x = signWidth(isWide) / 2;
	const y = SIGN_HEIGHT / 2;
	const body =
		`M${CORNER - x} ${-y}H${x - CORNER}Q${x} ${-y} ${x} ${CORNER - y}V${y - CORNER}` +
		`Q${x} ${y} ${x - CORNER} ${y}H${CORNER - x}Q${-x} ${y} ${-x} ${y - CORNER}V${CORNER - y}` +
		`Q${-x} ${-y} ${CORNER - x} ${-y}Z`;
	const toward = directionVector(direction);
	return toward ? body + pointPath(toward, x, y) : body;
}

function pointPath(toward: { x: number; y: number }, halfWidth: number, halfHeight: number) {
	const sideX = side(toward.x);
	const sideY = side(toward.y);
	const isCorner = sideX !== 0 && sideY !== 0;
	// At a corner it starts further in, and is wider, to clear the rounding.
	const inset = isCorner ? 2 : 0;
	const half = isCorner ? POINT_HALF_WIDTH * 1.5 : POINT_HALF_WIDTH;
	const edgeX = sideX * (halfWidth - inset);
	const edgeY = sideY * (halfHeight - inset);
	const depth = isCorner ? half : 1;
	const baseX = edgeX - toward.x * depth;
	const baseY = edgeY - toward.y * depth;
	const at = (x: number, y: number) => `${round(x)} ${round(y)}`;
	// Clockwise, like the body: drawn the other way, the overlap would be a hole.
	return (
		`M${at(baseX + toward.y * half, baseY - toward.x * half)}` +
		`L${at(edgeX + toward.x * POINT_LENGTH, edgeY + toward.y * POINT_LENGTH)}` +
		`L${at(baseX - toward.y * half, baseY + toward.x * half)}Z`
	);
}

/** Middle of the sign, above the stop's place on the map. */
export const signCenterY = (rise: number) => -(POLE_HEIGHT + rise + SIGN_HEIGHT / 2);

/** What stops here, drawn to fit the sign. */
export function signGlyph(icon: IconDefinition) {
	const [width, height, , , path] = icon.icon;
	const scale = (isBusIcon(icon) ? 13 : 13.5) / Math.max(height, width * 0.9);
	return {
		d: Array.isArray(path) ? path.join('') : path,
		transform: `translate(${round((-width * scale) / 2)} ${round((-height * scale) / 2)}) scale(${scale.toFixed(5)})`
	};
}

export const isBusIcon = (icon: IconDefinition) => icon.iconName === faBus.iconName;

/** The icon for the most notable kind of route at a stop. */
export function stopIcon(stop?: { routes?: { type?: number }[] | null } | null): IconDefinition {
	const types = stop?.routes?.map((route) => route?.type) ?? [];
	if (types.length === 0) return faBus;
	return prioritizedRouteTypeForDisplay(
		routePriorities.find((type: number) => types.includes(type)) ?? RouteType.UNKNOWN
	);
}
