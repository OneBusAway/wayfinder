/* eslint-disable no-restricted-syntax */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock the OBA SDK
const mockAgenciesWithCoverageList = vi.fn();
const mockRoutesForAgencyList = vi.fn();
const mockCalculateBoundsFromAgencies = vi.fn();

const mockEnv = vi.hoisted(() => ({
	PRIVATE_OBA_AGENCY_FILTER: ''
}));

vi.mock('$env/dynamic/private', () => ({
	get env() {
		return mockEnv;
	}
}));

vi.mock('$lib/obaSdk.js', () => ({
	default: {
		agenciesWithCoverage: {
			list: (...args) => mockAgenciesWithCoverageList(...args)
		},
		routesForAgency: {
			list: (...args) => mockRoutesForAgencyList(...args)
		}
	}
}));

// Mock mathUtils
vi.mock('$lib/mathUtils.js', () => ({
	calculateBoundsFromAgencies: (...args) => mockCalculateBoundsFromAgencies(...args)
}));

describe('serverCache', () => {
	const mockAgencies = [
		{
			agencyId: 'agency1',
			name: 'Test Agency 1',
			lat: 47.6062,
			lon: -122.3321,
			latSpan: 1.0,
			lonSpan: 1.0
		},
		{
			agencyId: 'agency2',
			name: 'Test Agency 2',
			lat: 47.5,
			lon: -122.5,
			latSpan: 0.5,
			lonSpan: 0.5
		}
	];

	const mockBounds = {
		north: 48.1062,
		south: 47.0,
		east: -121.8321,
		west: -123.0
	};

	const mockRoutes1 = [
		{
			id: 'route1',
			agencyId: 'agency1',
			shortName: '1',
			longName: 'Route 1'
		},
		{
			id: 'route2',
			agencyId: 'agency1',
			shortName: '2',
			longName: 'Route 2'
		}
	];

	const mockRoutes2 = [
		{
			id: 'route3',
			agencyId: 'agency2',
			shortName: '3',
			longName: 'Route 3'
		}
	];

	const mockAgencyReferences = [
		{ id: 'agency1', name: 'Test Agency 1' },
		{ id: 'agency2', name: 'Test Agency 2' }
	];

	beforeEach(async () => {
		// Reset agency filter to default (disabled)
		mockEnv.PRIVATE_OBA_AGENCY_FILTER = '';

		// Reset all mocks before each test
		vi.clearAllMocks();

		// Setup default mock implementations
		mockAgenciesWithCoverageList.mockResolvedValue({
			data: {
				list: mockAgencies
			}
		});

		mockCalculateBoundsFromAgencies.mockReturnValue(mockBounds);

		mockRoutesForAgencyList.mockImplementation((agencyId) => {
			if (agencyId === 'agency1') {
				return Promise.resolve({
					data: {
						list: mockRoutes1,
						references: {
							agencies: mockAgencyReferences
						}
					}
				});
			} else if (agencyId === 'agency2') {
				return Promise.resolve({
					data: {
						list: mockRoutes2,
						references: {
							agencies: mockAgencyReferences
						}
					}
				});
			}
			return Promise.resolve({
				data: {
					list: [],
					references: {
						agencies: []
					}
				}
			});
		});

		// Reset module to clear cache between tests
		vi.resetModules();

		// Import and clear cache to ensure clean state
		const { clearCache } = await import('$lib/serverCache.js');
		clearCache();
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	describe('preloadRoutesData', () => {
		it('should fetch and cache routes data on first call', async () => {
			const { preloadRoutesData, getRoutesCache, getAgenciesCache, getBoundsCache, getCacheState } =
				await import('$lib/serverCache.js');

			await preloadRoutesData();

			// Verify API calls were made
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(1);
			expect(mockRoutesForAgencyList).toHaveBeenCalledTimes(2);
			expect(mockRoutesForAgencyList).toHaveBeenCalledWith('agency1');
			expect(mockRoutesForAgencyList).toHaveBeenCalledWith('agency2');

			// Verify bounds calculation
			expect(mockCalculateBoundsFromAgencies).toHaveBeenCalledWith(mockAgencies);

			// Verify caches are populated
			expect(getAgenciesCache()).toEqual(mockAgencies);
			expect(getBoundsCache()).toEqual(mockBounds);
			expect(getCacheState()).toBe('loaded');

			const routes = getRoutesCache();
			expect(routes).toHaveLength(3);
			expect(routes).toEqual(expect.arrayContaining([...mockRoutes1, ...mockRoutes2]));
		});

		it('should not refetch data on subsequent calls (caching)', async () => {
			const { preloadRoutesData } = await import('$lib/serverCache.js');

			await preloadRoutesData();
			await preloadRoutesData();
			await preloadRoutesData();

			// Should only call API once
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(1);
			expect(mockRoutesForAgencyList).toHaveBeenCalledTimes(2);
		});

		it('should attach agency info to routes', async () => {
			const { preloadRoutesData, getRoutesCache } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			const routes = getRoutesCache();
			const route1 = routes.find((r) => r.id === 'route1');

			expect(route1.agencyInfo).toEqual({
				id: 'agency1',
				name: 'Test Agency 1'
			});
		});

		it('should handle API errors gracefully', async () => {
			mockAgenciesWithCoverageList.mockRejectedValue(new Error('API Error'));

			const { preloadRoutesData, getRoutesCache, getCacheState } = await import(
				'$lib/serverCache.js'
			);

			// Should not throw
			await expect(preloadRoutesData()).resolves.not.toThrow();

			// Cache should be null and state should be error
			expect(getRoutesCache()).toBeNull();
			expect(getCacheState()).toBe('error');
		});

		it('should log errors to console with enhanced context', async () => {
			const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			mockAgenciesWithCoverageList.mockRejectedValue(new Error('API Error'));

			const { preloadRoutesData } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			expect(consoleErrorSpy).toHaveBeenCalledWith(
				'Error fetching routes:',
				expect.objectContaining({
					error: 'API Error',
					stack: expect.any(String),
					timestamp: expect.any(String)
				})
			);

			consoleErrorSpy.mockRestore();
		});

		it('should handle concurrent calls without duplicate API requests', async () => {
			const { preloadRoutesData } = await import('$lib/serverCache.js');

			// Call preloadRoutesData multiple times concurrently
			await Promise.all([preloadRoutesData(), preloadRoutesData(), preloadRoutesData()]);

			// Should only call API once despite concurrent requests
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(1);
			expect(mockRoutesForAgencyList).toHaveBeenCalledTimes(2);
		});

		it('should force refresh when forceRefresh is true', async () => {
			const { preloadRoutesData } = await import('$lib/serverCache.js');

			await preloadRoutesData();
			await preloadRoutesData(true); // Force refresh

			// Should call API twice
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(2);
			expect(mockRoutesForAgencyList).toHaveBeenCalledTimes(4);
		});

		it('should refresh stale cache after TTL expires', async () => {
			vi.useFakeTimers();

			const { preloadRoutesData } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			// Fast-forward 1 hour + 1ms to exceed TTL
			vi.advanceTimersByTime(3600001);

			await preloadRoutesData();

			// Should call API twice due to stale cache
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(2);

			vi.useRealTimers();
		});
	});

	describe('getRoutesCache', () => {
		it('should return null when cache is empty', async () => {
			const { getRoutesCache } = await import('$lib/serverCache.js');

			expect(getRoutesCache()).toBeNull();
		});

		it('should return cached routes after successful preload', async () => {
			const { preloadRoutesData, getRoutesCache } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			const routes = getRoutesCache();
			expect(routes).toHaveLength(3);
			expect(routes[0]).toHaveProperty('id');
			expect(routes[0]).toHaveProperty('agencyId');
			expect(routes[0]).toHaveProperty('shortName');
			expect(routes[0]).toHaveProperty('longName');
			expect(routes[0]).toHaveProperty('agencyInfo');
		});
	});

	describe('getAgenciesCache', () => {
		it('should return null when cache is empty', async () => {
			const { getAgenciesCache } = await import('$lib/serverCache.js');

			expect(getAgenciesCache()).toBeNull();
		});

		it('should return cached agencies after successful preload', async () => {
			const { preloadRoutesData, getAgenciesCache } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			const agencies = getAgenciesCache();
			expect(agencies).toEqual(mockAgencies);
		});
	});

	describe('getBoundsCache', () => {
		it('should return null when cache is empty', async () => {
			const { getBoundsCache } = await import('$lib/serverCache.js');

			expect(getBoundsCache()).toBeNull();
		});

		it('should return cached bounds after successful preload', async () => {
			const { preloadRoutesData, getBoundsCache } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			const bounds = getBoundsCache();
			expect(bounds).toEqual(mockBounds);
		});

		it('should use bounds calculated from agencies', async () => {
			const { preloadRoutesData, getBoundsCache } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			expect(mockCalculateBoundsFromAgencies).toHaveBeenCalledWith(mockAgencies);
			expect(getBoundsCache()).toEqual(mockBounds);
		});
	});

	describe('getCacheState', () => {
		it('should return "uninitialized" when cache is empty', async () => {
			const { getCacheState } = await import('$lib/serverCache.js');

			expect(getCacheState()).toBe('uninitialized');
		});

		it('should return "loaded" after successful preload', async () => {
			const { preloadRoutesData, getCacheState } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			expect(getCacheState()).toBe('loaded');
		});

		it('should return "error" after failed preload', async () => {
			mockAgenciesWithCoverageList.mockRejectedValue(new Error('API Error'));

			const { preloadRoutesData, getCacheState } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			expect(getCacheState()).toBe('error');
		});
	});

	describe('getCacheTimestamp', () => {
		it('should return null when cache is empty', async () => {
			const { getCacheTimestamp } = await import('$lib/serverCache.js');

			expect(getCacheTimestamp()).toBeNull();
		});

		it('should return timestamp after successful preload', async () => {
			const { preloadRoutesData, getCacheTimestamp } = await import('$lib/serverCache.js');

			const before = Date.now();
			await preloadRoutesData();
			const after = Date.now();

			const timestamp = getCacheTimestamp();
			expect(timestamp).toBeGreaterThanOrEqual(before);
			expect(timestamp).toBeLessThanOrEqual(after);
		});

		it('should return null after failed preload', async () => {
			mockAgenciesWithCoverageList.mockRejectedValue(new Error('API Error'));

			const { preloadRoutesData, getCacheTimestamp } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			expect(getCacheTimestamp()).toBeNull();
		});
	});

	describe('clearCache', () => {
		it('should clear all cached data', async () => {
			const {
				preloadRoutesData,
				clearCache,
				getRoutesCache,
				getAgenciesCache,
				getBoundsCache,
				getCacheState,
				getCacheTimestamp
			} = await import('$lib/serverCache.js');

			await preloadRoutesData();

			// Verify cache is populated
			expect(getRoutesCache()).not.toBeNull();
			expect(getAgenciesCache()).not.toBeNull();
			expect(getBoundsCache()).not.toBeNull();
			expect(getCacheState()).toBe('loaded');
			expect(getCacheTimestamp()).not.toBeNull();

			clearCache();

			// Verify cache is cleared
			expect(getRoutesCache()).toBeNull();
			expect(getAgenciesCache()).toBeNull();
			expect(getBoundsCache()).toBeNull();
			expect(getCacheState()).toBe('uninitialized');
			expect(getCacheTimestamp()).toBeNull();
		});
	});

	describe('route flattening and aggregation', () => {
		it('should flatten routes from multiple agencies into single array', async () => {
			const { preloadRoutesData, getRoutesCache } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			const routes = getRoutesCache();

			// Should have routes from both agencies
			const agency1Routes = routes.filter((r) => r.agencyId === 'agency1');
			const agency2Routes = routes.filter((r) => r.agencyId === 'agency2');

			expect(agency1Routes).toHaveLength(2);
			expect(agency2Routes).toHaveLength(1);
		});

		it('should handle agencies with no routes', async () => {
			mockRoutesForAgencyList.mockResolvedValue({
				data: {
					list: [],
					references: {
						agencies: []
					}
				}
			});

			const { preloadRoutesData, getRoutesCache } = await import('$lib/serverCache.js');

			await preloadRoutesData();

			const routes = getRoutesCache();
			expect(routes).toEqual([]);
		});
	});

	describe('timeout and cooldown behaviour', () => {
		it('cold-start timeout: resolves without hanging, cache stays null, state is error', async () => {
			vi.useFakeTimers();

			// Never-resolving fetch simulates a hung OBA server
			mockAgenciesWithCoverageList.mockImplementation(() => new Promise(() => {}));

			const { preloadRoutesData, getRoutesCache, getCacheState } = await import(
				'$lib/serverCache.js'
			);

			const preloadPromise = preloadRoutesData();
			// Fire the 15-second timeout
			await vi.advanceTimersByTimeAsync(15_000);
			await preloadPromise;

			expect(getRoutesCache()).toBeNull();
			expect(getCacheState()).toBe('error');

			vi.useRealTimers();
		});

		it('cold-start timeout: no duplicate fetch is started (initializationPromise kept)', async () => {
			vi.useFakeTimers();

			mockAgenciesWithCoverageList.mockImplementation(() => new Promise(() => {}));

			const { preloadRoutesData, getCacheState } = await import('$lib/serverCache.js');

			// First call times out
			const p1 = preloadRoutesData();
			await vi.advanceTimersByTimeAsync(15_000);
			await p1;

			expect(getCacheState()).toBe('error');

			// Second call within cooldown — should return immediately without a new fetch
			await preloadRoutesData();

			// The hung mock was only called once (the original cold-start call)
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(1);

			vi.useRealTimers();
		});

		it('error cooldown: logs debug message and returns early within cooldown window', async () => {
			vi.useFakeTimers();
			const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

			mockAgenciesWithCoverageList.mockImplementation(() => new Promise(() => {}));

			const { preloadRoutesData } = await import('$lib/serverCache.js');

			// Trigger a timeout so lastErrorTime is set
			const p1 = preloadRoutesData();
			await vi.advanceTimersByTimeAsync(15_000);
			await p1;

			// Within the 30s cooldown window
			vi.advanceTimersByTime(10_000);
			await preloadRoutesData();

			expect(debugSpy).toHaveBeenCalledWith(
				'[serverCache] Within error cooldown — skipping refresh'
			);
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(1);

			debugSpy.mockRestore();
			vi.useRealTimers();
		});

		it('stale-while-revalidate: returns immediately with stale data while background refresh runs', async () => {
			vi.useFakeTimers();

			const { preloadRoutesData, getRoutesCache, getCacheState } = await import(
				'$lib/serverCache.js'
			);

			// Populate cache with a successful fetch
			await preloadRoutesData();
			expect(getCacheState()).toBe('loaded');
			const staleRoutes = getRoutesCache();
			expect(staleRoutes).not.toBeNull();

			// Advance past TTL
			vi.advanceTimersByTime(3_600_001);

			// Make the background refresh hang so we can verify we didn't block on it
			mockAgenciesWithCoverageList.mockImplementation(() => new Promise(() => {}));

			// SWR: should return immediately even though background fetch hangs
			await preloadRoutesData();

			// Stale data is still available
			expect(getRoutesCache()).toEqual(staleRoutes);

			vi.useRealTimers();
		});

		it('background fetch resolves after timeout and populates cache', async () => {
			vi.useFakeTimers();

			let resolveFetch;
			mockAgenciesWithCoverageList.mockImplementation(
				() =>
					new Promise((resolve) => {
						resolveFetch = resolve;
					})
			);

			const { preloadRoutesData, getCacheState, getRoutesCache } = await import(
				'$lib/serverCache.js'
			);

			const preloadPromise = preloadRoutesData();
			// Fire the 15-second cold-start timeout
			await vi.advanceTimersByTimeAsync(15_000);
			await preloadPromise;

			expect(getCacheState()).toBe('error');
			expect(getRoutesCache()).toBeNull();

			// Now let the background fetch complete successfully
			resolveFetch({ data: { list: mockAgencies } });

			// Flush microtasks so the .then()/.finally() chain runs to completion
			for (let i = 0; i < 8; i++) await Promise.resolve();

			expect(getCacheState()).toBe('loaded');
			expect(getRoutesCache()).not.toBeNull();

			vi.useRealTimers();
		});

		it('second caller returns immediately via timedOut flag while background fetch is in flight', async () => {
			vi.useFakeTimers();

			let resolveFetch;

			mockAgenciesWithCoverageList.mockImplementation(
				() =>
					new Promise((resolve) => {
						resolveFetch = resolve;
					})
			);

			const { preloadRoutesData, getCacheState } = await import('$lib/serverCache.js');

			const p1 = preloadRoutesData();

			await vi.advanceTimersByTimeAsync(15_000);
			await p1;

			expect(getCacheState()).toBe('error');

			await preloadRoutesData();

			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(1);

			resolveFetch({ data: { list: [] } });

			for (let i = 0; i < 8; i++) {
				await Promise.resolve();
			}

			vi.useRealTimers();
		});

		it('cooldown expiry allows retry after ERROR_RETRY_DELAY', async () => {
			vi.useFakeTimers();
			const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

			let rejectFetch;
			mockAgenciesWithCoverageList.mockImplementation(
				() =>
					new Promise((_, reject) => {
						rejectFetch = reject;
					})
			);

			const { preloadRoutesData } = await import('$lib/serverCache.js');

			// First call: times out at 15s, sets lastErrorTime
			const p1 = preloadRoutesData();
			await vi.advanceTimersByTimeAsync(15_000);
			await p1;

			// Within cooldown: should not trigger a new fetch
			await preloadRoutesData();
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(1);

			// Clear initializationPromise by letting the background fetch fail
			rejectFetch(new Error('background failure'));
			for (let i = 0; i < 4; i++) await Promise.resolve();

			// Advance past ERROR_RETRY_DELAY (30s)
			vi.advanceTimersByTime(30_001);

			// After cooldown: a new fetch attempt should be made
			mockAgenciesWithCoverageList.mockResolvedValue({ data: { list: [] } });
			await preloadRoutesData();

			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(2);

			consoleErrorSpy.mockRestore();
			vi.useRealTimers();
		});
		it('failed background refresh keeps the stale data and waits out the cooldown', async () => {
			vi.useFakeTimers();
			const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

			const { preloadRoutesData, getRoutesCache, getAgenciesCache, getBoundsCache } = await import(
				'$lib/serverCache.js'
			);
			await preloadRoutesData();
			const staleRoutes = getRoutesCache();
			const staleAgencies = getAgenciesCache();
			const staleBounds = getBoundsCache();

			vi.advanceTimersByTime(3_600_001);
			mockAgenciesWithCoverageList.mockRejectedValue(new Error('OBA down'));
			await preloadRoutesData();
			await vi.advanceTimersByTimeAsync(0);

			expect(getRoutesCache()).toBe(staleRoutes);
			expect(getAgenciesCache()).toBe(staleAgencies);
			expect(getBoundsCache()).toBe(staleBounds);

			// Within the cooldown: no new refresh, even though the data is still stale
			await preloadRoutesData();
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(2);

			// After the cooldown: retries in the background
			vi.advanceTimersByTime(30_001);
			await preloadRoutesData();
			await vi.advanceTimersByTimeAsync(0);
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(3);
			expect(getRoutesCache()).toBe(staleRoutes);

			errorSpy.mockRestore();
			vi.useRealTimers();
		});

		it('refresh that returns no routes keeps the stale data and waits out the cooldown', async () => {
			vi.useFakeTimers();
			const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

			const { preloadRoutesData, getRoutesCache, getAgenciesCache, getBoundsCache, getCacheState } =
				await import('$lib/serverCache.js');
			await preloadRoutesData();
			const staleRoutes = getRoutesCache();
			const staleAgencies = getAgenciesCache();
			const staleBounds = getBoundsCache();

			vi.advanceTimersByTime(3_600_001);
			mockAgenciesWithCoverageList.mockResolvedValue({ data: { list: [] } });
			await preloadRoutesData();
			await vi.advanceTimersByTimeAsync(0);

			expect(getRoutesCache()).toBe(staleRoutes);
			expect(getAgenciesCache()).toBe(staleAgencies);
			expect(getBoundsCache()).toBe(staleBounds);
			expect(getCacheState()).toBe('error');
			expect(warnSpy).toHaveBeenCalledWith(
				'[serverCache] Refresh returned no routes — keeping 3 cached routes'
			);

			await preloadRoutesData();
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(2);

			warnSpy.mockRestore();
			vi.useRealTimers();
		});

		it('refresh that returns no routes is accepted when the cache is already empty', async () => {
			vi.useFakeTimers();
			mockAgenciesWithCoverageList.mockResolvedValue({ data: { list: [] } });

			const { preloadRoutesData, getRoutesCache, getCacheState } = await import(
				'$lib/serverCache.js'
			);
			await preloadRoutesData();
			const emptyRoutes = getRoutesCache();
			expect(emptyRoutes).toEqual([]);

			vi.advanceTimersByTime(3_600_001);
			await preloadRoutesData();
			await vi.advanceTimersByTimeAsync(0);

			expect(getRoutesCache()).not.toBe(emptyRoutes);
			expect(getCacheState()).toBe('loaded');

			vi.useRealTimers();
		});

		it('forceRefresh bypasses the error cooldown', async () => {
			const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			mockAgenciesWithCoverageList.mockRejectedValueOnce(new Error('OBA down'));

			const { preloadRoutesData, getRoutesCache, getCacheState } = await import(
				'$lib/serverCache.js'
			);
			await preloadRoutesData();
			expect(getCacheState()).toBe('error');

			await preloadRoutesData(true);

			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(2);
			expect(getCacheState()).toBe('loaded');
			expect(getRoutesCache()).toHaveLength(3);

			errorSpy.mockRestore();
		});

		it("concurrent cold-start callers share the first caller's deadline", async () => {
			vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
			const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
			mockAgenciesWithCoverageList.mockImplementation(() => new Promise(() => {}));

			const { preloadRoutesData, getCacheState } = await import('$lib/serverCache.js');

			let firstDone = false;
			const first = preloadRoutesData().then(() => (firstDone = true));
			await vi.advanceTimersByTimeAsync(14_000);

			// Joins 1s before the deadline: waits 1s, not a fresh 15s
			let secondDone = false;
			const second = preloadRoutesData().then(() => (secondDone = true));

			await vi.advanceTimersByTimeAsync(999);
			expect(firstDone).toBe(false);
			expect(secondDone).toBe(false);

			await vi.advanceTimersByTimeAsync(1);
			await first;
			await second;
			expect(secondDone).toBe(true);
			expect(getCacheState()).toBe('error');
			expect(mockAgenciesWithCoverageList).toHaveBeenCalledTimes(1);
			expect(warnSpy).toHaveBeenCalledTimes(1);
			expect(warnSpy).toHaveBeenCalledWith(
				'[serverCache] Routes fetch still running after 15000ms — not waiting for it'
			);

			warnSpy.mockRestore();
			vi.useRealTimers();
		});
	});

	describe('agency filtering', () => {
		it('should only fetch routes for filtered agency when PRIVATE_OBA_AGENCY_FILTER is set', async () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = 'agency1';

			const { preloadRoutesData } = await import('$lib/serverCache.js');
			await preloadRoutesData();

			expect(mockRoutesForAgencyList).toHaveBeenCalledTimes(1);
			expect(mockRoutesForAgencyList).toHaveBeenCalledWith('agency1');
			expect(mockRoutesForAgencyList).not.toHaveBeenCalledWith('agency2');
		});

		it('should only cache filtered agency routes', async () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = 'agency1';

			const { preloadRoutesData, getRoutesCache } = await import('$lib/serverCache.js');
			await preloadRoutesData();

			const routes = getRoutesCache();
			expect(routes).toHaveLength(2);
			expect(routes.every((r) => r.agencyId === 'agency1')).toBe(true);
		});

		it('should only cache filtered agencies', async () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = 'agency1';

			const { preloadRoutesData, getAgenciesCache } = await import('$lib/serverCache.js');
			await preloadRoutesData();

			const agencies = getAgenciesCache();
			expect(agencies).toHaveLength(1);
			expect(agencies[0].agencyId).toBe('agency1');
		});

		it('should compute bounds from only filtered agencies', async () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = 'agency1';

			const { preloadRoutesData } = await import('$lib/serverCache.js');
			await preloadRoutesData();

			expect(mockCalculateBoundsFromAgencies).toHaveBeenCalledWith([
				expect.objectContaining({ agencyId: 'agency1' })
			]);
		});

		it('should log error when filter matches zero agencies', async () => {
			const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = 'nonexistent';

			const { preloadRoutesData } = await import('$lib/serverCache.js');
			await preloadRoutesData();

			expect(consoleErrorSpy).toHaveBeenCalledWith(
				expect.stringContaining('PRIVATE_OBA_AGENCY_FILTER'),
				expect.objectContaining({
					configured: expect.any(Array),
					available: expect.any(Array)
				})
			);

			consoleErrorSpy.mockRestore();
		});

		it('should fetch all agencies when filter is empty (default behavior)', async () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = '';

			const { preloadRoutesData, getRoutesCache } = await import('$lib/serverCache.js');
			await preloadRoutesData();

			expect(mockRoutesForAgencyList).toHaveBeenCalledTimes(2);
			expect(mockRoutesForAgencyList).toHaveBeenCalledWith('agency1');
			expect(mockRoutesForAgencyList).toHaveBeenCalledWith('agency2');

			const routes = getRoutesCache();
			expect(routes).toHaveLength(3);
		});
	});
});
