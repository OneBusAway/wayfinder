/* eslint-disable no-restricted-syntax */
import { writable, derived } from 'svelte/store';
import { browser } from '$app/environment';
import {
	resolveDistanceUnit,
	getWalkDistanceOptions,
	formatWalkDistanceLabel,
	snapToClosestOption,
	resolveWalkDistanceForUnit,
	UNIT_METRIC,
	UNIT_IMPERIAL
} from '$lib/distanceUtils';

// Modal visibility store
export const showTripOptionsModal = writable(false);

// Default walk distance for UI (1 mile in meters)
// Note: This is intentionally different from OTP_DEFAULTS.maxWalkDistance (3 miles)
// which serves as the API fallback. The UI default is more conservative.
export const DEFAULT_WALK_DISTANCE_METERS = 1609;

// Default values
const defaults = {
	// Session-only (not persisted)
	departureType: 'now', // 'now' | 'departAt' | 'arriveBy'
	departureTime: null, // Time string (e.g., "14:30") or null
	departureDate: null, // Date string (e.g., "2026-01-13") or null

	// Persisted in localStorage
	wheelchair: false,
	optimize: 'fastest', // 'fastest' | 'fewestTransfers'
	maxWalkDistance: DEFAULT_WALK_DISTANCE_METERS, // meters (1 mile default)
	distanceUnit: null // null = auto-detect, 'metric', or 'imperial'
};

// Exported so the options modal can reset its local editing copies to the same
// source of truth the store uses. The spread already makes this a separate
// object from `defaults`; Object.freeze additionally stops consumers from
// mutating this exported snapshot.
export const DEFAULT_TRIP_OPTIONS = Object.freeze({ ...defaults });

// Re-export for use by components
export {
	getWalkDistanceOptions,
	snapToClosestOption,
	resolveWalkDistanceForUnit,
	UNIT_METRIC,
	UNIT_IMPERIAL
};

/**
 * When persisting walk distance, map a unit-specific default selection back to the
 * canonical default meters value so auto-detect regions stay forward-compatible.
 *
 * @param {number} meters - Selected distance in meters
 * @param {string} unit - Effective unit system ('metric' or 'imperial')
 * @returns {number}
 */
export function canonicalizeWalkDistance(meters, unit) {
	const resolvedDefault = resolveWalkDistanceForUnit(DEFAULT_WALK_DISTANCE_METERS, unit);
	if (meters === resolvedDefault) {
		return DEFAULT_WALK_DISTANCE_METERS;
	}
	return meters;
}

// Legacy static options - kept for backwards compatibility
// New code should use getWalkDistanceOptions(unit) instead
export const walkDistanceOptions = [
	{ label: '¼ mile', value: 402 },
	{ label: '½ mile', value: 805 },
	{ label: '1 mile', value: 1609 },
	{ label: '2 miles', value: 3219 },
	{ label: '3 miles', value: 4828 }
];

function createTripOptionsStore() {
	// Load persisted values from localStorage
	let persisted = {};
	if (browser) {
		try {
			const storedWheelchair = localStorage.getItem('tripOptions_wheelchair');
			const storedOptimize = localStorage.getItem('tripOptions_optimize');
			const storedMaxWalk = localStorage.getItem('tripOptions_maxWalkDistance');
			const storedDistanceUnit = localStorage.getItem('tripOptions_distanceUnit');

			const parsedMaxWalk = storedMaxWalk ? parseInt(storedMaxWalk, 10) : NaN;
			// Validate distanceUnit is one of the valid values or null
			const validDistanceUnit =
				storedDistanceUnit === UNIT_METRIC || storedDistanceUnit === UNIT_IMPERIAL
					? storedDistanceUnit
					: null;

			persisted = {
				wheelchair: storedWheelchair === 'true',
				optimize: storedOptimize || 'fastest',
				// Handle corrupted localStorage values (NaN, negative, etc.)
				maxWalkDistance:
					!isNaN(parsedMaxWalk) && parsedMaxWalk > 0 ? parsedMaxWalk : DEFAULT_WALK_DISTANCE_METERS,
				distanceUnit: validDistanceUnit
			};
		} catch (error) {
			console.error('Failed to load trip options from localStorage:', error);
		}
	}

	const initial = { ...defaults, ...persisted };
	const { subscribe, set, update } = writable(initial);

	return {
		subscribe,
		set,
		update,

		// Reset only session values (departure time)
		resetSession: () => {
			update((opts) => ({
				...opts,
				departureType: 'now',
				departureTime: null,
				departureDate: null
			}));
		},

		// Update a persisted option (saves to localStorage).
		// Writing the default value clears the key instead of storing it, so the
		// user tracks future changes to the default rather than being pinned to
		// today's value. This is what makes "Reset to defaults" forward-compatible:
		// resetting the draft to defaults and committing removes every key.
		// Returns false on a storage failure; the session value is still updated.
		setPersisted: (key, value) => {
			let persisted = true;
			update((opts) => {
				const newOpts = { ...opts, [key]: value };
				if (
					browser &&
					['wheelchair', 'optimize', 'maxWalkDistance', 'distanceUnit'].includes(key)
				) {
					try {
						if (value === null || value === defaults[key]) {
							localStorage.removeItem(`tripOptions_${key}`);
						} else {
							localStorage.setItem(`tripOptions_${key}`, String(value));
						}
					} catch (error) {
						persisted = false;
						// Persistence is optional: still apply the option for this session.
						console.error('Failed to save trip options to localStorage:', error);
					}
				}
				return newOpts;
			});
			return persisted;
		},

		// Update a session option (not persisted)
		setSession: (key, value) => {
			update((opts) => ({ ...opts, [key]: value }));
		}
	};
}

export const tripOptions = createTripOptionsStore();

/**
 * Derived store that resolves the effective distance unit based on priority chain:
 * 1. User preference (highest priority)
 * 2. Environment variable (deployment default)
 * 3. Browser locale detection
 * 4. Fallback to metric
 */
export const effectiveDistanceUnit = derived(tripOptions, ($tripOptions) => {
	return resolveDistanceUnit($tripOptions.distanceUnit);
});

// Helper to format walk distance for display
// @param {number} meters - Distance in meters
// @param {string} [unit] - Optional unit system. If not provided, uses default (imperial).
// @param {function} [translator] - Translation function ($t)
// @param {string|null} [locale] - Active locale ($locale)
export function formatWalkDistance(meters, unit, translator, locale) {
	// For backwards compatibility, if unit is not provided, use imperial (original behavior)
	const effectiveUnit = unit || UNIT_IMPERIAL;
	return formatWalkDistanceLabel(meters, effectiveUnit, translator, locale);
}
