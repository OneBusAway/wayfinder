/* eslint-disable no-restricted-syntax */
import { PUBLIC_DISTANCE_UNIT } from '$env/static/public';
import { browser } from '$app/environment';

// Conversion constants
const METERS_PER_MILE = 1609.344;
const METERS_PER_FOOT = 0.3048;

// Distance unit constants
export const UNIT_METRIC = 'metric';
export const UNIT_IMPERIAL = 'imperial';

/**
 * Detect preferred distance unit from browser locale.
 * Returns 'imperial' for a US locale (en-US, es-US, ...), 'metric' for everything else.
 */
export function detectDistanceUnit() {
	if (!browser) {
		return UNIT_METRIC;
	}

	// Myanmar and Liberia also use imperial; so change this logic if needed in the future
	try {
		if (new Intl.Locale(navigator?.language || '').region === 'US') {
			return UNIT_IMPERIAL;
		}
	} catch {
		return UNIT_METRIC;
	}
	return UNIT_METRIC;
}

/**
 * Resolve the effective distance unit based on priority chain:
 * 1. User preference (highest priority)
 * 2. Environment variable (deployment default)
 * 3. Browser locale detection
 * 4. Fallback to metric
 *
 * @param {string|null} userPref - User preference from localStorage (null = auto)
 * @returns {string} - 'metric' or 'imperial'
 */
export function resolveDistanceUnit(userPref) {
	// 1. User preference (if explicitly set)
	if (userPref === UNIT_METRIC || userPref === UNIT_IMPERIAL) {
		return userPref;
	}

	// 2. Environment variable (deployment default)
	if (PUBLIC_DISTANCE_UNIT === UNIT_METRIC || PUBLIC_DISTANCE_UNIT === UNIT_IMPERIAL) {
		return PUBLIC_DISTANCE_UNIT;
	}

	// 3. Browser locale detection
	return detectDistanceUnit();
}

/**
 * Format a distance in meters to the appropriate unit.
 *
 * Imperial:
 * - Under 0.1 miles (161m): show feet, rounded to nearest 10 → "330 ft"
 * - 0.1+ miles: show miles with 1 decimal → "1.5 miles"
 *
 * Metric:
 * - Under 1000m: show meters, rounded → "467 m"
 * - 1000m+: show km with 1 decimal → "1.5 km"
 *
 * @param {number} meters - Distance in meters
 * @param {string} unit - 'metric' or 'imperial'
 * @param {function} translator - Translation function ($t from svelte-i18n)
 * @param {string|null} [locale] - Active locale for the number ($locale from svelte-i18n)
 * @returns {string} - Formatted distance string
 */
export function formatDistance(meters, unit, translator, locale) {
	const number = new Intl.NumberFormat(locale || undefined, { maximumFractionDigits: 1 });
	if (unit === UNIT_IMPERIAL) {
		const miles = meters / METERS_PER_MILE;

		if (miles < 0.1) {
			// Show feet, rounded to nearest 10
			const feet = Math.round(meters / METERS_PER_FOOT / 10) * 10;
			return `${number.format(feet)} ${translator('units.feet')}`;
		} else {
			// Show miles with 1 decimal
			const milesRounded = Math.round(miles * 10) / 10;
			const unitKey = milesRounded === 1 ? 'units.mile' : 'units.miles';
			return `${number.format(milesRounded)} ${translator(unitKey)}`;
		}
	} else {
		// Metric
		const roundedMeters = Math.round(meters);
		if (roundedMeters < 1000) {
			// Show meters, rounded
			return `${number.format(roundedMeters)} ${translator('units.meters')}`;
		} else {
			// Show km with 1 decimal
			const km = Math.round((meters / 1000) * 10) / 10;
			return `${number.format(km)} ${translator('units.kilometers')}`;
		}
	}
}

// `amount` and `unitKey` build the label; `value` is the distance in meters.
const IMPERIAL_WALK_OPTIONS = [
	{ amount: 0.25, unitKey: 'units.mile', value: 402 },
	{ amount: 0.5, unitKey: 'units.mile', value: 805 },
	{ amount: 1, unitKey: 'units.mile', value: 1609 },
	{ amount: 2, unitKey: 'units.miles', value: 3219 },
	{ amount: 3, unitKey: 'units.miles', value: 4828 }
];

const METRIC_WALK_OPTIONS = [
	{ amount: 400, unitKey: 'units.meters', value: 400 },
	{ amount: 800, unitKey: 'units.meters', value: 800 },
	{ amount: 1.5, unitKey: 'units.kilometers', value: 1500 },
	{ amount: 3, unitKey: 'units.kilometers', value: 3000 },
	{ amount: 5, unitKey: 'units.kilometers', value: 5000 }
];

