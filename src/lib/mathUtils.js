/* eslint-disable no-restricted-syntax */
import PolylineUtil from 'polyline-encoded';
/**
 * Converts from OBA orientation to direction.
 *
 * From OBA REST API docs for trip status (open)
 * : "orientation - ...0º is east, 90º is north, 180º is west, and 270º is south."
 *
 * @param orientation 0º is east, 90º is north, 180º is west, and 270º is south
 * @return direction, where 0º is north, 90º is east, 180º is south, and 270º is west
 */

export function toDirection(orientation) {
	if (!Number.isFinite(orientation)) {
		return null;
	}
	let direction = (-orientation + 90) % 360;
	if (direction < 0) {
		direction += 360;
	}

	return Math.abs(direction);
}

export function isValidCoordinate(lat, lon) {
	return (
		Number.isFinite(lat) &&
		Number.isFinite(lon) &&
		lat >= -90 &&
		lat <= 90 &&
		lon >= -180 &&
		lon <= 180
	);
}

/**
 * calculate midpoint of a list of stops so we can show the route on the map
 * @param {Array<{lat: number, lon: number}>} stops - List of stops
 * @returns {{lat: number, lon: number} | null} Midpoint with {lat, lon}, or null if there are no stops or invalid coordinates
 */
export function calculateMidpoint(stops) {
	// return null if stops is null or empty
	if (!Array.isArray(stops) || stops.length === 0) {
		return null;
	}

	let totalLat = 0;
	let totalLon = 0;

	for (const stop of stops) {
		const lat = stop?.lat;
		const lon = stop?.lon;

		if (!isValidCoordinate(lat, lon)) {
			return null;
		}

		totalLat += lat;
		totalLon += lon;
	}

	const midpointLat = totalLat / stops.length;
	const midpointLon = totalLon / stops.length;

	return { lat: midpointLat, lon: midpointLon };
}

/**
 * Calculates the distance between two geographical points using the Haversine formula.
 *
 * @param {number} lat1 - Latitude of the first location in degrees.
 * @param {number} lon1 - Longitude of the first location in degrees.
 * @param {number} lat2 - Latitude of the second location in degrees.
 * @param {number} lon2 - Longitude of the second location in degrees.
 * @returns {number | null} The distance between the two points in kilometers, or null if any coordinate is invalid.
 */
export function calcDistanceBetweenTwoPoints(lat1, lon1, lat2, lon2) {
	if (!isValidCoordinate(lat1, lon1) || !isValidCoordinate(lat2, lon2)) {
		return null;
	}

	const earthRadiusKm = 6371; // Earth's radius in kilometers
	const deltaLat = toRadians(lat2 - lat1);
	const deltaLon = toRadians(lon2 - lon1);
	const radLat1 = toRadians(lat1);
	const radLat2 = toRadians(lat2);

	const a =
		Math.sin(deltaLat / 2) ** 2 +
		Math.sin(deltaLon / 2) ** 2 * Math.cos(radLat1) * Math.cos(radLat2);
	const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
	const distanceKm = earthRadiusKm * c;
	return distanceKm;
}

/**
 * Converts degrees to radians.
 *
 * @param {number} degrees - The degrees to convert.
 * @returns {number} The angle in radians.
 */
function toRadians(degrees) {
	return (degrees * Math.PI) / 180;
}

/**
 * Calculate bounding box from OBA agencies-with-coverage response.
 * Latitude and longitude of 0 are valid (equator and prime meridian). An agency
 * is skipped only when a field is missing or not a finite number.
 * @param {Array<{lat: number, lon: number, latSpan: number, lonSpan: number}> | null | undefined} agencies
 * @returns {{north: number, south: number, east: number, west: number} | null} Bounds, or null if no agency has finite coordinates
 */
