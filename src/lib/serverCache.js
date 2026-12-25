/* eslint-disable no-restricted-syntax */
import oba from '$lib/obaSdk.js';
import { calculateBoundsFromAgencies } from '$lib/mathUtils.js';
import { getAgencyFilter } from '$lib/agencyFilter.js';

/**
 * @typedef {Object} Agency
 * @property {string} agencyId
 * @property {string} name
 * @property {number} lat
 * @property {number} lon
 * @property {number} latSpan
 * @property {number} lonSpan
 */

/**
 * @typedef {Object} Route
 * @property {string} id
 * @property {string} agencyId
 * @property {string} shortName
 * @property {string} longName
 * @property {Object} [agencyInfo]
 */

/**
 * @typedef {Object} Bounds
 * @property {number} north
 * @property {number} south
 * @property {number} east
 * @property {number} west
 */

/**
 * @typedef {'uninitialized' | 'loading' | 'loaded' | 'error'} CacheState
 */

/** @type {Route[] | null} */
let routesCache = null;

/** @type {Agency[] | null} */
let agenciesCache = null;

/** @type {Bounds | null} */
let boundsCache = null;

/** @type {number | null} */
let cacheTimestamp = null;

/** @type {CacheState} */
let cacheState = 'uninitialized';

/** @type {Promise<void> | null} */
let initializationPromise = null;

/** @type {boolean} */
let timedOut = false;

// Cache TTL: 1 hour
const CACHE_TTL = 3600000;

// Maximum wait for OBA before unblocking requests. Every caller waiting on the
// same fetch shares one deadline, so none waits longer than this.
const FETCH_TIMEOUT = 15_000;

// After a failed or timed-out fetch, minimum gap before trying again
const ERROR_RETRY_DELAY = 30_000;

/** @type {number | null} */
let lastErrorTime = null;

/** When the in-flight fetch's waiting callers give up (ms since epoch) */
let fetchDeadline = 0;

/**
 * Races a promise against a timeout. The timeout timer is always cleared
 * regardless of which side wins, preventing timer leaks with fake timers.
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {string} label
 * @returns {Promise<T>}
 */
function withTimeout(promise, ms, label) {
	let timeoutId;
	const timeoutPromise = new Promise((_, reject) => {
		timeoutId = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
	});
	return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timeoutId));
}

/**
 * Fetches agencies and their routes from the OBA API. Nothing is cached here:
 * the caller decides whether the result is good enough to replace the cache.
 * @returns {Promise<{ agencies: Agency[], bounds: Bounds, routes: Route[] } | null>}
 *   null if any request failed
 */
async function fetchRoutesData() {
	try {
		const agenciesResponse = await oba.agenciesWithCoverage.list();
		const allAgencies = agenciesResponse.data.list;
		const agencyFilter = getAgencyFilter();
		const agencies = agencyFilter
			? allAgencies.filter((a) => agencyFilter.has(a.agencyId))
			: allAgencies;

		if (agencyFilter && agencies.length === 0) {
			console.error(
				'PRIVATE_OBA_AGENCY_FILTER is configured but matches no available agencies. All data will be empty.',
				{
					configured: [...agencyFilter],
					available: allAgencies.map((a) => a.agencyId)
				}
			);
		}

		const routesPromises = agencies.map(async (agency) => {
			const routesResponse = await oba.routesForAgency.list(encodeURIComponent(agency.agencyId));
			const routes = routesResponse.data.list;
			const references = routesResponse.data.references;

			const agencyReferenceMap = new Map(references.agencies.map((agency) => [agency.id, agency]));

			routes.forEach((route) => {
				route.agencyInfo = agencyReferenceMap.get(route.agencyId);
			});

			return routes;
		});

		const routes = await Promise.all(routesPromises);
		return { agencies, bounds: calculateBoundsFromAgencies(agencies), routes: routes.flat() };
	} catch (error) {
		console.error('Error fetching routes:', {
			error: error.message,
			stack: error.stack,
			timestamp: new Date().toISOString()
		});
		return null;
	}
}

/**
 * Waits for the in-flight fetch until its shared deadline. The fetch itself
 * keeps running after a timeout and fills the cache when it finishes.
 * @returns {Promise<void>}
 */
async function waitForInFlightFetch() {
	try {
		await withTimeout(
			initializationPromise,
			Math.max(0, fetchDeadline - performance.now()),
			'OBA routes fetch'
		);
	} catch {
		// Only the timeout can reject: a failed fetch resolves to null.
		// The first caller to give up records it; the rest stay quiet.
		if (!timedOut) {
			console.warn(
				`[serverCache] Routes fetch still running after ${FETCH_TIMEOUT}ms — not waiting for it`
			);
			cacheState = 'error';
			lastErrorTime = Date.now();
			timedOut = true;
		}
	}
}

