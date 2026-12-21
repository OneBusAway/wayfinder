/* eslint-disable no-restricted-syntax */
import { describe, it, test, expect, vi, beforeEach, afterEach } from 'vitest';
import {
	buildVehiclePopupData,
	clearVehicleMarkersMap,
	fetchVehicles,
	fetchAndUpdateVehicles,
	fetchAndUpdateVehiclesForRoutes,
	removeVehicleMarkersForRoutes
} from '$lib/vehicleUtils.js';

function tripsResponse(routeId, vehicles) {
	return {
		data: {
			references: { trips: vehicles.map((v) => ({ id: v.tripId, routeId })) },
			list: vehicles.map((v) => ({
				status: {
					activeTripId: v.tripId,
					vehicleId: v.vehicleId,
					position: { lat: 47.6, lon: -122.3 },
					predicted: true,
					orientation: 0
				}
			}))
		}
	};
}

describe('buildVehiclePopupData', () => {
	it('returns popup data with stop name when stopsMap has the nextStop', () => {
		const vehicle = {
			vehicleId: 'v-123',
			lastUpdateTime: 1600000000,
			nextStop: 'stop-abc',
			predicted: true
		};
		const activeTrip = {
			tripHeadsign: 'Downtown'
		};
		const stopsMap = new Map();
		stopsMap.set('stop-abc', { name: 'Main St & 1st Ave' });

		const result = buildVehiclePopupData(vehicle, activeTrip, stopsMap);

		expect(result).toEqual({
			nextDestination: 'Downtown',
			vehicleId: 'v-123',
			lastUpdateTime: 1600000000,
			nextStopName: 'Main St & 1st Ave',
			predicted: true
		});
	});

	it('returns popup data with nextStopName as undefined when stopsMap lacks the nextStop', () => {
		const vehicle = {
			vehicleId: 'v-456',
			lastUpdateTime: 1600000100,
			nextStop: 'stop-unknown',
			predicted: false
		};
		const activeTrip = {
			tripHeadsign: 'Uptown'
		};
		const stopsMap = new Map();

		const result = buildVehiclePopupData(vehicle, activeTrip, stopsMap);

		expect(result).toEqual({
			nextDestination: 'Uptown',
			vehicleId: 'v-456',
			lastUpdateTime: 1600000100,
			nextStopName: undefined,
			predicted: false
		});
	});

	it('extracts fields from the correct sources when vehicle and activeTrip share properties', () => {
		const vehicle = {
			vehicleId: 'v-789',
			lastUpdateTime: 1600000200,
			predicted: true,
			tripHeadsign: 'Wrong Destination' // Testing asymmetry
		};
		const activeTrip = {
			tripHeadsign: 'Right Destination',
			vehicleId: 'wrong-id', // Testing asymmetry
			lastUpdateTime: 999999999,
			predicted: false
		};
		const stopsMap = new Map();

		const result = buildVehiclePopupData(vehicle, activeTrip, stopsMap);

		expect(result).toEqual({
			nextDestination: 'Right Destination',
			vehicleId: 'v-789',
			lastUpdateTime: 1600000200,
			nextStopName: undefined,
			predicted: true
		});
	});

	it('returns undefined nextDestination safely when activeTrip is undefined', () => {
		const vehicle = {
			vehicleId: 'v-999',
			lastUpdateTime: 1600000300,
			predicted: false
		};
		const activeTrip = undefined;
		const stopsMap = new Map();

		const result = buildVehiclePopupData(vehicle, activeTrip, stopsMap);

		expect(result).toEqual({
			nextDestination: undefined,
			vehicleId: 'v-999',
			lastUpdateTime: 1600000300,
			nextStopName: undefined,
			predicted: false
		});
	});

	it('passes through schedule deviation and next stop offset from the vehicle status', () => {
		const vehicle = { vehicleId: 'v-1', scheduleDeviation: 240, nextStopTimeOffset: 90 };

		const result = buildVehiclePopupData(vehicle, undefined, new Map());

		expect(result.scheduleDeviation).toBe(240);
		expect(result.nextStopTimeOffset).toBe(90);
	});

	describe('with route references from a polled route', () => {
		const provider = {
			addVehicleMarker: vi.fn(() => ({})),
			updateVehicleMarker: vi.fn(),
			removeVehicleMarker: vi.fn()
		};

		async function pollWithRoutes(routes) {
			const data = tripsResponse('route-1', [{ tripId: 'trip-1', vehicleId: 'v-1' }]);
			data.data.references.routes = routes;
			vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => data }));
			const poll = await fetchAndUpdateVehiclesForRoutes([{ id: 'route-1' }], provider);
			clearInterval(poll.intervalId);
		}

		afterEach(() => {
			clearVehicleMarkersMap();
			vi.unstubAllGlobals();
		});

		it('adds route name, colors and type from the cached route', async () => {
			await pollWithRoutes([
				{ id: 'route-1', shortName: '1 Line', color: '28813F', textColor: 'FFFFFF', type: 0 }
			]);

			const result = buildVehiclePopupData({ vehicleId: 'v-1' }, { routeId: 'route-1' }, new Map());

			expect(result).toMatchObject({
				routeShortName: '1 Line',
				routeColor: '28813F',
				routeTextColor: 'FFFFFF',
				routeType: 0
			});
		});

		it('prefers the trip route short name, then falls back to the route long name', async () => {
			await pollWithRoutes([{ id: 'route-1', longName: 'Link Light Rail' }]);

			const fromTrip = buildVehiclePopupData(
				{},
				{ routeId: 'route-1', routeShortName: 'Express' },
				new Map()
			);
			const fromRoute = buildVehiclePopupData({}, { routeId: 'route-1' }, new Map());

			expect(fromTrip.routeShortName).toBe('Express');
			expect(fromRoute.routeShortName).toBe('Link Light Rail');
		});

		it('falls back to referenced stops when stopsMap lacks the next stop', async () => {
			const data = tripsResponse('route-1', [{ tripId: 'trip-1', vehicleId: 'v-1' }]);
			data.data.references.stops = [{ id: 'stop-9', name: 'Beacon Hill' }];
			vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => data }));
			const poll = await fetchAndUpdateVehiclesForRoutes([{ id: 'route-1' }], provider);
			clearInterval(poll.intervalId);

			const fromRefs = buildVehiclePopupData({ nextStop: 'stop-9' }, undefined, new Map());
			const fromMap = buildVehiclePopupData(
				{ nextStop: 'stop-9' },
				undefined,
				new Map([['stop-9', { name: 'Beacon Hill Station' }]])
			);

			expect(fromRefs.nextStopName).toBe('Beacon Hill');
			expect(fromMap.nextStopName).toBe('Beacon Hill Station');
		});

		it('forgets cached routes after clearVehicleMarkersMap', async () => {
			await pollWithRoutes([{ id: 'route-1', shortName: '1 Line' }]);
			clearVehicleMarkersMap();

			const result = buildVehiclePopupData({}, { routeId: 'route-1' }, new Map());

			expect(result.routeShortName).toBeUndefined();
		});
	});
});

