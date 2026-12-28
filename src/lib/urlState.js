/* eslint-disable no-restricted-syntax */
import { browser } from '$app/environment';
import { replaceState } from '$app/navigation';
import { validateDateInput, validateTimeInput } from '$lib/otp/validators.js';
import { getWalkDistanceOptions, UNIT_IMPERIAL, UNIT_METRIC } from '$lib/distanceUtils';

/**
 * Centralized serialization and parsing of shareable URL state.
 *
 * These are pure functions with no Svelte or DOM dependencies, so the query
 * string contract for shareable links stays in one place and is easy to test.
 *
 * Trip params: `from` and `to` are "lat,lng" strings; `fromName` and `toName`
 * are optional human readable labels.
 *
 * Trip option params: `timeType` is "departAt" or "arriveBy", with `time`
 * ("HH:MM") and `date` ("YYYY-MM-DD") in the region's timezone; `wheelchair` is
 * "true"; `optimize` is "fastest" or "fewestTransfers"; `maxWalkDistance` is one
 * of the walking distance choices, in meters. All are optional, and a link
 * without `timeType` means "Leave now". `timeType` needs a `time` or a `date`; a
 * missing time is the current time.
 */

/** Number of decimal places kept for coordinates (about 1 meter precision). */
const COORD_PRECISION = 5;

/** Departure types that carry a time. "Leave now" is left out of the link. */
const TIME_TYPES = ['departAt', 'arriveBy'];
const OPTIMIZE_TYPES = ['fastest', 'fewestTransfers'];
/** Walking distances, in meters, that Trip Options offers in either unit. */
const WALK_DISTANCES = [UNIT_IMPERIAL, UNIT_METRIC].flatMap((unit) =>
	getWalkDistanceOptions(unit).map((option) => option.value)
);
const TRIP_OPTION_PARAMS = [
	'timeType',
	'time',
	'date',
	'wheelchair',
	'optimize',
	'maxWalkDistance'
];

/**
 * Rounds a coordinate pair and renders it as a compact "lat,lng" string.
 *
 * @param {{ lat: number, lng: number } | null | undefined} coords
 * @returns {string | null} The "lat,lng" string, or null if coords are invalid
 */
export function formatCoord(coords) {
	if (!coords) return null;
	const { lat, lng } = coords;
	if (!isValidLat(lat) || !isValidLng(lng)) return null;
	return `${round(lat)},${round(lng)}`;
}

/**
 * Parses a "lat,lng" string into a validated coordinate object.
 *
 * @param {string | null | undefined} value
 * @returns {{ lat: number, lng: number } | null} The coordinates, or null if invalid
 */
export function parseCoord(value) {
	if (!value || typeof value !== 'string') return null;

	const parts = value.split(',');
	if (parts.length !== 2) return null;

	const [latStr, lngStr] = parts.map((p) => p.trim());
	if (latStr === '' || lngStr === '') return null;

	// Number() (unlike parseFloat) rejects trailing garbage such as "47.6xyz"
	// instead of silently truncating it to a plausible-looking coordinate.
	const lat = Number(latStr);
	const lng = Number(lngStr);

	if (!isValidLat(lat) || !isValidLng(lng)) return null;

	return { lat, lng };
}

/**
 * Returns true when the URL has an attempt at trip params (`from` or `to`
 * present), regardless of whether they parse successfully. Lets callers
 * distinguish "no shared trip" from "a shared trip link that didn't parse" so
 * a broken link can surface feedback instead of silently falling back to the
 * default map with no explanation.
 *
 * @param {URLSearchParams} searchParams
 * @returns {boolean}
 */
export function hasTripParams(searchParams) {
	if (!searchParams) return false;
	return searchParams.has('from') || searchParams.has('to');
}

/**
 * Reads trip context from URL search params.
 *
 * @param {URLSearchParams} searchParams
 * @returns {{ selectedFrom: { lat: number, lng: number }, selectedTo: { lat: number, lng: number }, fromPlace: string, toPlace: string } | null}
 *          The restored trip, or null when from/to are missing or invalid
 */
export function parseTripParams(searchParams) {
	if (!searchParams) return null;

	const selectedFrom = parseCoord(searchParams.get('from'));
	const selectedTo = parseCoord(searchParams.get('to'));

	if (!selectedFrom || !selectedTo) return null;

	const fromName = searchParams.get('fromName');
	const toName = searchParams.get('toName');

	const trip = {
		selectedFrom,
		selectedTo,
		fromPlace: fromName || formatCoord(selectedFrom),
		toPlace: toName || formatCoord(selectedTo)
	};

	const options = parseTripOptions(searchParams);
	if (options) trip.options = options;

	return trip;
}

/**
 * Reads trip options from URL search params. Invalid values are dropped rather
 * than failing the whole link: a bad `time` or `date` drops only that value, and
 * a bad `timeType`, or one with neither a time nor a date, falls back to "Leave
 * now".
 *
 * @param {URLSearchParams} searchParams
 * @returns {{ departureType?: string, departureTime?: string | null, departureDate?: string | null, wheelchair?: boolean, optimize?: 'fastest' | 'fewestTransfers', maxWalkDistance?: number } | null}
 *          The trip options, or null when the URL has none
 */
