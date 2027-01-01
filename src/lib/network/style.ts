import { mapContrastColor } from '$lib/colorUtils';
import type { NetworkDot, NetworkEmphasis, NetworkLineStyle, NetworkRoute } from './types';

/** A route whose agency gave it no color. */
const PLAIN = { light: '#5f6b73', dark: '#9aa4ac' };

/** Line widths, in pixels. */
const BUS_WEIGHT = 1.5;
const WEIGHT = 4;
const POINTED_EXTRA = 2;
const BUS_OPACITY = 0.75;
/** A route the rider isn't looking for: still there, out of the way. */
const FADED_OPACITY = 0.14;

/** Dot radii, in pixels. */
const BUS_DOT_RADIUS = 3.5;
const DOT_RADIUS = 5;

export function networkColor(route: Pick<NetworkRoute, 'color'>, dark: boolean): string {
	const color = route.color ? mapContrastColor(route.color, { dark }) : null;
	return color ?? (dark ? PLAIN.dark : PLAIN.light);
}

function isFaded(routeId: string, { matched, pointed }: NetworkEmphasis): boolean {
	if (pointed) return routeId !== pointed;
	return matched !== null && !matched.has(routeId);
}

export function networkLineStyle(
	route: Pick<NetworkRoute, 'id' | 'color' | 'isBus'>,
	emphasis: NetworkEmphasis,
	dark: boolean
): NetworkLineStyle {
	const color = networkColor(route, dark);
	const weight = route.isBus ? BUS_WEIGHT : WEIGHT;
	if (isFaded(route.id, emphasis)) return { color, weight, opacity: FADED_OPACITY };
	if (emphasis.pointed === route.id) return { color, weight: weight + POINTED_EXTRA, opacity: 1 };
	return { color, weight, opacity: route.isBus ? BUS_OPACITY : 1 };
}

/** Whether lines drawn in this style are out of the way, and a tap is rather for one beside them. */
export const isFadedStyle = ({ opacity }: Pick<NetworkLineStyle, 'opacity'>) =>
	opacity === FADED_OPACITY;

/** The dot of a vehicle on `route`, at the vehicle's place. */
export function networkDot(
	vehicle: { lat: number; lon: number },
	route: Pick<NetworkRoute, 'id' | 'color' | 'isBus'>,
	emphasis: NetworkEmphasis,
	dark: boolean
): NetworkDot {
	return {
		lat: vehicle.lat,
		lon: vehicle.lon,
		color: networkColor(route, dark),
		radius: route.isBus ? BUS_DOT_RADIUS : DOT_RADIUS,
		opacity: isFaded(route.id, emphasis) ? FADED_OPACITY : 1
	};
}

/**
 * The places in `next` of the dots that only have to be restyled, or null when
 * any is somewhere else than in `previous` and they all have to be drawn again.
 */
export function restyledDots(previous: NetworkDot[], next: NetworkDot[]): number[] | null {
	if (previous.length !== next.length) return null;
	const restyled: number[] = [];
	for (const [i, dot] of next.entries()) {
		const old = previous[i];
		if (old.lat !== dot.lat || old.lon !== dot.lon) return null;
		if (old.color !== dot.color || old.radius !== dot.radius || old.opacity !== dot.opacity) {
			restyled.push(i);
		}
	}
	return restyled;
}