test('refreshes cached vehicles with new colors without fetching, and retains them on later polls', async () => {
	clearVehicleMarkersMap();
	const provider = {
		addVehicleMarker: vi.fn(() => ({})),
		updateVehicleMarker: vi.fn(),
		removeVehicleMarker: vi.fn()
	};
	const colors = new Map([['route-1', { line: '#003366' }]]);
	const data = tripsResponse('route-1', [{ tripId: 'trip-1', vehicleId: 'v-1' }]);
	vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => data }));
	const poll = await fetchAndUpdateVehiclesForRoutes([{ id: 'route-1' }], provider, {
		colorsByRouteId: colors,
		highlightedTripId: 'trip-1'
	});
	try {
		for (const color of ['#8099b3', '#003366']) {
			colors.set('route-1', { line: color });
			fetch.mockClear();
			poll.refresh();
			expect(fetch).not.toHaveBeenCalled();
			expect(provider.updateVehicleMarker).toHaveBeenLastCalledWith(
				provider.addVehicleMarker.mock.results[0].value,
				expect.objectContaining({ predicted: true }),
				expect.objectContaining({ id: 'trip-1' }),
				undefined,
				true,
				color
			);
			await poll.tick();
			expect(provider.updateVehicleMarker.mock.calls.at(-1)[5]).toBe(color);
		}
		// An empty successful poll must discard the old payload so refreshing
		// after a theme change cannot resurrect vehicles that have left service.
		fetch.mockResolvedValue({ ok: true, json: async () => tripsResponse('route-1', []) });
		await poll.tick();
		provider.addVehicleMarker.mockClear();
		provider.updateVehicleMarker.mockClear();
		poll.refresh();
		expect(provider.addVehicleMarker).not.toHaveBeenCalled();
		expect(provider.updateVehicleMarker).not.toHaveBeenCalled();
	} finally {
		clearInterval(poll.intervalId);
		clearVehicleMarkersMap();
		vi.unstubAllGlobals();
	}
});

