import type { Coordinate } from './records';

/** Google's encoded polyline format, as OneBusAway and OpenTripPlanner send lines. */
export function encodePolyline(line: Coordinate[]): string {
	let encoded = '';
	let previousLat = 0;
	let previousLon = 0;
	const append = (delta: number) => {
		let value = delta < 0 ? ~(delta << 1) : delta << 1;
		while (value >= 0x20) {
			encoded += String.fromCharCode((0x20 | (value & 0x1f)) + 63);
			value >>= 5;
		}
		encoded += String.fromCharCode(value + 63);
	};
	for (const point of line) {
		const lat = Math.round(point.lat * 1e5);
		const lon = Math.round(point.lon * 1e5);
		append(lat - previousLat);
		append(lon - previousLon);
		previousLat = lat;
		previousLon = lon;
	}
	return encoded;
}

const EARTH_RADIUS_METERS = 6_371_000;

/** How long a line is, in meters. */
export function lineLength(line: Coordinate[]): number {
	const radians = Math.PI / 180;
	let total = 0;
	for (let i = 1; i < line.length; i++) {
		const a = line[i - 1];
		const b = line[i];
		const x = (b.lon - a.lon) * radians * Math.cos(((a.lat + b.lat) / 2) * radians);
		const y = (b.lat - a.lat) * radians;
		total += Math.hypot(x, y) * EARTH_RADIUS_METERS;
	}
	return total;
}
