import { project, unproject, type LatLng } from '$lib/routeLanes';

/**
 * The place so many pixels right of and below another.
 *
 * @param scaleZoom - From the provider's `getScaleZoom`, not `getZoom`.
 */
export function placeAtOffset(
	from: LatLng,
	{ x, y }: { x: number; y: number },
	scaleZoom: number
): LatLng {
	const scale = 2 ** scaleZoom;
	const point = project(from);
	return unproject({ x: point.x + x / scale, y: point.y + y / scale });
}