test.each(['older first', 'newer first'])(
	'ignores superseded polls and retains the latest positions for refresh (%s)',
	async (completionOrder) => {
		clearVehicleMarkersMap();
		const provider = {
			addVehicleMarker: vi.fn(() => ({})),
			updateVehicleMarker: vi.fn(),
			removeVehicleMarker: vi.fn()
		};
		const olderData = tripsResponse('route-1', [{ tripId: 'trip-1', vehicleId: 'v-1' }]);
		const newerData = tripsResponse('route-1', [
			{ tripId: 'trip-1', vehicleId: 'v-1' },
			{ tripId: 'trip-2', vehicleId: 'v-2' }
		]);
		newerData.data.list[0].status.position.lat = 48;
		const response = (data) => ({ ok: true, json: async () => data });
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(olderData)));
		const poll = await fetchAndUpdateVehiclesForRoutes([{ id: 'route-1' }], provider);
		try {
			let finishOlder;
			let finishNewer;
			fetch.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						finishOlder = resolve;
					})
			);
			fetch.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						finishNewer = resolve;
					})
			);
			const older = poll.tick();
			const newer = poll.tick();
			const finishLatest = async () => {
				finishNewer(response(newerData));
				await newer;
				expect(provider.updateVehicleMarker.mock.calls.at(-1)[1].position.lat).toBe(48);
			};
			if (completionOrder === 'newer first') await finishLatest();
			provider.addVehicleMarker.mockClear();
			provider.updateVehicleMarker.mockClear();
			provider.removeVehicleMarker.mockClear();
			finishOlder(response(olderData));
			await older;
			expect(provider.addVehicleMarker).not.toHaveBeenCalled();
			expect(provider.updateVehicleMarker).not.toHaveBeenCalled();
			expect(provider.removeVehicleMarker).not.toHaveBeenCalled();
			if (completionOrder === 'older first') await finishLatest();
			provider.updateVehicleMarker.mockClear();
			poll.refresh();
			expect(provider.updateVehicleMarker).toHaveBeenCalledTimes(2);
			expect(provider.updateVehicleMarker.mock.calls[0][1].position.lat).toBe(48);
		} finally {
			clearInterval(poll.intervalId);
			clearVehicleMarkersMap();
			vi.unstubAllGlobals();
		}
	}
);