/**
 * Preloads routes data into cache with TTL support.
 *
 * Stale-while-revalidate: when cached data exists but is past TTL, a background
 * refresh is kicked off and the caller returns immediately so HTTP requests are
 * not blocked. On a cold start (no data at all) or a forced refresh, callers
 * wait for the fetch until FETCH_TIMEOUT after it started, preventing an
 * indefinitely-hanging handle hook when the OBA server is slow or unavailable.
 *
 * A failed refresh, or one that returns no routes when routes are cached, keeps
 * the cached data. After a failure, refreshes pause for ERROR_RETRY_DELAY and
 * any stale data is served meanwhile.
 *
 * @param {boolean} [forceRefresh=false] - Refresh even if the cache is valid or
 *   within the error cooldown
 * @returns {Promise<void>}
 */
export async function preloadRoutesData(forceRefresh = false) {
	const now = Date.now();
	const isStale = cacheTimestamp !== null && now - cacheTimestamp > CACHE_TTL;

	// Fast path: cache is warm
	if (routesCache && !isStale && !forceRefresh) {
		return;
	}

	// Error cooldown: after a failed fetch don't immediately hammer OBA again.
	if (!forceRefresh && lastErrorTime !== null && now - lastErrorTime < ERROR_RETRY_DELAY) {
		console.debug('[serverCache] Within error cooldown — skipping refresh');
		return;
	}

	// A refresh is already in flight
	if (initializationPromise) {
		// Stale-while-revalidate or already timed out: serve existing data without blocking
		if (timedOut || (routesCache && !forceRefresh)) {
			return;
		}
		// Cold start or forced refresh: wait, but no longer than the caller that started it
		await waitForInFlightFetch();
		return;
	}

	// Start a new refresh
	cacheState = 'loading';
	timedOut = false;
	fetchDeadline = performance.now() + FETCH_TIMEOUT;
	initializationPromise = fetchRoutesData()
		.then((result) => {
			// OBA answering with no routes while we hold some is an outage, not real data
			const emptyRefresh = result?.routes.length === 0 && routesCache?.length > 0;
			if (result && !emptyRefresh) {
				routesCache = result.routes;
				agenciesCache = result.agencies;
				boundsCache = result.bounds;
				cacheTimestamp = Date.now();
				cacheState = 'loaded';
				lastErrorTime = null;
			} else {
				if (emptyRefresh) {
					console.warn(
						`[serverCache] Refresh returned no routes — keeping ${routesCache.length} cached routes`
					);
				}
				// Keep any cached data: a failed refresh shouldn't take it away.
				cacheState = 'error';
				lastErrorTime = Date.now();
			}
		})
		.catch((error) => {
			console.error('Error in preloadRoutesData:', error);
			cacheState = 'error';
			lastErrorTime = Date.now();
		})
		.finally(() => {
			initializationPromise = null;
			timedOut = false;
		});

	// Stale-while-revalidate: background refresh started, return immediately
	if (routesCache && !forceRefresh) {
		return;
	}

	// Cold start or forced refresh: wait for the data, capped so the handle hook
	// cannot block all requests when OBA is slow or unreachable. On timeout,
	// initializationPromise is kept: later callers see timedOut and return
	// immediately instead of starting a second fetch, and .finally() resets
	// both once the background fetch settles.
	await waitForInFlightFetch();
}

/**
 * Gets the cached routes data
 * @returns {Route[] | null}
 */
export function getRoutesCache() {
	return routesCache;
}

/**
 * Gets the cached agencies data
 * @returns {Agency[] | null}
 */
export function getAgenciesCache() {
	return agenciesCache;
}

/**
 * Gets the cached bounds data
 * @returns {Bounds | null}
 */
export function getBoundsCache() {
	return boundsCache;
}

/**
 * Gets the current cache state
 * @returns {CacheState}
 */
export function getCacheState() {
	return cacheState;
}

/**
 * Gets the cache timestamp
 * @returns {number | null}
 */
export function getCacheTimestamp() {
	return cacheTimestamp;
}

/**
 * Clears all cached data (useful for testing and manual refresh)
 * @returns {void}
 */
export function clearCache() {
	routesCache = null;
	agenciesCache = null;
	boundsCache = null;
	cacheTimestamp = null;
	cacheState = 'uninitialized';
	initializationPromise = null;
	lastErrorTime = null;
	timedOut = false;
	fetchDeadline = 0;
}