// English unit names, used when no translator is passed.
const ENGLISH_UNITS = {
	'units.mile': 'mile',
	'units.miles': 'miles',
	'units.meters': 'm',
	'units.kilometers': 'km'
};

const FRACTIONS = new Map([
	[0.25, '¼'],
	[0.5, '½']
]);

/**
 * Format a walk distance label, e.g. "2 miles", "2 millas" or "1,5 km".
 *
 * @param {number} amount - Number to show, in the unit named by unitKey
 * @param {string} unitKey - i18n key of the unit (e.g. 'units.miles')
 * @param {function} [translator] - Translation function ($t from svelte-i18n)
 * @param {string|null} [locale] - Active locale for the number ($locale from svelte-i18n)
 * @returns {string}
 */
function formatWalkAmount(amount, unitKey, translator = (key) => ENGLISH_UNITS[key], locale) {
	const number =
		FRACTIONS.get(amount) ??
		new Intl.NumberFormat(locale || undefined, { maximumFractionDigits: 1 }).format(amount);
	return `${number} ${translator(unitKey)}`;
}

/**
 * Get walk distance options for the given unit system.
 *
 * Imperial: ¼ mi, ½ mi, 1 mi, 2 mi, 3 mi
 * Metric: 400 m, 800 m, 1.5 km, 3 km, 5 km
 *
 * @param {string} unit - 'metric' or 'imperial'
 * @param {function} [translator] - Translation function ($t from svelte-i18n)
 * @param {string|null} [locale] - Active locale for the number ($locale from svelte-i18n)
 * @returns {Array<{label: string, value: number}>} - Options array
 */
export function getWalkDistanceOptions(unit, translator, locale) {
	const options = unit === UNIT_IMPERIAL ? IMPERIAL_WALK_OPTIONS : METRIC_WALK_OPTIONS;
	return options.map(({ amount, unitKey, value }) => ({
		label: formatWalkAmount(amount, unitKey, translator, locale),
		value
	}));
}

/**
 * Resolve a walk distance to a value that matches one of the unit's select options.
 * If the distance already matches an option, it is returned unchanged; otherwise the
 * closest option value is used.
 *
 * @param {number} meters - Distance in meters
 * @param {string} unit - Target unit system ('metric' or 'imperial')
 * @returns {number} - Matching or snapped option value
 */
export function resolveWalkDistanceForUnit(meters, unit) {
	const options = getWalkDistanceOptions(unit);
	if (options.some((option) => option.value === meters)) {
		return meters;
	}
	return snapToClosestOption(meters, unit);
}

/**
 * Snap a distance value to the closest option in the given unit system.
 * Useful when switching between unit systems to find the closest equivalent.
 *
 * @param {number} meters - Current distance in meters
 * @param {string} unit - Target unit system ('metric' or 'imperial')
 * @returns {number} - Value of the closest option in the target system
 */
export function snapToClosestOption(meters, unit) {
	const options = getWalkDistanceOptions(unit);

	let closest = options[0].value;
	let minDiff = Math.abs(meters - options[0].value);

	for (const option of options) {
		const diff = Math.abs(meters - option.value);
		if (diff < minDiff) {
			minDiff = diff;
			closest = option.value;
		}
	}

	return closest;
}

/**
 * Format walk distance for display based on unit.
 *
 * @param {number} meters - Distance in meters
 * @param {string} unit - 'metric' or 'imperial'
 * @param {function} [translator] - Translation function ($t from svelte-i18n)
 * @param {string|null} [locale] - Active locale for the number ($locale from svelte-i18n)
 * @returns {string} - Formatted label (e.g., "1 mile" or "1.5 km")
 */
export function formatWalkDistanceLabel(meters, unit, translator, locale) {
	const options = getWalkDistanceOptions(unit, translator, locale);
	const option = options.find((opt) => opt.value === meters);

	if (option) {
		return option.label;
	}

	// Fallback: format the value
	if (unit === UNIT_IMPERIAL) {
		const miles = Math.round((meters / METERS_PER_MILE) * 10) / 10;
		const unitKey = miles === 1 ? 'units.mile' : 'units.miles';
		return formatWalkAmount(miles, unitKey, translator, locale);
	} else {
		const roundedMeters = Math.round(meters);
		if (roundedMeters < 1000) {
			return formatWalkAmount(roundedMeters, 'units.meters', translator, locale);
		}
		const km = Math.round((meters / 1000) * 10) / 10;
		return formatWalkAmount(km, 'units.kilometers', translator, locale);
	}
}