// This suite used to drive the now-deleted single-route `updateVehicleMarkers`
// wrapper directly. That wrapper had zero production callers (SearchPane and
// RouteMap both go through `fetchAndUpdateVehicles`) and only duplicated what
// `fetchAndUpdateVehiclesForRoutes` already does for a single-route array, so
// it was removed. The behavior under test here — highlighting, marker-keying
// by vehicleId, routeColor forwarding — lives in the shared
// `applyRouteVehicles` helper, which the production path also exercises, so
// driving it through `fetchAndUpdateVehiclesForRoutes([{ id: 'route-1' }], ...)`
// preserves the same coverage.
describe('applyRouteVehicles behavior via fetchAndUpdateVehiclesForRoutes (single route)', () => {
	function makeProvider() {
		return {
			addVehicleMarker: vi.fn(() => ({})),
			updateVehicleMarker: vi.fn(),
			removeVehicleMarker: vi.fn()
		};
	}

	function mockFetch(data) {
		global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data }) });
	}

	async function updateRoute1(provider, { highlightedTripId = null, routeColor } = {}) {
		const { intervalId } = await fetchAndUpdateVehiclesForRoutes(
			[{ id: 'route-1', type: undefined }],
			provider,
			{
				highlightedTripId,
				colorsByRouteId: routeColor ? new Map([['route-1', { line: routeColor }]]) : new Map()
			}
		);
		clearInterval(intervalId);
	}

	const TWO_VEHICLE_RESPONSE = {
		references: {
			trips: [
				{ id: 'trip-1', routeId: 'route-1' },
				{ id: 'trip-2', routeId: 'route-1' }
			]
		},
		list: [
			{ status: { activeTripId: 'trip-1', status: 'SCHEDULED', orientation: 0 } },
			{ status: { activeTripId: 'trip-2', status: 'SCHEDULED', orientation: 0 } }
		]
	};

	beforeEach(() => clearVehicleMarkersMap());
	afterEach(() => vi.restoreAllMocks());

	// addVehicleMarker(vehicleStatus, activeTrip, routeType, isHighlighted)
	const highlightArg = (call) => call[3];
	const tripOf = (call) => call[1].id;

	describe('highlighting', () => {
		beforeEach(() => {
			mockFetch({
				references: {
					trips: [
						{ id: 'trip-1', routeId: 'route-1' },
						{ id: 'trip-2', routeId: 'route-1' }
					]
				},
				list: [
					{ status: { activeTripId: 'trip-1', status: 'SCHEDULED', orientation: 0 } },
					{ status: { activeTripId: 'trip-2', status: 'SCHEDULED', orientation: 0 } }
				]
			});
		});

		it('marks only the matching trip as highlighted', async () => {
			const provider = makeProvider();

			await updateRoute1(provider, { highlightedTripId: 'trip-1' });

			const calls = provider.addVehicleMarker.mock.calls;
			expect(highlightArg(calls.find((c) => tripOf(c) === 'trip-1'))).toBe(true);
			expect(highlightArg(calls.find((c) => tripOf(c) === 'trip-2'))).toBe(false);
		});

		it('highlights no vehicle when highlightedTripId is null', async () => {
			const provider = makeProvider();

			await updateRoute1(provider, { highlightedTripId: null });

			for (const call of provider.addVehicleMarker.mock.calls) {
				expect(highlightArg(call)).toBe(false);
			}
		});

		it('passes the highlight flag through to updates on subsequent refreshes', async () => {
			const provider = makeProvider();

			await updateRoute1(provider, { highlightedTripId: 'trip-2' });
			await updateRoute1(provider, { highlightedTripId: 'trip-2' });

			const calls = provider.updateVehicleMarker.mock.calls;
			const trip2 = calls.find((c) => c[2].id === 'trip-2');
			const trip1 = calls.find((c) => c[2].id === 'trip-1');
			expect(trip2[4]).toBe(true);
			expect(trip1[4]).toBe(false);
		});
	});

	describe('marker keying', () => {
		it('creates a separate marker per vehicle when two share an activeTripId', async () => {
			mockFetch({
				references: { trips: [{ id: 'trip-1', routeId: 'route-1' }] },
				list: [
					{
						status: {
							activeTripId: 'trip-1',
							status: 'SCHEDULED',
							vehicleId: 'veh-A',
							position: { lat: 47.5233, lon: -122.26822 }
						}
					},
					{
						status: {
							activeTripId: 'trip-1',
							status: 'SCHEDULED',
							vehicleId: 'veh-B',
							position: { lat: 47.5221, lon: -122.26445 }
						}
					}
				]
			});

			const provider = makeProvider();
			await updateRoute1(provider);

			expect(provider.addVehicleMarker).toHaveBeenCalledTimes(2);
			expect(provider.updateVehicleMarker).not.toHaveBeenCalled();
		});

		it('reuses the same marker for a vehicle across refreshes', async () => {
			const list = [
				{
					status: {
						activeTripId: 'trip-1',
						status: 'SCHEDULED',
						vehicleId: 'veh-A',
						position: { lat: 47.5, lon: -122.3 }
					}
				}
			];
			mockFetch({ references: { trips: [{ id: 'trip-1', routeId: 'route-1' }] }, list });

			const provider = makeProvider();
			await updateRoute1(provider);
			await updateRoute1(provider);

			expect(provider.addVehicleMarker).toHaveBeenCalledTimes(1);
			expect(provider.updateVehicleMarker).toHaveBeenCalledTimes(1);
		});

		it('falls back to activeTripId when a status has no vehicleId', async () => {
			mockFetch({
				references: { trips: [{ id: 'trip-1', routeId: 'route-1' }] },
				list: [
					{
						status: {
							activeTripId: 'trip-1',
							status: 'SCHEDULED',
							position: { lat: 47.5, lon: -122.3 }
						}
					}
				]
			});

			const provider = makeProvider();
			await updateRoute1(provider);

			expect(provider.addVehicleMarker).toHaveBeenCalledTimes(1);
		});
	});

	it('forwards routeColor as the 5th arg to addVehicleMarker', async () => {
		mockFetch(TWO_VEHICLE_RESPONSE);
		const provider = makeProvider();

		await updateRoute1(provider, { highlightedTripId: 'trip-1', routeColor: '#0a4ea2' });
		for (const call of provider.addVehicleMarker.mock.calls) {
			expect(call[4]).toBe('#0a4ea2');
		}
	});

	it('forwards routeColor as the 6th arg to updateVehicleMarker', async () => {
		mockFetch(TWO_VEHICLE_RESPONSE);
		// First pass creates markers, second pass updates them.
		const provider = makeProvider();
		await updateRoute1(provider, { highlightedTripId: 'trip-1', routeColor: '#0a4ea2' });
		await updateRoute1(provider, { highlightedTripId: 'trip-1', routeColor: '#0a4ea2' });
		expect(provider.updateVehicleMarker).toHaveBeenCalled();
		for (const call of provider.updateVehicleMarker.mock.calls) {
			expect(call[5]).toBe('#0a4ea2');
		}
	});
});

function makeMultiRouteProvider() {
	return {
		addVehicleMarker: vi.fn((status) => ({ id: status.vehicleId })),
		updateVehicleMarker: vi.fn(),
		removeVehicleMarker: vi.fn()
	};
}

describe('fetchVehicles failure contract', () => {
	test('returns null when the request fails', async () => {
		global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 });
		expect(await fetchVehicles('route_1')).toBeNull();
	});

	test('returns null for a malformed body', async () => {
		global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: {} }) });
		expect(await fetchVehicles('route_1')).toBeNull();
	});

	test('returns the data for a well-formed empty response', async () => {
		global.fetch = vi
			.fn()
			.mockResolvedValue({ ok: true, json: async () => tripsResponse('route_1', []) });
		expect(await fetchVehicles('route_1')).toEqual({ references: { trips: [] }, list: [] });
	});
});

