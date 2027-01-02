import PolylineUtil from 'polyline-encoded';
import type { GeoBounds } from '$lib/types';
import type { NetworkRoute } from './types';

/**
 * The area the routes' lines cover, or null when they have none. Where they cross the
 * 180th meridian, `east` is past 180 rather than the area going the long way around.
 */
export function networkBounds(routes: NetworkRoute[]): GeoBounds | null {
	let [north, south] = [-Infinity, Infinity];
	let [east, west] = [-Infinity, Infinity];
	// The same, with the western hemisphere put after the eastern one.
	let [eastAround, westAround] = [-Infinity, Infinity];
	for (const { lines } of routes) {
		for (const line of lines) {
			for (const [lat, lon] of PolylineUtil.decode(line)) {
				north = Math.max(north, lat);
				south = Math.min(south, lat);
				east = Math.max(east, lon);
				west = Math.min(west, lon);
				const around = lon < 0 ? lon + 360 : lon;
				eastAround = Math.max(eastAround, around);
				westAround = Math.min(westAround, around);
			}
		}
	}
	if (!Number.isFinite(north)) return null;
	return east - west > 180 && eastAround - westAround < east - west
		? { north, south, east: eastAround, west: westAround }
		: { north, south, east, west };
}