export function calculateBoundsFromAgencies(agencies) {
	if (!Array.isArray(agencies) || agencies.length === 0) {
		return null;
	}

	let north = -Infinity;
	let south = Infinity;
	let east = -Infinity;
	let west = Infinity;
	let included = 0;

	for (const agency of agencies) {
		const lat = agency?.lat;
		const lon = agency?.lon;
		const latSpan = agency?.latSpan;
		const lonSpan = agency?.lonSpan;

		if (
			!Number.isFinite(lat) ||
			!Number.isFinite(lon) ||
			!Number.isFinite(latSpan) ||
			!Number.isFinite(lonSpan)
		) {
			continue;
		}

		const halfLatSpan = latSpan / 2;
		const halfLonSpan = lonSpan / 2;

		north = Math.max(north, lat + halfLatSpan);
		south = Math.min(south, lat - halfLatSpan);
		east = Math.max(east, lon + halfLonSpan);
		west = Math.min(west, lon - halfLonSpan);
		included += 1;
	}

	if (included === 0) {
		return null;
	}

	return { north, south, east, west };
}

/**
 * Calculate radius in meters to cover a bounding box
 * Uses Haversine formula to find diagonal distance from center to corner
 * @param {Object} bounds - Bounds object {north, south, east, west}
 * @returns {number} Radius in meters
 */
export function calculateRadiusFromBounds(bounds) {
	const centerLat = (bounds.north + bounds.south) / 2;
	const centerLng = (bounds.east + bounds.west) / 2;

	const R = 6371000; // Earth's radius in meters
	const dLat = ((bounds.north - centerLat) * Math.PI) / 180;
	const dLng = ((bounds.east - centerLng) * Math.PI) / 180;

	const a =
		Math.sin(dLat / 2) * Math.sin(dLat / 2) +
		Math.cos((centerLat * Math.PI) / 180) *
			Math.cos((bounds.north * Math.PI) / 180) *
			Math.sin(dLng / 2) *
			Math.sin(dLng / 2);

	const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
	const distance = R * c;

	return distance;
}

/**
 * Decodes an OBA encoded route shape into latitude/longitude objects.
 *
 * @param {string} encodedShape
 * @returns {Array<{lat: number, lng: number}>}
 */
export function decodeRoutePolyline(encodedShape) {
	if (typeof encodedShape !== 'string' || !encodedShape.trim()) {
		return [];
	}

	try {
		const decoded = PolylineUtil.decode(encodedShape);

		if (
			!Array.isArray(decoded) ||
			decoded.length < 2 ||
			decoded.some(
				(point) =>
					!Array.isArray(point) || point.length < 2 || !isValidCoordinate(point[0], point[1])
			)
		) {
			return [];
		}

		return decoded.map(([lat, lng]) => ({ lat, lng }));
	} catch {
		return [];
	}
}

/**
 * Projects a GPS location onto the nearest eligible segment of a route.
 * Progress cannot move backwards when previousProgress is supplied.
 *
 * @param {Array<{lat: number, lng: number}>} routePoints
 * @param {{lat: number, lng: number}} currentLocation
 * @param {number} [previousProgress=0] Previous progress as segment index + fraction.
 * @param {number} [maxDistanceMeters=100] Maximum GPS-to-route distance to accept.
 * @returns {{
 *   points: Array<{lat: number, lng: number}>,
 *   segmentIndex: number,
 *   fraction: number,
 *   progress: number,
 *   distanceMeters: number
 * } | null}
 */