describe('fetchAndUpdateVehiclesForRoutes', () => {
	beforeEach(() => {
		clearVehicleMarkersMap();
		vi.useFakeTimers();
	});
	afterEach(() => vi.useRealTimers());

	// The old per-route sweep deleted every marker absent from the single polled
	// route's active set, so three concurrent route polls each wiped the other two.
	test('polling three routes keeps all three routes markers', async () => {
		const provider = makeMultiRouteProvider();
		global.fetch = vi.fn(async (url) => {
			const routeId = url.split('/').pop();
			return {
				ok: true,
				json: async () =>
					tripsResponse(routeId, [{ tripId: `t_${routeId}`, vehicleId: `v_${routeId}` }])
			};
		});

		const { intervalId } = await fetchAndUpdateVehiclesForRoutes(
			[
				{ id: 'r_a', type: 3 },
				{ id: 'r_b', type: 3 },
				{ id: 'r_c', type: 3 }
			],
			provider
		);
		clearInterval(intervalId);

		expect(provider.addVehicleMarker).toHaveBeenCalledTimes(3);
		expect(provider.removeVehicleMarker).not.toHaveBeenCalled();
	});

	test('removes only the vehicle a route stopped reporting', async () => {
		const provider = makeMultiRouteProvider();
		let secondTick = false;
		global.fetch = vi.fn(async (url) => {
			const routeId = url.split('/').pop();
			const vehicles =
				routeId === 'r_a' && secondTick
					? []
					: [{ tripId: `t_${routeId}`, vehicleId: `v_${routeId}` }];
			return { ok: true, json: async () => tripsResponse(routeId, vehicles) };
		});

		const routes = [
			{ id: 'r_a', type: 3 },
			{ id: 'r_b', type: 3 }
		];
		const { intervalId } = await fetchAndUpdateVehiclesForRoutes(routes, provider);
		secondTick = true;
		await vi.advanceTimersByTimeAsync(30000);
		clearInterval(intervalId);

		expect(provider.removeVehicleMarker).toHaveBeenCalledTimes(1);
	});

	// fetchVehicles used to return an empty list for a failed request, which a
	// scoped sweep would read as "this route has no vehicles" and clear them all.
	test('a failed fetch for one route leaves that routes markers alone', async () => {
		const provider = makeMultiRouteProvider();
		let failSecond = false;
		global.fetch = vi.fn(async (url) => {
			const routeId = url.split('/').pop();
			if (routeId === 'r_a' && failSecond) return { ok: false, status: 503 };
			return {
				ok: true,
				json: async () =>
					tripsResponse(routeId, [{ tripId: `t_${routeId}`, vehicleId: `v_${routeId}` }])
			};
		});

		const { intervalId } = await fetchAndUpdateVehiclesForRoutes(
			[
				{ id: 'r_a', type: 3 },
				{ id: 'r_b', type: 3 }
			],
			provider
		);
		failSecond = true;
		await vi.advanceTimersByTimeAsync(30000);
		clearInterval(intervalId);

		expect(provider.removeVehicleMarker).not.toHaveBeenCalled();
	});

	// A physical vehicle can move between routes across a shift (e.g. a driver
	// swap). `applyRouteVehicles` re-stamps `existing.routeId` on marker reuse
	// specifically so ownership transfers to whichever route reports the
	// vehicle now.
	//
	// The re-stamp only becomes observable once the *old* owning route later
	// fails to fetch (dropping out of `polledRouteIds` for that tick): if
	// ownership were still (wrongly) attributed to it, the marker would be
	// skipped by the scoped sweep and never cleaned up even though its *new*
	// owner has stopped reporting it. If both routes always fetch
	// successfully, `polledRouteIds` contains both regardless of which one
	// owns the marker, so removal wouldn't depend on the re-stamp at all.
	test('a vehicle that moves to a different route transfers ownership instead of being orphaned', async () => {
		const provider = makeMultiRouteProvider();
		let tick = 1;
		global.fetch = vi.fn(async (url) => {
			const routeId = url.split('/').pop();
			if (tick === 1) {
				const vehicles = routeId === 'r_a' ? [{ tripId: 't1_a', vehicleId: 'v1' }] : [];
				return { ok: true, json: async () => tripsResponse(routeId, vehicles) };
			}
			if (tick === 2) {
				// v1 now reported by r_b instead of r_a.
				const vehicles = routeId === 'r_b' ? [{ tripId: 't1_b', vehicleId: 'v1' }] : [];
				return { ok: true, json: async () => tripsResponse(routeId, vehicles) };
			}
			// tick 3: r_a (the *old* owner) fails to fetch entirely, and r_b (the
			// new owner) drops v1. If ownership hadn't transferred to r_b, the
			// marker would still be attributed to r_a, which is absent from
			// polledRouteIds this tick, and would incorrectly survive.
			if (routeId === 'r_a') return { ok: false, status: 503 };
			return { ok: true, json: async () => tripsResponse(routeId, []) };
		});

		const routes = [
			{ id: 'r_a', type: 3 },
			{ id: 'r_b', type: 3 }
		];
		const { intervalId } = await fetchAndUpdateVehiclesForRoutes(routes, provider);

		tick = 2;
		await vi.advanceTimersByTimeAsync(30000);
		expect(provider.removeVehicleMarker).not.toHaveBeenCalled();

		tick = 3;
		await vi.advanceTimersByTimeAsync(30000);
		clearInterval(intervalId);

		expect(provider.removeVehicleMarker).toHaveBeenCalledTimes(1);
	});

	test('refresh does not replay a vehicle from a route it has since left', async () => {
		const provider = makeMultiRouteProvider();
		const vehiclesByRoute = { r_a: [{ tripId: 't_a', vehicleId: 'v1' }], r_b: [] };
		global.fetch = vi.fn(async (url) => {
			const routeId = url.split('/').pop();
			const vehicles = vehiclesByRoute[routeId];
			if (!vehicles) return { ok: false, status: 503 };
			return { ok: true, json: async () => tripsResponse(routeId, vehicles) };
		});

		// r_b comes first, so r_a's older data would be applied last and win.
		const { intervalId, tick, refresh } = await fetchAndUpdateVehiclesForRoutes(
			[
				{ id: 'r_b', type: 3 },
				{ id: 'r_a', type: 3 }
			],
			provider,
			{ highlightedTripId: 't_b' }
		);

		// v1 moves to r_b while r_a's poll fails, leaving v1 in r_a's cached data.
		vehiclesByRoute.r_a = null;
		vehiclesByRoute.r_b = [{ tripId: 't_b', vehicleId: 'v1' }];
		await tick();
		provider.updateVehicleMarker.mockClear();
		refresh();

		expect(provider.updateVehicleMarker).toHaveBeenCalledTimes(1);
		const [, , trip, , isHighlighted] = provider.updateVehicleMarker.mock.calls[0];
		expect(trip.id).toBe('t_b');
		expect(isHighlighted).toBe(true);

		// Once r_b drops v1 too, r_a's cached data must not bring it back.
		vehiclesByRoute.r_b = [];
		await tick();
		provider.addVehicleMarker.mockClear();
		refresh();
		clearInterval(intervalId);

		expect(provider.addVehicleMarker).not.toHaveBeenCalled();
	});

	// Only the fetch is isolated per route inside Promise.all. If
	// applyRouteVehicles throws synchronously for one route (e.g. a
	// map-provider bug in addVehicleMarker), that must not skip the routes
	// ordered after it in the forEach, nor abort removeInactiveMarkers for the
	// tick.
	test('a route whose applyRouteVehicles throws does not block other routes from updating', async () => {
		const provider = makeMultiRouteProvider();
		provider.addVehicleMarker.mockImplementation((status) => {
			if (status.vehicleId === 'v_r_a') throw new Error('boom');
			return { id: status.vehicleId };
		});
		global.fetch = vi.fn(async (url) => {
			const routeId = url.split('/').pop();
			return {
				ok: true,
				json: async () =>
					tripsResponse(routeId, [{ tripId: `t_${routeId}`, vehicleId: `v_${routeId}` }])
			};
		});

		const { intervalId } = await fetchAndUpdateVehiclesForRoutes(
			[
				{ id: 'r_a', type: 3 },
				{ id: 'r_b', type: 3 }
			],
			provider
		);
		clearInterval(intervalId);

		const calledForB = provider.addVehicleMarker.mock.calls.some(
			(call) => call[0].vehicleId === 'v_r_b'
		);
		expect(calledForB).toBe(true);
	});
});

