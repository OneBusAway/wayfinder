/* eslint-disable no-restricted-syntax */
import { calcDistanceBetweenTwoPoints } from './mathUtils';

/**
 * Maximum allowed distance (in kilometers) from region center for URL coordinates
 */
const MAX_DISTANCE_FROM_REGION_KM = 200;

/**
 * Parses latitude and longitude from URL search parameters. Both must be
 * present, numeric and in range.
 *
 * @param {URLSearchParams} searchParams - The URL search parameters
 * @returns {{ lat: number, lng: number } | null} The coordinates or null if invalid
 */
export function parseCoordinates(searchParams) {
	const latParam = searchParams.get('lat');
	const lngParam = searchParams.get('lng');

	// Both parameters must be present
	if (latParam === null || lngParam === null) {
		return null;
	}

	// Parse as numbers
	const lat = parseFloat(latParam);
	const lng = parseFloat(lngParam);

	// Both must be valid finite numbers
	if (isNaN(lat) || isNaN(lng) || !isFinite(lat) || !isFinite(lng)) {
		return null;
	}

	// Validate latitude range (-90 to 90)
	if (lat < -90 || lat > 90) {
		return null;
	}

	// Validate longitude range (-180 to 180)
	if (lng < -180 || lng > 180) {
		return null;
	}

	return { lat, lng };
}

/**
 * Parses and validates latitude and longitude from URL search parameters.
 * Both parameters must be present and numeric, and the coordinates must be
 * within 200km of the configured region center.
 *
 * @param {URLSearchParams} searchParams - The URL search parameters
 * @param {number} regionCenterLat - The region center latitude
 * @param {number} regionCenterLng - The region center longitude
 * @returns {{ lat: number, lng: number } | null} The validated coordinates or null if invalid
 */
export function parseInitialCoordinates(searchParams, regionCenterLat, regionCenterLng) {
	const coordinates = parseCoordinates(searchParams);
	if (!coordinates) return null;
	const { lat, lng } = coordinates;

	// Check distance from region center
	const distanceKm = calcDistanceBetweenTwoPoints(lat, lng, regionCenterLat, regionCenterLng);

	if (distanceKm === null || distanceKm > MAX_DISTANCE_FROM_REGION_KM) {
		return null;
	}

	return coordinates;
}

/**
 * Removes the lat, lng and region parameters from the current URL without triggering navigation.
 * Uses history.replaceState to clean the URL after coordinates have been applied.
 */
export function cleanUrlParams() {
	if (typeof window === 'undefined') {
		return;
	}

	const url = new URL(window.location.href);
	const params = ['lat', 'lng', 'region'];
	const hadParams = params.some((param) => url.searchParams.has(param));

	if (hadParams) {
		params.forEach((param) => url.searchParams.delete(param));

		// Use replaceState to avoid adding to browser history
		window.history.replaceState({}, '', url.toString());
	}
}