export function calculateRouteProgress(
	routePoints,
	currentLocation,
	previousProgress = null,
	maxDistanceMeters = 100
) {
	if (
		!Array.isArray(routePoints) ||
		routePoints.length < 2 ||
		!routePoints.every((point) => isValidCoordinate(point?.lat, point?.lng)) ||
		!isValidCoordinate(currentLocation?.lat, currentLocation?.lng) ||
		(previousProgress !== null && !Number.isFinite(previousProgress)) ||
		!Number.isFinite(maxDistanceMeters) ||
		maxDistanceMeters < 0
	) {
		return null;
	}

	const lastProgress = routePoints.length - 1;
	const hasPreviousProgress = previousProgress !== null;
	const minimumProgress = hasPreviousProgress
		? Math.min(Math.max(previousProgress, 0), lastProgress)
		: 0;
	const maximumProgress = hasPreviousProgress
		? Math.min(minimumProgress + 10, lastProgress)
		: lastProgress;
	const firstSegment = Math.min(Math.floor(minimumProgress), routePoints.length - 2);
	const lastSegment = Math.min(Math.floor(maximumProgress), routePoints.length - 2);

	const earthRadiusMeters = 6371000;
	const metersPerDegree = (Math.PI * earthRadiusMeters) / 180;

	let bestMatch = null;

	for (let i = firstSegment; i <= lastSegment; i += 1) {
		const start = routePoints[i];
		const end = routePoints[i + 1];

		const referenceLatitude = (currentLocation.lat + start.lat + end.lat) / 3;
		const longitudeScale = metersPerDegree * Math.cos(toRadians(referenceLatitude));

		const startX = (start.lng - currentLocation.lng) * longitudeScale;
		const startY = (start.lat - currentLocation.lat) * metersPerDegree;
		const endX = (end.lng - currentLocation.lng) * longitudeScale;
		const endY = (end.lat - currentLocation.lat) * metersPerDegree;

		const segmentX = endX - startX;
		const segmentY = endY - startY;
		const segmentLengthSquared = segmentX ** 2 + segmentY ** 2;

		let fraction =
			segmentLengthSquared === 0
				? 0
				: -(startX * segmentX + startY * segmentY) / segmentLengthSquared;

		const minimumFraction = i === firstSegment ? minimumProgress - firstSegment : 0;
		const maximumFraction = i === lastSegment ? maximumProgress - lastSegment : 1;

		fraction = Math.max(minimumFraction, Math.min(maximumFraction, fraction));

		const projectedPoint = {
			lat: start.lat + (end.lat - start.lat) * fraction,
			lng: start.lng + (end.lng - start.lng) * fraction
		};

		const distanceKm = calcDistanceBetweenTwoPoints(
			currentLocation.lat,
			currentLocation.lng,
			projectedPoint.lat,
			projectedPoint.lng
		);

		if (distanceKm === null) {
			continue;
		}

		const distanceMeters = distanceKm * 1000;

		if (!bestMatch || distanceMeters < bestMatch.distanceMeters) {
			bestMatch = {
				segmentIndex: i,
				fraction,
				progress: i + fraction,
				projectedPoint,
				distanceMeters
			};
		}
	}

	if (!bestMatch || bestMatch.distanceMeters > maxDistanceMeters) {
		return null;
	}

	return {
		points: [...routePoints.slice(0, bestMatch.segmentIndex + 1), bestMatch.projectedPoint],
		segmentIndex: bestMatch.segmentIndex,
		fraction: bestMatch.fraction,
		progress: bestMatch.progress,
		distanceMeters: bestMatch.distanceMeters
	};
}

/**
 * Checks whether movement between two GPS fixes is physically plausible.
 *
 * @param {{lat: number, lng: number}} previousPoint
 * @param {{lat: number, lng: number}} currentPoint
 * @param {number} elapsedMs Time between GPS fixes in milliseconds.
 * @param {number} [maxSpeedMetersPerSecond=100] Maximum accepted speed.
 * @returns {boolean}
 */
export function isPlausibleGpsMovement(
	previousPoint,
	currentPoint,
	elapsedMs,
	maxSpeedMetersPerSecond = 100
) {
	if (
		!isValidCoordinate(previousPoint?.lat, previousPoint?.lng) ||
		!isValidCoordinate(currentPoint?.lat, currentPoint?.lng) ||
		!Number.isFinite(elapsedMs) ||
		elapsedMs <= 0 ||
		!Number.isFinite(maxSpeedMetersPerSecond) ||
		maxSpeedMetersPerSecond <= 0
	) {
		return false;
	}

	const distanceKm = calcDistanceBetweenTwoPoints(
		previousPoint.lat,
		previousPoint.lng,
		currentPoint.lat,
		currentPoint.lng
	);

	if (distanceKm === null) return false;

	const speedMetersPerSecond = (distanceKm * 1000) / (elapsedMs / 1000);

	return speedMetersPerSecond <= maxSpeedMetersPerSecond;
}