// Self-scoped teardown for a caller (StopRoutesLayer) that owns a subset of
// routes and must remove exactly its own markers on unmount/redraw, without
// disturbing markers a sibling component (e.g. SearchPane, drawing a route
// selected from search) is polling concurrently.
describe('removeVehicleMarkersForRoutes', () => {
	beforeEach(() => {
		clearVehicleMarkersMap();
		vi.useFakeTimers();
	});
	afterEach(() => vi.useRealTimers());

	test('removes only the given routes markers, leaving others intact', async () => {
		const provider = makeMultiRouteProvider();
		global.fetch = vi.fn(async (url) => {
			const routeId = url.split('/').pop();
			return {
				ok: true,
				json: async () =>
					tripsResponse(routeId, [{ tripId: `t_${routeId}`, vehicleId: `v_${routeId}` }])
			};
		});

		const { intervalId } = await fetchAndUpdateVehiclesForRoutes(
			[
				{ id: 'r_a', type: 3 },
				{ id: 'r_b', type: 3 }
			],
			provider
		);
		clearInterval(intervalId);
		expect(provider.addVehicleMarker).toHaveBeenCalledTimes(2);

		removeVehicleMarkersForRoutes(['r_a'], provider);

		expect(provider.removeVehicleMarker).toHaveBeenCalledTimes(1);
		expect(provider.removeVehicleMarker).toHaveBeenCalledWith({ id: 'v_r_a' });

		// r_b's marker must survive: re-polling only r_b (simulating a sibling
		// layer that still owns it) must update the existing marker rather than
		// add a new one, proving it's still tracked in the module map rather than
		// only detached visually.
		provider.addVehicleMarker.mockClear();
		provider.updateVehicleMarker.mockClear();
		const { intervalId: secondIntervalId } = await fetchAndUpdateVehiclesForRoutes(
			[{ id: 'r_b', type: 3 }],
			provider
		);
		clearInterval(secondIntervalId);

		expect(provider.updateVehicleMarker).toHaveBeenCalledTimes(1);
		expect(provider.addVehicleMarker).not.toHaveBeenCalled();
	});
});

