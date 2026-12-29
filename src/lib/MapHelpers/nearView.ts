import type { GeoBounds } from '$lib/types';

/** How far past each edge still counts, in views: a short pan has its stops ready. */
const MARGIN = 0.5;

/** Degrees of longitude in view, which can cross the antimeridian. */
export function longitudeSpan({ east, west }: GeoBounds): number {
	return east < west ? 360 + east - west : east - west;
}

/** A map panned around the world counts past 180, which the server turns away. */
export function normalizeLongitude(lng: number): number {
	return (((lng % 360) + 540) % 360) - 180;
}

/**
 * Tells which places are in view, or near enough to be drawn.
 *
 * @param bounds - The map's view, which can cross the antimeridian or have gone around
 *   the world. Without one, everywhere counts.
 */
export function nearView(
	bounds: GeoBounds | null
): (place: { lat: number; lon: number }) => boolean {
	if (!bounds) return () => true;
	const { north, south, west } = bounds;
	const latMargin = (north - south) * MARGIN;
	const lngSpan = longitudeSpan(bounds);
	const lngMargin = lngSpan * MARGIN;
	return ({ lat, lon }) => {
		if (lat > north + latMargin || lat < south - latMargin) return false;
		const eastOfEdge = (((lon - west + lngMargin) % 360) + 360) % 360;
		return eastOfEdge <= lngSpan + lngMargin * 2;
	};
}
