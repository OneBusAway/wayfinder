interface Place {
	lat: number;
	lng: number;
}

/** A pixel's worth of the map, in radians, at a zoom where the world is 256 * 2^zoom wide. */
const radiansPerPixel = (scaleZoom: number) => (2 * Math.PI) / (256 * 2 ** scaleZoom);

/**
 * The place so many pixels right of and below another, on a Web Mercator map.
 *
 * @param scaleZoom - From the provider's `getScaleZoom`, not `getZoom`.
 */
export function placeAtOffset(
	from: Place,
	{ x, y }: { x: number; y: number },
	scaleZoom: number
): Place {
	const radians = radiansPerPixel(scaleZoom);
	const northing = Math.asinh(Math.tan((from.lat * Math.PI) / 180)) - y * radians;
	return {
		lat: (Math.atan(Math.sinh(northing)) * 180) / Math.PI,
		lng: from.lng + (x * radians * 180) / Math.PI
	};
}