// Task 10b: highlightedTripId used to be captured once, by value, at poll
// start — so it could never change without restarting the whole poll. It can
// now also be a getter, re-resolved on every tick, so a trip expansion can
// move the highlight glow onto a live poll instead of waiting for the next
// route redraw.
describe('fetchAndUpdateVehiclesForRoutes — live highlight', () => {
	beforeEach(() => {
		clearVehicleMarkersMap();
		vi.useFakeTimers();
	});
	afterEach(() => vi.useRealTimers());

	function mockTwoRoutesOneVehicleEach() {
		global.fetch = vi.fn(async (url) => {
			const routeId = url.split('/').pop();
			return {
				ok: true,
				json: async () =>
					tripsResponse(routeId, [{ tripId: `t_${routeId}`, vehicleId: `v_${routeId}` }])
			};
		});
	}

	test('re-reads the highlight via a getter, so it can change between ticks', async () => {
		const provider = makeMultiRouteProvider();
		mockTwoRoutesOneVehicleEach();
		let highlighted = 't_r_a';

		const { intervalId, tick } = await fetchAndUpdateVehiclesForRoutes(
			[
				{ id: 'r_a', type: 3 },
				{ id: 'r_b', type: 3 }
			],
			provider,
			{ highlightedTripId: () => highlighted }
		);

		const firstPassCalls = provider.addVehicleMarker.mock.calls;
		expect(firstPassCalls.find((c) => c[1].id === 't_r_a')[3]).toBe(true);
		expect(firstPassCalls.find((c) => c[1].id === 't_r_b')[3]).toBe(false);

		// Change which trip is highlighted, then force a tick — a value
		// captured once at poll start could never observe this change.
		highlighted = 't_r_b';
		provider.updateVehicleMarker.mockClear();
		await tick();

		const secondPassCalls = provider.updateVehicleMarker.mock.calls;
		expect(secondPassCalls.find((c) => c[2].id === 't_r_a')[4]).toBe(false);
		expect(secondPassCalls.find((c) => c[2].id === 't_r_b')[4]).toBe(true);

		clearInterval(intervalId);
	});

	test('highlights only the selected vehicle when two share the trip', async () => {
		const provider = makeMultiRouteProvider();
		global.fetch = vi.fn(async () => ({
			ok: true,
			json: async () =>
				tripsResponse('r_a', [
					{ tripId: 't1', vehicleId: 'v1' },
					{ tripId: 't1', vehicleId: 'v2' }
				])
		}));
		let highlighted = 'v1';

		const { intervalId, tick } = await fetchAndUpdateVehiclesForRoutes(
			[{ id: 'r_a', type: 3 }],
			provider,
			{ highlightedTripId: 't1', highlightedVehicleId: () => highlighted }
		);

		const firstPassCalls = provider.addVehicleMarker.mock.calls;
		expect(firstPassCalls.find((c) => c[0].vehicleId === 'v1')[3]).toBe(true);
		expect(firstPassCalls.find((c) => c[0].vehicleId === 'v2')[3]).toBe(false);

		highlighted = 'v2';
		await tick();

		const secondPassCalls = provider.updateVehicleMarker.mock.calls;
		expect(secondPassCalls.find((c) => c[1].vehicleId === 'v1')[4]).toBe(false);
		expect(secondPassCalls.find((c) => c[1].vehicleId === 'v2')[4]).toBe(true);

		clearInterval(intervalId);
	});

	test('tick() forces an immediate refresh instead of waiting for the poll interval', async () => {
		const provider = makeMultiRouteProvider();
		let vehicleId = 'v1';
		global.fetch = vi.fn(async () => ({
			ok: true,
			json: async () => tripsResponse('r_a', [{ tripId: 't1', vehicleId }])
		}));

		const { intervalId, tick } = await fetchAndUpdateVehiclesForRoutes(
			[{ id: 'r_a', type: 3 }],
			provider
		);
		expect(provider.addVehicleMarker).toHaveBeenCalledTimes(1);

		// A second, distinct vehicle appears — proves this ran a real extra
		// fetch/apply cycle, not just a no-op re-invocation.
		vehicleId = 'v2';
		await tick();

		expect(provider.addVehicleMarker).toHaveBeenCalledTimes(2);
		clearInterval(intervalId);
	});

	test('still accepts a plain value for highlightedTripId, not just a getter', async () => {
		const provider = makeMultiRouteProvider();
		mockTwoRoutesOneVehicleEach();

		const { intervalId } = await fetchAndUpdateVehiclesForRoutes(
			[{ id: 'r_a', type: 3 }],
			provider,
			{ highlightedTripId: 't_r_a' }
		);

		expect(provider.addVehicleMarker.mock.calls[0][3]).toBe(true);
		clearInterval(intervalId);
	});
});

