import PolylineUtil from 'polyline-encoded';
import type { NetworkRoute } from './types';

export interface Bounds {
	north: number;
	south: number;
	east: number;
	west: number;
}

/** The area the routes' lines cover, or null when they have none. */
export function networkBounds(routes: NetworkRoute[]): Bounds | null {
	const bounds = { north: -Infinity, south: Infinity, east: -Infinity, west: Infinity };
	for (const { lines } of routes) {
		for (const line of lines) {
			for (const [lat, lon] of PolylineUtil.decode(line)) {
				bounds.north = Math.max(bounds.north, lat);
				bounds.south = Math.min(bounds.south, lat);
				bounds.east = Math.max(bounds.east, lon);
				bounds.west = Math.min(bounds.west, lon);
			}
		}
	}
	return Number.isFinite(bounds.north) ? bounds : null;
}