export function parseTripOptions(searchParams) {
	if (!searchParams) return null;

	const options = {};

	const timeType = searchParams.get('timeType');
	const time = searchParams.get('time');
	const date = searchParams.get('date');
	if (TIME_TYPES.includes(timeType) && (isValidTime(time) || isValidDate(date))) {
		options.departureType = timeType;
		options.departureTime = isValidTime(time) ? time : null;
		options.departureDate = isValidDate(date) ? date : null;
	}

	if (searchParams.get('wheelchair') === 'true') {
		options.wheelchair = true;
	}

	const optimize = searchParams.get('optimize');
	if (OPTIMIZE_TYPES.includes(optimize)) {
		options.optimize = optimize;
	}

	const maxWalkDistance = searchParams.get('maxWalkDistance');
	if (/^\d+$/.test(maxWalkDistance) && WALK_DISTANCES.includes(Number(maxWalkDistance))) {
		options.maxWalkDistance = Number(maxWalkDistance);
	}

	return Object.keys(options).length > 0 ? options : null;
}

/**
 * Writes trip context onto a URL's search params in place. Skips writing when
 * either coordinate is invalid so a broken link is never produced.
 *
 * @param {URL} url - URL whose searchParams will be mutated
 * @param {{ selectedFrom: object, selectedTo: object, fromPlace?: string, toPlace?: string, options?: { departureType?: string, departureTime?: string | null, departureDate?: string | null, wheelchair?: boolean, optimize?: 'fastest' | 'fewestTransfers', maxWalkDistance?: number } }} trip
 * @returns {URL} The same url, for chaining
 */
export function applyTripParams(url, trip) {
	const from = formatCoord(trip?.selectedFrom);
	const to = formatCoord(trip?.selectedTo);

	if (!from || !to) return url;

	url.searchParams.set('from', from);
	url.searchParams.set('to', to);

	if (trip.fromPlace) {
		url.searchParams.set('fromName', trip.fromPlace);
	} else {
		url.searchParams.delete('fromName');
	}

	if (trip.toPlace) {
		url.searchParams.set('toName', trip.toPlace);
	} else {
		url.searchParams.delete('toName');
	}

	applyTripOptions(url, trip.options);

	return url;
}

/**
 * Writes trip options onto a URL's search params in place. Clears the old ones
 * first so options from a previous trip never stay in the link. A departure with
 * neither a time nor a date is left out, since planning treats it as "Leave now".
 *
 * @param {URL} url - URL whose searchParams will be mutated
 * @param {{ departureType?: string, departureTime?: string | null, departureDate?: string | null, wheelchair?: boolean, optimize?: 'fastest' | 'fewestTransfers', maxWalkDistance?: number } | undefined} options
 */
function applyTripOptions(url, options) {
	for (const key of TRIP_OPTION_PARAMS) url.searchParams.delete(key);
	if (!options) return;

	const hasTime = isValidTime(options.departureTime);
	const hasDate = isValidDate(options.departureDate);
	if (TIME_TYPES.includes(options.departureType) && (hasTime || hasDate)) {
		url.searchParams.set('timeType', options.departureType);
		if (hasTime) url.searchParams.set('time', options.departureTime);
		if (hasDate) url.searchParams.set('date', options.departureDate);
	}

	if (options.wheelchair) {
		url.searchParams.set('wheelchair', 'true');
	}

	if (OPTIMIZE_TYPES.includes(options.optimize)) {
		url.searchParams.set('optimize', options.optimize);
	}

	if (WALK_DISTANCES.includes(options.maxWalkDistance)) {
		url.searchParams.set('maxWalkDistance', String(options.maxWalkDistance));
	}
}

/**
 * Removes all trip params from a URL's search params in place.
 *
 * @param {URL} url - URL whose searchParams will be mutated
 * @returns {URL} The same url, for chaining
 */
export function removeTripParams(url) {
	url.searchParams.delete('from');
	url.searchParams.delete('to');
	url.searchParams.delete('fromName');
	url.searchParams.delete('toName');
	for (const key of TRIP_OPTION_PARAMS) url.searchParams.delete(key);
	return url;
}

/**
 * Clears shareable trip parameters from the current URL in place via replaceState.
 *
 * @param {URL | string} [url] - Optional URL to clear. Defaults to window.location.href
 */
export function clearTripUrl(url) {
	if (!browser) return;
	try {
		const base = url || window?.location?.href;
		if (!base) return;
		const parsedUrl = new URL(base);
		removeTripParams(parsedUrl);
		// using `resolve` would drop trip params
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		replaceState(parsedUrl, {});
	} catch (e) {
		console.warn('Failed to clear shareable trip URL:', e);
	}
}

function round(value) {
	return Number(value.toFixed(COORD_PRECISION));
}

function isValidLat(lat) {
	return typeof lat === 'number' && isFinite(lat) && lat >= -90 && lat <= 90;
}

function isValidLng(lng) {
	return typeof lng === 'number' && isFinite(lng) && lng >= -180 && lng <= 180;
}

// Planning reads the time as two-digit "HH:MM", so "9:00" is dropped too.
function isValidTime(value) {
	return /^\d{2}:\d{2}$/.test(value) && validateTimeInput(value).valid;
}

function isValidDate(value) {
	return validateDateInput(value).valid;
}