describe('fetchAndUpdateVehicles (wrapper)', () => {
	beforeEach(() => clearVehicleMarkersMap());
	afterEach(() => vi.restoreAllMocks());

	function makeProvider() {
		return {
			addVehicleMarker: vi.fn(() => ({})),
			updateVehicleMarker: vi.fn(),
			removeVehicleMarker: vi.fn()
		};
	}

	function mockFetch(data) {
		global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data }) });
	}

	const ONE_VEHICLE_RESPONSE = {
		references: { trips: [{ id: 'trip-1', routeId: 'route-1' }] },
		list: [
			{
				status: {
					activeTripId: 'trip-1',
					status: 'SCHEDULED',
					vehicleId: 'veh-A',
					position: { lat: 47.5, lon: -122.3 }
				}
			}
		]
	};

	// SearchPane calls fetchAndUpdateVehicles(routeId, provider, routeType).
	test('SearchPane call shape forwards routeType to addVehicleMarker', async () => {
		mockFetch(ONE_VEHICLE_RESPONSE);
		const provider = makeProvider();

		const intervalId = await fetchAndUpdateVehicles('route-1', provider, 3);
		clearInterval(intervalId);

		expect(provider.addVehicleMarker).toHaveBeenCalledTimes(1);
		// addVehicleMarker(vehicleStatus, activeTrip, routeType, isHighlighted, routeColor)
		expect(provider.addVehicleMarker.mock.calls[0][2]).toBe(3);
	});

	// RouteMap calls fetchAndUpdateVehicles(routeId, provider, undefined, tripId, routeColor).
	test('RouteMap call shape flags the highlighted trip and forwards the route color', async () => {
		mockFetch(ONE_VEHICLE_RESPONSE);
		const provider = makeProvider();

		const intervalId = await fetchAndUpdateVehicles(
			'route-1',
			provider,
			undefined,
			'trip-1',
			'#0a4ea2'
		);
		clearInterval(intervalId);

		const call = provider.addVehicleMarker.mock.calls[0];
		expect(call[3]).toBe(true);
		expect(call[4]).toBe('#0a4ea2');
	});

	// routeColor === undefined must collapse to an empty color map, matching
	// pre-change behavior: no color forwarded to addVehicleMarker.
	test('an omitted routeColor forwards no color to addVehicleMarker', async () => {
		mockFetch(ONE_VEHICLE_RESPONSE);
		const provider = makeProvider();

		const intervalId = await fetchAndUpdateVehicles('route-1', provider, 3, 'trip-1');
		clearInterval(intervalId);

		expect(provider.addVehicleMarker.mock.calls[0][4]).toBeUndefined();
	});

	// SearchPane.svelte:174 and RouteMap.svelte:100 both do
	// `currentIntervalId = await fetchAndUpdateVehicles(...)` and later
	// `clearInterval(currentIntervalId)` — unlike
	// fetchAndUpdateVehiclesForRoutes, this wrapper must keep resolving to a
	// bare interval id, not `{ intervalId, tick }`, or both call sites break.
	test('resolves to a bare interval id, not an { intervalId, tick } object', async () => {
		mockFetch(ONE_VEHICLE_RESPONSE);
		const provider = makeProvider();

		const result = await fetchAndUpdateVehicles('route-1', provider, 3);

		// Node's setInterval returns an opaque Timeout, not a plain number, so
		// assert on shape rather than typeof: the wrapper must hand back
		// whatever setInterval itself returned, not { intervalId, tick }.
		expect(result).not.toHaveProperty('intervalId');
		expect(result).not.toHaveProperty('tick');
		expect(() => clearInterval(result)).not.toThrow();
	});
});

describe('fetchVehicles URL encoding', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('URL-encodes routeId with reserved path characters', async () => {
		const fetchMock = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => tripsResponse('1_route#A/B', [])
		});
		vi.stubGlobal('fetch', fetchMock);

		await fetchVehicles('1_route#A/B');

		expect(fetchMock).toHaveBeenCalledWith('/api/oba/trips-for-route/1_route%23A%2FB');
	});
});
