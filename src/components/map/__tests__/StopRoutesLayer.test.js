/* eslint-disable no-restricted-syntax */
import { render } from '@testing-library/svelte';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import StopRoutesLayer from '../StopRoutesLayer.svelte';
import PolylineUtil from 'polyline-encoded';
import { ROUTE_PANE } from '$lib/mapPanes.js';
import {
	FADED_OPACITY,
	OPENED_EXTRA_WEIGHT,
	POINTED_EXTRA_WEIGHT,
	laneStyle
} from '$lib/routeLanes';

vi.mock('$lib/routeNotifications', () => ({
	notifyRouteLinesFailed: vi.fn(() => 'toast-id')
}));

import { createLayerBindings } from './support/layerBindings.svelte.js';
import { notifyRouteLinesFailed } from '$lib/routeNotifications';

// One downtown street, which every mocked route runs along.
const STREET = [
	[47.6, -122.33],
	[47.61, -122.33]
];
const encoded = PolylineUtil.encode(STREET);

function makeProvider(overrides = {}) {
	return {
		getScaleZoom: vi.fn(() => 16),
		onZoomChange: vi.fn(() => () => {}),
		setLane: vi.fn(),
		stackPolylines: vi.fn(),
		createPolyline: vi.fn(async () => ({ id: 'polyline' })),
		revealPolylines: vi.fn(),
		clearAllPolylines: vi.fn(),
		clearVehicleMarkers: vi.fn(),
		removePolyline: vi.fn(),
		setPolylineLayer: vi.fn(),
		setPolylineColor: vi.fn(),
		addVehicleMarker: vi.fn((status) => ({ vehicleId: status.vehicleId })),
		updateVehicleMarker: vi.fn(),
		hasPolyline: vi.fn(() => true),
		hasVehicleMarker: vi.fn(() => true),
		removeVehicleMarker: vi.fn(),
		openVehiclePopup: vi.fn(),
		closeVehiclePopup: vi.fn(),
		...overrides
	};
}

function vehicle(key, routeId, tripIds) {
	return {
		key,
		routeId,
		routeType: 3,
		status: { vehicleId: key, position: { lat: 47.6, lon: -122.3 }, predicted: true },
		trip: { id: tripIds[0], routeId },
		tripIds
	};
}

// Give a microtask-flushing macrotask a chance to run: e.g. so a resolved
// mock promise's .then() continuation (which sets vehicleIntervalId, or a
// guarded redraw's early return) has actually executed before we assert on
// its effects.
function flush(ms = 0) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

const routes = [
	{ id: 'r_c', name: 'C Line', type: 3, tripId: 't_c', gtfsColor: 'b02a37' },
	{ id: 'r_22', name: '22', type: 3, tripId: 't_22', gtfsColor: 'e0a021' }
];
const colors = new Map([
	['r_c', { line: '#b02a37', badgeBg: 'b02a37', badgeFg: 'ffffff' }],
	['r_22', { line: '#e0a021', badgeBg: 'e0a021', badgeFg: '000000' }]
]);

function mockShapeFetches({ failRouteId = null } = {}) {
	global.fetch = vi.fn(async (url) => {
		if (url.includes('/trip-details/')) {
			const tripId = url.split('/trip-details/')[1].split('?')[0];
			if (failRouteId && tripId === `t_${failRouteId.replace('r_', '')}`) {
				return { ok: false, status: 500 };
			}
			return {
				ok: true,
				json: async () => ({
					data: {
						entry: { schedule: { stopTimes: [{ stopId: `stop_${tripId}` }] } },
						references: { trips: [{ id: tripId, shapeId: `shape_${tripId}` }] }
					}
				})
			};
		}
		return { ok: true, json: async () => ({ data: { entry: { points: encoded } } }) };
	});
}

describe('StopRoutesLayer', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockShapeFetches();
	});

	test('draws one polyline per active route, in its resolved color', async () => {
		const mapProvider = makeProvider();
		render(StopRoutesLayer, { props: { mapProvider, activeRoutes: routes, routeColors: colors } });

		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));
		const usedColors = mapProvider.createPolyline.mock.calls.map(([, options]) => options.color);
		expect(usedColors).toEqual(expect.arrayContaining(['#b02a37', '#e0a021']));
	});

	test('requests casings and skips the status payload it does not need', async () => {
		const mapProvider = makeProvider();
		render(StopRoutesLayer, { props: { mapProvider, activeRoutes: routes, routeColors: colors } });

		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalled());
		expect(mapProvider.createPolyline.mock.calls[0][1].lane).toBe(true);
		const tripDetailsUrl = global.fetch.mock.calls
			.map(([url]) => url)
			.find((u) => u.includes('/trip-details/'));
		expect(tripDetailsUrl).toContain('includeStatus=false');
	});

	test('tries the next boardable trip when the first trip has no usable shape', async () => {
		const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const resilientRoute = {
			...routes[0],
			tripCandidates: [
				{ id: 't_stale', serviceDate: 20260904 },
				{ id: 't_good', serviceDate: 20260904 }
			]
		};
		global.fetch = vi.fn(async (url) => {
			if (url.includes('/trip-details/t_stale')) return { ok: false, status: 500 };
			if (url.includes('/trip-details/t_good')) {
				return {
					ok: true,
					json: async () => ({
						data: {
							entry: { schedule: { stopTimes: [{ stopId: 'stop_good' }] } },
							references: { trips: [{ id: 't_good', shapeId: 'shape_good' }] }
						}
					})
				};
			}
			if (url.includes('/shape/shape_good')) {
				return { ok: true, json: async () => ({ data: { entry: { points: 'encoded_good' } } }) };
			}
			throw new Error(`unexpected fetch: ${url}`);
		});

		const mapProvider = makeProvider();
		render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: [resilientRoute], routeColors: colors }
		});

		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1));
		expect(mapProvider.createPolyline).toHaveBeenCalledWith(
			'encoded_good',
			expect.objectContaining({ color: '#b02a37' })
		);
		expect(global.fetch.mock.calls[0][0]).toContain('serviceDate=20260904');
		expect(global.fetch.mock.calls.some(([url]) => url.includes('/stops-for-route/'))).toBe(false);
		expect(consoleWarnSpy).toHaveBeenCalledWith(
			'StopRoutesLayer: using alternate trip shape',
			expect.objectContaining({
				routeId: 'r_c',
				tripId: 't_good',
				shapeId: 'shape_good',
				failedTripIds: ['t_stale']
			})
		);
		expect(notifyRouteLinesFailed).not.toHaveBeenCalled();
		consoleWarnSpy.mockRestore();
	});

	test('uses every route-level polyline when all boardable trip shapes fail', async () => {
		const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const resilientRoute = {
			...routes[0],
			tripCandidates: [{ id: 't_bad_1' }, { id: 't_bad_2' }, { id: 't_bad_3' }, { id: 't_bad_4' }]
		};
		global.fetch = vi.fn(async (url) => {
			if (url.includes('/trip-details/')) return { ok: false, status: 500 };
			if (url.includes('/stops-for-route/r_c')) {
				return {
					ok: true,
					json: async () => ({
						data: {
							entry: {
								polylines: [
									{ points: 'fallback_a' },
									{ points: 'fallback_b' },
									{ points: 'fallback_a' }
								]
							},
							references: { stops: [{ id: 'fallback_stop' }] }
						}
					})
				};
			}
			throw new Error(`unexpected fetch: ${url}`);
		});

		const mapProvider = makeProvider();
		render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: [resilientRoute], routeColors: colors }
		});

		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));
		expect(mapProvider.createPolyline.mock.calls.map(([points]) => points)).toEqual([
			'fallback_a',
			'fallback_b'
		]);
		const attemptedTrips = global.fetch.mock.calls
			.map(([url]) => url)
			.filter((url) => url.includes('/trip-details/'));
		expect(attemptedTrips).toHaveLength(3);
		expect(attemptedTrips.some((url) => url.includes('t_bad_4'))).toBe(false);
		expect(mapProvider.revealPolylines).toHaveBeenCalledWith({
			only: expect.arrayContaining([expect.any(Object), expect.any(Object)]),
			duration: 0.8
		});
		expect(consoleWarnSpy).toHaveBeenCalledWith(
			'StopRoutesLayer: using route-level shape fallback',
			expect.objectContaining({
				routeId: 'r_c',
				tripIds: ['t_bad_1', 't_bad_2', 't_bad_3']
			})
		);
		expect(notifyRouteLinesFailed).not.toHaveBeenCalled();
		consoleWarnSpy.mockRestore();
	});

	// $bindable writes land on the parent's reactive state, and $state is a runes
	// macro that only compiles in a .svelte/.svelte.js module — so a plain
	// .test.js can't create the proxy to read back. Use a support harness, the
	// same pattern as the existing support/reactiveStop.svelte.js.
	test('reports the ring-dot stops from the drawn trips, with a shared stop won by the first route in lane order', async () => {
		const bindings = createLayerBindings();
		const mapProvider = makeProvider();

		// r_c arrives sooner, but arrival order changes as buses leave. Its response
		// is delayed too: which one loads first must not matter either.
		global.fetch = vi.fn(async (url) => {
			if (url.includes('/trip-details/t_c')) {
				await flush(20);
				return {
					ok: true,
					json: async () => ({
						data: {
							entry: {
								schedule: { stopTimes: [{ stopId: 'shared_stop' }, { stopId: 'stop_c_only' }] }
							},
							references: { trips: [{ id: 't_c', shapeId: 'shape_t_c' }] }
						}
					})
				};
			}
			if (url.includes('/trip-details/t_22')) {
				return {
					ok: true,
					json: async () => ({
						data: {
							entry: {
								schedule: { stopTimes: [{ stopId: 'shared_stop' }, { stopId: 'stop_22_only' }] }
							},
							references: { trips: [{ id: 't_22', shapeId: 'shape_t_22' }] }
						}
					})
				};
			}
			return { ok: true, json: async () => ({ data: { entry: { points: encoded } } }) };
		});

		render(StopRoutesLayer, {
			props: {
				mapProvider,
				activeRoutes: routes,
				routeColors: colors,
				get routeStopIds() {
					return bindings.routeStopIds;
				},
				set routeStopIds(value) {
					bindings.routeStopIds = value;
				}
			}
		});

		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));
		expect(bindings.routeStopIds.get('shared_stop')).toBe('#e0a021');
		expect(bindings.routeStopIds.get('stop_c_only')).toBe('#b02a37');
		expect(bindings.routeStopIds.get('stop_22_only')).toBe('#e0a021');
	});

	const lastLanes = (mapProvider) =>
		new Map(mapProvider.setLane.mock.calls.map(([polyline, lane]) => [polyline.id, lane]));
	const coloredPolylines = () =>
		vi.fn((points, { color }) => ({ id: color === '#b02a37' ? 'c' : '22' }));

	test('draws routes that share a street beside each other, whichever loads or arrives first', async () => {
		const longitudes = [];
		for (const activeRoutes of [routes, [...routes].reverse()]) {
			const mapProvider = makeProvider({ createPolyline: coloredPolylines() });
			const { unmount } = render(StopRoutesLayer, {
				props: { mapProvider, activeRoutes, routeColors: colors }
			});
			await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));

			const lanes = lastLanes(mapProvider);
			longitudes.push(['c', '22'].map((id) => lanes.get(id).path[5].lng));
			expect(mapProvider.stackPolylines).toHaveBeenLastCalledWith([{ id: '22' }, { id: 'c' }]);
			unmount();
		}

		const [[c, twentyTwo], reversed] = longitudes;
		expect(twentyTwo).toBeLessThan(STREET[0][1]);
		expect(c).toBeGreaterThan(STREET[0][1]);
		expect(reversed).toEqual([c, twentyTwo]);
	});

	test('moves a route back to the middle of its street when it has it to itself again', async () => {
		const mapProvider = makeProvider({ createPolyline: coloredPolylines() });
		const { rerender } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: routes, routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));

		await rerender({ activeRoutes: [routes[0]] });

		const { path } = lastLanes(mapProvider).get('c');
		expect(path.map(({ lat, lng }) => [lat, lng])).toEqual(STREET);
	});

	test('redraws the lanes for a new zoom, but not for a nudge', async () => {
		let zoomed;
		const stop = vi.fn();
		const mapProvider = makeProvider({
			onZoomChange: vi.fn((callback) => {
				zoomed = callback;
				return stop;
			})
		});
		const { unmount } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: routes, routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));
		const zoomTo = (zoom) => {
			mapProvider.setLane.mockClear();
			mapProvider.getScaleZoom.mockReturnValue(zoom);
			zoomed();
		};

		zoomTo(16.1);
		expect(mapProvider.setLane).not.toHaveBeenCalled();
		zoomTo(12);
		expect(mapProvider.setLane).toHaveBeenCalledTimes(2);
		expect(mapProvider.setLane.mock.lastCall[1].weight).toBe(laneStyle(12).weight);

		unmount();
		expect(stop).toHaveBeenCalled();
	});

	test('widens the opened route and fades the others, until it is closed', async () => {
		const mapProvider = makeProvider({ createPolyline: coloredPolylines() });
		const { rerender } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: routes, routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));
		const { weight } = laneStyle(16);

		await rerender({ promotedRouteId: 'r_c' });
		expect(lastLanes(mapProvider).get('c')).toMatchObject({
			weight: weight + OPENED_EXTRA_WEIGHT,
			opacity: 1
		});
		expect(lastLanes(mapProvider).get('22')).toMatchObject({ weight, opacity: FADED_OPACITY });

		// Nothing is drawn for this one, so nothing should fade for it.
		await rerender({ promotedRouteId: 'r_never_drawn' });
		for (const lane of lastLanes(mapProvider).values()) {
			expect(lane).toMatchObject({ weight, opacity: 1 });
		}
	});

	test('drops a route whose shape fetch fails without losing the others', async () => {
		const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		mockShapeFetches({ failRouteId: 'r_22' });
		const mapProvider = makeProvider();
		const { unmount } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: routes, routeColors: colors }
		});

		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1));
		expect(mapProvider.createPolyline.mock.calls[0][1].color).toBe('#b02a37');

		// Prove the second route actually failed rather than just being slow:
		// give its (already-settled) rejected fetch time to reach drawRoutes,
		// then assert createPolyline never gets a second call and the failure
		// was logged for the right route.
		await flush(20);
		expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1);
		expect(consoleErrorSpy).toHaveBeenCalledWith(
			'StopRoutesLayer: could not load shape',
			'r_22',
			expect.any(Error)
		);
		expect(notifyRouteLinesFailed).not.toHaveBeenCalled();

		unmount();
		consoleErrorSpy.mockRestore();
	});

	describe('when the server is struggling', () => {
		const RETRY_MS = 30_000;
		const requests = (part) => global.fetch.mock.calls.filter(([url]) => url.includes(part));
		const failingFetch = (status) => vi.fn(async () => ({ ok: false, status }));
		const renderLayer = (mapProvider, activeRoutes = routes) =>
			render(StopRoutesLayer, { props: { mapProvider, activeRoutes, routeColors: colors } });

		beforeEach(() => {
			vi.useFakeTimers();
			vi.spyOn(console, 'error').mockImplementation(() => {});
			vi.spyOn(console, 'warn').mockImplementation(() => {});
		});
		afterEach(() => {
			vi.useRealTimers();
			vi.restoreAllMocks();
		});

		test('asks for two routes at a time, soonest arrival first', async () => {
			const answers = [];
			global.fetch = vi.fn(() => new Promise((resolve) => answers.push(resolve)));
			const many = ['a', 'b', 'c', 'd'].map((id) => ({
				id: `r_${id}`,
				name: id,
				tripId: `t_${id}`
			}));
			renderLayer(makeProvider(), many);
			await vi.advanceTimersByTimeAsync(0);
			const asked = () => requests('/trip-details/').map(([url]) => url.match(/t_\w/)[0]);
			expect(asked()).toEqual(['t_a', 't_b']);

			answers[0]({ ok: false, status: 502 });
			await vi.advanceTimersByTimeAsync(0);
			expect(asked()).toEqual(['t_a', 't_b', 't_c']);
		});

		test('asks for nothing more about a route the server refused, until the retry', async () => {
			global.fetch = failingFetch(502);
			const tripCandidates = [{ id: 't_1' }, { id: 't_2' }];
			renderLayer(makeProvider(), [{ ...routes[0], tripCandidates }]);
			await vi.advanceTimersByTimeAsync(RETRY_MS - 1);
			expect(global.fetch).toHaveBeenCalledTimes(1);

			await vi.advanceTimersByTimeAsync(1);
			expect(requests('/trip-details/')).toHaveLength(3);
			expect(requests('/stops-for-route/')).toHaveLength(1);
		});

		test('quietly draws a failed route on the retry', async () => {
			global.fetch = failingFetch(502);
			const mapProvider = makeProvider();
			renderLayer(mapProvider);
			await vi.advanceTimersByTimeAsync(0);
			expect(mapProvider.createPolyline).not.toHaveBeenCalled();

			mockShapeFetches();
			await vi.advanceTimersByTimeAsync(RETRY_MS);
			expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2);
			expect(notifyRouteLinesFailed).not.toHaveBeenCalled();
		});

		test('names the routes still missing after the retry, once', async () => {
			mockShapeFetches({ failRouteId: 'r_22' });
			renderLayer(makeProvider());
			await vi.advanceTimersByTimeAsync(0);
			expect(notifyRouteLinesFailed).not.toHaveBeenCalled();

			global.fetch = failingFetch(502);
			await vi.advanceTimersByTimeAsync(RETRY_MS);
			expect(notifyRouteLinesFailed.mock.calls).toEqual([[['22']]]);
			await vi.advanceTimersByTimeAsync(RETRY_MS * 3);
			expect(notifyRouteLinesFailed).toHaveBeenCalledOnce();
		});

		test('retries on time even as other routes come and go', async () => {
			mockShapeFetches();
			const answer = global.fetch;
			global.fetch = vi.fn((url) =>
				url.includes('t_bad') ? Promise.resolve({ ok: false, status: 502 }) : answer(url)
			);
			const mapProvider = makeProvider();
			const failing = { ...routes[0], tripCandidates: [{ id: 't_bad' }, { id: 't_c' }] };
			const { rerender } = renderLayer(mapProvider, [failing]);
			await vi.advanceTimersByTimeAsync(RETRY_MS - 5000);
			await rerender({ activeRoutes: [failing, routes[1]] });
			expect(requests('t_c')).toHaveLength(0);

			await vi.advanceTimersByTimeAsync(5000);
			expect(requests('/trip-details/t_c')).toHaveLength(1);
			expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2);
		});

		test('asks again about a route that failed only just before the retry', async () => {
			global.fetch = failingFetch(500);
			const mapProvider = makeProvider();
			const { rerender } = renderLayer(mapProvider, [routes[0]]);
			await vi.advanceTimersByTimeAsync(RETRY_MS - 5000);
			await rerender({ activeRoutes: routes });
			await vi.advanceTimersByTimeAsync(0);

			mockShapeFetches();
			await vi.advanceTimersByTimeAsync(5000);
			expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2);
			expect(notifyRouteLinesFailed).not.toHaveBeenCalled();
		});

		test('forgets the retry once the stop is closed', async () => {
			global.fetch = failingFetch(502);
			const { unmount } = renderLayer(makeProvider());
			await vi.advanceTimersByTimeAsync(0);
			unmount();
			await vi.advanceTimersByTimeAsync(RETRY_MS);
			expect(global.fetch).toHaveBeenCalledTimes(2);
			expect(notifyRouteLinesFailed).not.toHaveBeenCalled();
		});
	});

	test('tears down its own polylines and vehicles on destroy', async () => {
		const mapProvider = makeProvider();
		const { unmount } = render(StopRoutesLayer, {
			props: {
				mapProvider,
				activeRoutes: routes,
				routeColors: colors,
				vehicles: [vehicle('v1', 'r_c', ['t_c'])]
			}
		});
		await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));

		unmount();

		// Self-scoped: not a map-wide clear, which would also strip a route
		// SearchPane just drew over an open stop sheet.
		expect(mapProvider.removePolyline).toHaveBeenCalledTimes(2);
		expect(mapProvider.removeVehicleMarker).toHaveBeenCalledTimes(1);
		expect(mapProvider.removeVehicleMarker).toHaveBeenCalledWith({ vehicleId: 'v1' });
		expect(mapProvider.clearVehicleMarkers).not.toHaveBeenCalled();
	});

	// The headline regression this diff guards against (strand-route-on-search-
	// select): teardown used to call the map-wide clearAllPolylines(), which
	// would also strip a polyline a sibling component drew directly on the
	// shared provider — e.g. SearchPane drawing a newly selected route while a
	// stop sheet (and therefore this layer) was still open. This provider fake
	// models the map's actual polyline set, including a "foreign" polyline
	// never handed to this layer, so a map-wide clear is distinguishable from a
	// self-scoped one. Fails against the old `mapProvider.clearAllPolylines()`
	// teardown, which would empty `onMap` entirely.
	test('removes only its own polylines on teardown, leaving a foreign one (e.g. one SearchPane just drew) untouched', async () => {
		const onMap = new Set();
		let nextId = 0;
		const mapProvider = makeProvider({
			createPolyline: vi.fn(async () => {
				const polyline = { id: `own-${nextId++}` };
				onMap.add(polyline);
				return polyline;
			}),
			revealPolylines: vi.fn(),
			clearAllPolylines: vi.fn(() => onMap.clear()),
			clearVehicleMarkers: vi.fn(),
			removePolyline: vi.fn((polyline) => onMap.delete(polyline)),
			setPolylineLayer: vi.fn()
		});

		const { unmount } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: routes, routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));
		const ownPolylines = [...onMap];
		expect(ownPolylines).toHaveLength(2);

		// A route SearchPane drew directly on the shared provider — this layer
		// never created it and has no reference to it.
		const foreignPolyline = { id: 'searchpane-route' };
		onMap.add(foreignPolyline);

		unmount();

		expect(onMap.has(foreignPolyline)).toBe(true);
		for (const polyline of ownPolylines) {
			expect(onMap.has(polyline)).toBe(false);
		}
		expect(mapProvider.clearAllPolylines).not.toHaveBeenCalled();
	});

	// Finding 1 (CRITICAL): StopPane polls arrivals every 30s, and
	// MapExperience's $derived recomputes activeRoutes/routeColors from
	// scratch every poll, handing this layer a fresh array/Map with identical
	// content. Keying the redraw on identity tore everything down and redrew
	// it on every poll.
	test('does not redraw when activeRoutes/routeColors are new but structurally identical', async () => {
		const mapProvider = makeProvider();
		const { rerender } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: routes, routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));
		const fetchCallsAfterFirstDraw = global.fetch.mock.calls.length;
		const removeCallsAfterFirstDraw = mapProvider.removePolyline.mock.calls.length;

		const sameRoutes = routes.map((route) => ({ ...route }));
		const sameColors = new Map(Array.from(colors, ([id, value]) => [id, { ...value }]));
		await rerender({ mapProvider, activeRoutes: sameRoutes, routeColors: sameColors });
		await flush();

		expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2);
		expect(global.fetch.mock.calls.length).toBe(fetchCallsAfterFirstDraw);
		expect(mapProvider.removePolyline.mock.calls.length).toBe(removeCallsAfterFirstDraw);
	});

	test('does not redraw when polling only changes a route candidate list', async () => {
		const mapProvider = makeProvider();
		const initialRoutes = [{ ...routes[0], tripCandidates: [{ id: 't_c' }, { id: 't_c_next' }] }];
		const { rerender } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: initialRoutes, routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1));
		const fetchCallsAfterFirstDraw = global.fetch.mock.calls.length;

		await rerender({
			mapProvider,
			activeRoutes: [{ ...routes[0], tripCandidates: [{ id: 't_c_next' }, { id: 't_c_later' }] }],
			routeColors: colors
		});
		await flush();

		expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1);
		expect(global.fetch).toHaveBeenCalledTimes(fetchCallsAfterFirstDraw);
		expect(mapProvider.removePolyline).not.toHaveBeenCalled();
	});

	test('recolors only the line whose color changed, without redrawing it', async () => {
		const mapProvider = makeProvider();
		const { rerender } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: routes, routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));

		const changedColors = new Map(colors);
		changedColors.set('r_c', { ...colors.get('r_c'), line: '#000000' });
		const fetchCallsBefore = global.fetch.mock.calls.length;
		await rerender({ mapProvider, activeRoutes: routes, routeColors: changedColors });
		await flush();

		expect(mapProvider.setPolylineColor).toHaveBeenCalledTimes(1);
		expect(mapProvider.setPolylineColor).toHaveBeenCalledWith({ id: 'polyline' }, '#000000');
		expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2);
		expect(mapProvider.removePolyline).not.toHaveBeenCalled();
		expect(global.fetch).toHaveBeenCalledTimes(fetchCallsBefore);
	});

	test('draws its lines again, from cached shapes, after something else clears the map', async () => {
		const mapProvider = makeProvider();
		const { rerender } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: routes, routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));
		const fetchCallsBefore = global.fetch.mock.calls.length;

		mapProvider.hasPolyline.mockReturnValue(false);
		await rerender({ activeRoutes: [...routes] });
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(4));
		expect(global.fetch).toHaveBeenCalledTimes(fetchCallsBefore);
	});

	// Google creates lines asynchronously, so a theme change can land in between.
	test('a line whose color changes while it is being created ends up in the new color', async () => {
		const mapProvider = makeProvider();
		let finishCreating;
		mapProvider.createPolyline.mockImplementation(
			() => new Promise((resolve) => (finishCreating = () => resolve({ id: 'late' })))
		);
		const { rerender } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: [routes[0]], routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1));

		await rerender({ routeColors: new Map([['r_c', { line: '#000000' }]]) });
		finishCreating();

		await vi.waitFor(() =>
			expect(mapProvider.setPolylineColor).toHaveBeenCalledWith({ id: 'late' }, '#000000')
		);
		expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1);
	});

	// Opening an arrival on a route the map left out adds that route. The lines
	// already there must not flash.
	test('adds a newly opened route, already promoted, without touching the others', async () => {
		const mapProvider = makeProvider();
		const { rerender } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: [routes[0]], routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(1));

		await rerender({ activeRoutes: routes, promotedRouteId: 'r_22' });
		await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));

		expect(mapProvider.createPolyline.mock.lastCall[1]).toMatchObject({
			color: '#e0a021',
			pane: ROUTE_PANE.PROMOTED
		});
		expect(mapProvider.removePolyline).not.toHaveBeenCalled();

		await rerender({ activeRoutes: [routes[0]], promotedRouteId: null });
		expect(mapProvider.removePolyline).toHaveBeenCalledTimes(1);
		expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2);
	});

	// Finding 2 (CRITICAL): a cold deep-link whose arrivals land before
	// initMap() resolves mounts this layer with mapProvider still null;
	// closing the sheet before the map finishes initializing must not throw
	// out of the destroy chain and abort sibling teardowns.
	test('does not throw on destroy when mapProvider is null', async () => {
		const { unmount } = render(StopRoutesLayer, {
			props: { mapProvider: null, activeRoutes: routes, routeColors: colors }
		});
		await flush();

		expect(() => unmount()).not.toThrow();
	});

	test('clears the map when the route set goes empty', async () => {
		const mapProvider = makeProvider();
		const { rerender } = render(StopRoutesLayer, {
			props: {
				mapProvider,
				activeRoutes: routes,
				routeColors: colors,
				vehicles: [vehicle('v1', 'r_c', ['t_c'])]
			}
		});
		await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));

		await rerender({ activeRoutes: [], routeColors: new Map(), vehicles: [] });

		expect(mapProvider.removePolyline).toHaveBeenCalledTimes(2);
		expect(mapProvider.removeVehicleMarker).toHaveBeenCalledTimes(1);
	});

	// Finding 5 (IMPORTANT): Google's createPolyline is async (it awaits
	// importLibrary), so a supersede's clearAllPolylines() can run before a
	// stale create resolves. The stale create must not orphan its polyline on
	// the map.
	test('removes a polyline that resolves after a newer selection has superseded it', async () => {
		let resolveStaleCreate;
		const staleCreatePromise = new Promise((resolve) => {
			resolveStaleCreate = resolve;
		});
		const stalePolyline = { id: 'stale' };
		const freshPolyline = { id: 'fresh' };
		let createCalls = 0;

		const mapProvider = makeProvider({
			createPolyline: vi.fn(async () => {
				createCalls++;
				if (createCalls === 1) {
					return staleCreatePromise.then(() => stalePolyline);
				}
				return freshPolyline;
			}),
			revealPolylines: vi.fn(),
			clearAllPolylines: vi.fn(),
			clearVehicleMarkers: vi.fn(),
			removePolyline: vi.fn()
		});

		const { rerender } = render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: [routes[0]], routeColors: colors }
		});
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1));

		// Supersede before the first create resolves.
		await rerender({ mapProvider, activeRoutes: [routes[1]], routeColors: colors });
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));

		resolveStaleCreate();
		await vi.waitFor(() => expect(mapProvider.removePolyline).toHaveBeenCalledWith(stalePolyline));
	});

	// Finding 6 (IMPORTANT): drawRoutes(...) and the vehicle-poll .then(...)
	// chain both run detached from the effect, with no .catch — a throw from
	// createPolyline (outside fetchRouteShape's own try/catch) must not
	// produce an unhandled promise rejection.
	test('does not produce an unhandled rejection when createPolyline throws', async () => {
		const unhandled = [];
		const onUnhandledRejection = (reason) => unhandled.push(reason);
		process.on('unhandledRejection', onUnhandledRejection);
		const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const mapProvider = makeProvider({
			createPolyline: vi.fn(async () => {
				throw new Error('boom');
			}),
			revealPolylines: vi.fn(),
			clearAllPolylines: vi.fn(),
			clearVehicleMarkers: vi.fn(),
			removePolyline: vi.fn()
		});

		render(StopRoutesLayer, { props: { mapProvider, activeRoutes: routes, routeColors: colors } });

		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalled());
		await flush(20);

		expect(notifyRouteLinesFailed).not.toHaveBeenCalled();

		expect(consoleErrorSpy).toHaveBeenCalledWith(
			'StopRoutesLayer: could not create polyline',
			expect.any(String),
			expect.any(Error)
		);
		process.off('unhandledRejection', onUnhandledRejection);
		consoleErrorSpy.mockRestore();
		expect(unhandled).toHaveLength(0);
	});

	// Finding 7 (IMPORTANT): routeStopIds must not go stale across a stop
	// switch — it's cleared at the top of drawRoutes rather than only once a
	// (possibly failing) shape resolves.
	test('clears routeStopIds immediately on a redraw, before any shape resolves', async () => {
		const bindings = createLayerBindings();
		const mapProvider = makeProvider();
		const { rerender } = render(StopRoutesLayer, {
			props: {
				mapProvider,
				activeRoutes: routes,
				routeColors: colors,
				get routeStopIds() {
					return bindings.routeStopIds;
				},
				set routeStopIds(value) {
					bindings.routeStopIds = value;
				}
			}
		});
		await vi.waitFor(() => expect(bindings.routeStopIds.size).toBe(2));

		// A new stop's routes, all of whose shapes will fail to fetch — the
		// previous stop's ring dots must not linger.
		global.fetch = vi.fn(async () => ({ ok: false, status: 500 }));
		const otherRoutes = [
			{ id: 'r_x', shortName: 'X', type: 3, tripId: 't_x', gtfsColor: '000000' }
		];
		const otherColors = new Map([['r_x', { line: '#000000', badgeBg: '000000', badgeFg: 'fff' }]]);
		await rerender({ mapProvider, activeRoutes: otherRoutes, routeColors: otherColors });

		expect(bindings.routeStopIds.size).toBe(0);
	});

	// The headline regression this diff guards against: deleting both
	// untrack() calls currently leaves every other test passing, because
	// promotedRouteId/highlightedTripId only affect trip-expansion styling
	// that these tests don't otherwise observe.
	test('does not re-run the redraw effect when promotedRouteId or highlightedTripId change', async () => {
		const mapProvider = makeProvider();
		const colorGetSpy = vi.spyOn(colors, 'get');
		const { rerender } = render(StopRoutesLayer, {
			props: {
				mapProvider,
				activeRoutes: routes,
				routeColors: colors,
				promotedRouteId: null,
				highlightedTripId: null
			}
		});
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));
		const fetchCallsBefore = global.fetch.mock.calls.length;
		const colorGetCallsBefore = colorGetSpy.mock.calls.length;

		// Partial props only: reassigning activeRoutes/routeColors themselves
		// (even to the same reference) makes the test harness's $state props
		// wrapper treat them as changed, which would mask what we're testing.
		// Changing only promotedRouteId/highlightedTripId isolates it.
		await rerender({ promotedRouteId: 'r_c', highlightedTripId: 't_c' });
		await flush();

		expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2);
		expect(global.fetch.mock.calls.length).toBe(fetchCallsBefore);
		// If the effect re-ran at all (even if guarded from redrawing by the
		// content signature), it would recompute the signature and read
		// colors.get() again for every route.
		expect(colorGetSpy.mock.calls.length).toBe(colorGetCallsBefore);

		colorGetSpy.mockRestore();
	});
});

// Task 10b: expanding an arrival row promotes its route and highlights its
// vehicle. The main redraw effect above deliberately excludes
// promotedRouteId/highlightedTripId as dependencies (see the previous test);
// this second effect is what actually makes expansion do something, without
// touching the main effect's redraw guarantees.
describe('StopRoutesLayer — trip expansion (promote route / highlight vehicle)', () => {
	function makePromotableProvider() {
		const polyC = { id: 'poly_c' };
		const poly22 = { id: 'poly_22' };
		const mapProvider = makeProvider({
			createPolyline: vi.fn(async (points, options) =>
				options.color === '#b02a37' ? polyC : poly22
			),
			revealPolylines: vi.fn(),
			clearAllPolylines: vi.fn(),
			clearVehicleMarkers: vi.fn(),
			removePolyline: vi.fn(),
			setPolylineLayer: vi.fn()
		});
		return { mapProvider, polyC, poly22 };
	}

	beforeEach(() => {
		vi.clearAllMocks();
		mockShapeFetches();
	});

	// The deliverable: expansion must re-pane, not redraw. If this regresses to
	// a full redraw, createPolyline/fetch counts below would climb.
	test('promotes the newly expanded route and demotes the previous one, without any createPolyline or fetch call', async () => {
		const { mapProvider, polyC, poly22 } = makePromotableProvider();
		const { rerender } = render(StopRoutesLayer, {
			props: {
				mapProvider,
				activeRoutes: routes,
				routeColors: colors,
				promotedRouteId: null,
				highlightedTripId: null
			}
		});
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));
		const fetchCallsBefore = global.fetch.mock.calls.length;
		const removeCallsBefore = mapProvider.removePolyline.mock.calls.length;

		await rerender({ promotedRouteId: 'r_c', highlightedTripId: 't_c' });
		await flush();

		expect(mapProvider.setPolylineLayer).toHaveBeenCalledWith(polyC, ROUTE_PANE.PROMOTED);

		mapProvider.setPolylineLayer.mockClear();
		await rerender({ promotedRouteId: 'r_22', highlightedTripId: 't_22' });
		await flush();

		expect(mapProvider.setPolylineLayer).toHaveBeenCalledWith(polyC, ROUTE_PANE.LINE);
		expect(mapProvider.setPolylineLayer).toHaveBeenCalledWith(poly22, ROUTE_PANE.PROMOTED);

		expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2);
		expect(global.fetch.mock.calls.length).toBe(fetchCallsBefore);
		// Promoting/demoting must not tear down and redraw anything.
		expect(mapProvider.removePolyline.mock.calls.length).toBe(removeCallsBefore);
	});

	describe('pointing', () => {
		const { weight } = laneStyle(16);

		async function renderDrawn(props = {}) {
			const { mapProvider, polyC, poly22 } = makePromotableProvider();
			const view = render(StopRoutesLayer, {
				props: { mapProvider, activeRoutes: routes, routeColors: colors, ...props }
			});
			await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));
			mapProvider.setLane.mockClear();
			mapProvider.stackPolylines.mockClear();
			return { ...view, mapProvider, polyC, poly22 };
		}

		test('widens and raises only the line pointed at, until the pointer leaves', async () => {
			const { rerender, mapProvider, polyC, poly22 } = await renderDrawn();

			for (const [pointedRouteId, line] of [
				['r_c', polyC],
				['r_22', poly22]
			]) {
				mapProvider.setLane.mockClear();
				await rerender({ pointedRouteId });
				expect(mapProvider.setLane).toHaveBeenLastCalledWith(
					line,
					expect.objectContaining({ weight: weight + POINTED_EXTRA_WEIGHT, opacity: 1 })
				);
				expect(mapProvider.stackPolylines.mock.lastCall[0].at(-1)).toBe(line);
			}

			mapProvider.setLane.mockClear();
			await rerender({ pointedRouteId: null });
			expect(mapProvider.setLane.mock.calls).toEqual([
				[poly22, expect.objectContaining({ weight, opacity: 1 })]
			]);
		});

		test('brings a faded line back while it is pointed at', async () => {
			const { rerender, mapProvider, poly22 } = await renderDrawn({ promotedRouteId: 'r_c' });
			await rerender({ pointedRouteId: 'r_22' });
			expect(mapProvider.setLane).toHaveBeenLastCalledWith(
				poly22,
				expect.objectContaining({ opacity: 1 })
			);
			await rerender({ pointedRouteId: null });
			expect(mapProvider.setLane).toHaveBeenLastCalledWith(
				poly22,
				expect.objectContaining({ opacity: FADED_OPACITY })
			);
		});

		test('reports the line under the pointer, even if it is left late or taken off the map', async () => {
			const onRoutePoint = vi.fn();
			const { rerender, mapProvider } = await renderDrawn({ onRoutePoint });
			const pointAt = Object.fromEntries(
				mapProvider.createPolyline.mock.calls.map(([, { color, onPoint }]) => [
					color === '#b02a37' ? 'r_c' : 'r_22',
					onPoint
				])
			);

			pointAt.r_c(true);
			expect(onRoutePoint).toHaveBeenLastCalledWith('r_c');
			pointAt.r_22(true);
			pointAt.r_c(false);
			expect(onRoutePoint).toHaveBeenLastCalledWith('r_22');

			await rerender({ activeRoutes: routes.filter(({ id }) => id !== 'r_22') });
			expect(onRoutePoint).toHaveBeenLastCalledWith(null);
		});

		test('keeps a route pointed at while the pointer crosses from one of its lines to another', async () => {
			global.fetch = vi.fn(async (url) =>
				url.includes('/stops-for-route/')
					? {
							ok: true,
							json: async () => ({
								data: {
									entry: { polylines: [{ points: 'fallback_a' }, { points: 'fallback_b' }] },
									references: { stops: [] }
								}
							})
						}
					: { ok: false, status: 404 }
			);
			const { mapProvider } = makePromotableProvider();
			const onRoutePoint = vi.fn();
			render(StopRoutesLayer, {
				props: {
					mapProvider,
					activeRoutes: routes.filter(({ id }) => id === 'r_c'),
					routeColors: colors,
					onRoutePoint
				}
			});
			await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));
			const [first, second] = mapProvider.createPolyline.mock.calls.map(([, o]) => o.onPoint);

			first(true);
			second(true);
			first(false);
			expect(onRoutePoint).toHaveBeenLastCalledWith('r_c');
			second(false);
			expect(onRoutePoint).toHaveBeenLastCalledWith(null);
		});

		test('a tap does not count as pointing', async () => {
			const onRoutePoint = vi.fn();
			const { mapProvider } = await renderDrawn({ onRoutePoint });
			const { onPoint } = mapProvider.createPolyline.mock.calls[0][1];
			// jsdom's own pointer events have no pointerType.
			const use = (type, pointerType) =>
				window.dispatchEvent(Object.assign(new Event(type), { pointerType }));

			use('pointerdown', 'touch');
			onPoint(true);
			expect(onRoutePoint).not.toHaveBeenCalled();

			// The same device can have a mouse.
			use('pointermove', 'mouse');
			onPoint(true);
			expect(onRoutePoint).toHaveBeenLastCalledWith('r_c');
		});
	});

	// promotedRouteId can legitimately name a route whose shape fetch failed —
	// there is nothing drawn for it to re-pane, and that must not throw or call
	// setPolylineLayer with an undefined polyline.
	test('a promotedRouteId with no drawn polyline is a no-op', async () => {
		const mapProvider = makeProvider();
		const { rerender } = render(StopRoutesLayer, {
			props: {
				mapProvider,
				activeRoutes: routes,
				routeColors: colors,
				promotedRouteId: null,
				highlightedTripId: null
			}
		});
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));

		await rerender({ promotedRouteId: 'r_never_drawn', highlightedTripId: null });
		await flush();

		expect(mapProvider.setPolylineLayer).not.toHaveBeenCalled();
	});

	// Leaflet re-adds a demoted line in front of the rest.
	test('puts the lines back in order after demoting a route, leaving out the opened one', async () => {
		const { mapProvider, polyC } = makePromotableProvider();
		const { rerender } = render(StopRoutesLayer, {
			props: {
				mapProvider,
				activeRoutes: routes,
				routeColors: colors,
				promotedRouteId: null,
				highlightedTripId: null
			}
		});
		await vi.waitFor(() => expect(mapProvider.revealPolylines).toHaveBeenCalledTimes(2));

		await rerender({ promotedRouteId: 'r_c', highlightedTripId: 't_c' });
		mapProvider.setPolylineLayer.mockClear();
		mapProvider.stackPolylines.mockClear();
		await rerender({ promotedRouteId: 'r_22', highlightedTripId: 't_22' });

		expect(mapProvider.setPolylineLayer).toHaveBeenCalledWith(polyC, ROUTE_PANE.LINE);
		expect(mapProvider.stackPolylines).toHaveBeenLastCalledWith([polyC]);
		expect(mapProvider.stackPolylines.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
			mapProvider.setPolylineLayer.mock.invocationCallOrder.at(-1)
		);
	});
});

describe('StopRoutesLayer — vehicles', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockShapeFetches();
	});
	afterEach(() => vi.useRealTimers());

	// provider.*VehicleMarker(…, status, trip, routeType, emphasis, color[, handlers])
	const emphasisById = (mock) =>
		Object.fromEntries(
			mock.mock.calls.map((call) => {
				const at = call.findIndex((arg) => arg?.position);
				return [call[at].vehicleId, call[at + 3]];
			})
		);

	function renderVehicles(mapProvider, props) {
		return render(StopRoutesLayer, {
			props: { mapProvider, activeRoutes: routes, routeColors: colors, ...props }
		});
	}

	test('draws each vehicle in its route color and requests no vehicle feed', () => {
		const mapProvider = makeProvider();
		const v1 = vehicle('v1', 'r_c', ['t_c']);
		renderVehicles(mapProvider, { vehicles: [v1] });

		expect(mapProvider.addVehicleMarker).toHaveBeenCalledTimes(1);
		expect(mapProvider.addVehicleMarker).toHaveBeenCalledWith(
			v1.status,
			v1.trip,
			3,
			'normal',
			'#b02a37',
			{ onSelect: expect.any(Function), onPoint: expect.any(Function) }
		);
		expect(global.fetch.mock.calls.some(([url]) => url.includes('trips-for-route'))).toBe(false);
	});

	test('moves, adds and removes markers as the arrivals change', async () => {
		const mapProvider = makeProvider();
		const v1 = vehicle('v1', 'r_c', ['t_c']);
		const v2 = vehicle('v2', 'r_22', ['t_22']);
		const v3 = vehicle('v3', 'r_22', ['t_22b']);
		const { rerender } = renderVehicles(mapProvider, { vehicles: [v1, v2] });

		await rerender({ vehicles: [v2, v3] });

		expect(mapProvider.removeVehicleMarker).toHaveBeenCalledTimes(1);
		expect(mapProvider.removeVehicleMarker).toHaveBeenCalledWith({ vehicleId: 'v1' });
		expect(mapProvider.updateVehicleMarker).toHaveBeenCalledTimes(1);
		expect(mapProvider.updateVehicleMarker.mock.calls[0][0]).toEqual({ vehicleId: 'v2' });
		expect(mapProvider.addVehicleMarker).toHaveBeenCalledTimes(3);
	});

	test('highlights the opened arrival, including a later trip by the same vehicle', async () => {
		const mapProvider = makeProvider();
		const { rerender } = renderVehicles(mapProvider, {
			vehicles: [vehicle('v1', 'r_c', ['t_c', 't_c_later']), vehicle('v2', 'r_22', ['t_22'])]
		});
		expect(emphasisById(mapProvider.addVehicleMarker)).toEqual({ v1: 'normal', v2: 'normal' });

		await rerender({ highlightedTripId: 't_c_later' });
		expect(emphasisById(mapProvider.updateVehicleMarker)).toEqual({ v1: 'selected', v2: 'faded' });
	});

	test('highlights only the opened vehicle when several share a trip', () => {
		const mapProvider = makeProvider();
		renderVehicles(mapProvider, {
			vehicles: [vehicle('v1', 'r_c', ['t_c']), vehicle('v2', 'r_c', ['t_c'])],
			highlightedTripId: 't_c',
			highlightedVehicleId: 'v2'
		});
		expect(emphasisById(mapProvider.addVehicleMarker)).toEqual({ v1: 'faded', v2: 'selected' });
	});

	test('points out the vehicle whose arrival the rider is pointing at', async () => {
		const mapProvider = makeProvider();
		const { rerender } = renderVehicles(mapProvider, {
			vehicles: [vehicle('v1', 'r_c', ['t_c']), vehicle('v2', 'r_22', ['t_22'])],
			pointedVehicleKey: 'v1'
		});
		expect(emphasisById(mapProvider.addVehicleMarker)).toEqual({ v1: 'pointed', v2: 'normal' });

		await rerender({ highlightedTripId: 't_c' });
		expect(emphasisById(mapProvider.updateVehicleMarker)).toEqual({ v1: 'selected', v2: 'faded' });
	});

	test('reports the vehicle a rider picks or points at, as it is now', async () => {
		const mapProvider = makeProvider();
		const onVehicleSelect = vi.fn();
		const onVehiclePoint = vi.fn();
		const { rerender } = renderVehicles(mapProvider, {
			vehicles: [vehicle('v1', 'r_c', ['t_c'])],
			onVehicleSelect,
			onVehiclePoint
		});
		const handlers = mapProvider.addVehicleMarker.mock.calls[0][5];
		await rerender({ vehicles: [vehicle('v1', 'r_c', ['t_next'])] });

		handlers.onSelect();
		expect(onVehicleSelect).toHaveBeenCalledWith(expect.objectContaining({ tripIds: ['t_next'] }));
		handlers.onPoint(true);
		expect(onVehiclePoint).toHaveBeenLastCalledWith('v1');
		handlers.onPoint(false);
		expect(onVehiclePoint).toHaveBeenLastCalledWith(null);
	});

	test('stops pointing at a vehicle that is taken off the map', async () => {
		const mapProvider = makeProvider();
		const onVehiclePoint = vi.fn();
		const { rerender } = renderVehicles(mapProvider, {
			vehicles: [vehicle('v1', 'r_c', ['t_c'])],
			onVehiclePoint
		});
		mapProvider.addVehicleMarker.mock.lastCall.at(-1).onPoint(true);
		await rerender({ vehicles: [] });
		expect(onVehiclePoint).toHaveBeenLastCalledWith(null);
	});

	describe('card', () => {
		const v1 = vehicle('v1', 'r_c', ['t_c']);
		const v2 = vehicle('v2', 'r_22', ['t_22']);

		test('opens on the chosen vehicle, moves to another, and closes', async () => {
			const mapProvider = makeProvider();
			const { rerender } = renderVehicles(mapProvider, { vehicles: [v1, v2] });
			expect(mapProvider.openVehiclePopup).not.toHaveBeenCalled();

			await rerender({ cardVehicleKey: 'v1' });
			expect(mapProvider.openVehiclePopup).toHaveBeenLastCalledWith(
				{ vehicleId: 'v1' },
				expect.anything()
			);
			await rerender({ cardVehicleKey: 'v2' });
			expect(mapProvider.closeVehiclePopup).toHaveBeenLastCalledWith({ vehicleId: 'v1' });
			expect(mapProvider.openVehiclePopup).toHaveBeenLastCalledWith(
				{ vehicleId: 'v2' },
				expect.anything()
			);
			await rerender({ cardVehicleKey: null });
			expect(mapProvider.closeVehiclePopup).toHaveBeenLastCalledWith({ vehicleId: 'v2' });
		});

		test('stays put when the arrivals update', async () => {
			const mapProvider = makeProvider();
			const { rerender } = renderVehicles(mapProvider, {
				vehicles: [v1, v2],
				cardVehicleKey: 'v1'
			});
			await rerender({ vehicles: [v2, v1] });
			expect(mapProvider.openVehiclePopup).toHaveBeenCalledTimes(1);
			expect(mapProvider.closeVehiclePopup).not.toHaveBeenCalled();
		});

		test('tells its owner when the rider or the map closes it, but not when it was asked to', async () => {
			const mapProvider = makeProvider();
			const onCardClose = vi.fn();
			const { rerender } = renderVehicles(mapProvider, {
				vehicles: [v1, v2],
				cardVehicleKey: 'v1',
				onCardClose
			});
			const [first] = mapProvider.openVehiclePopup.mock.calls;
			await rerender({ cardVehicleKey: 'v2' });
			first[1].onClose();
			expect(onCardClose).not.toHaveBeenCalled();

			mapProvider.openVehiclePopup.mock.calls.at(-1)[1].onClose();
			expect(onCardClose).toHaveBeenCalledOnce();
		});

		test('closes with its vehicle', async () => {
			const mapProvider = makeProvider();
			const onCardClose = vi.fn();
			const { rerender } = renderVehicles(mapProvider, {
				vehicles: [v1, v2],
				cardVehicleKey: 'v1',
				onCardClose
			});
			await rerender({ vehicles: [v2] });
			expect(onCardClose).toHaveBeenCalledOnce();
		});
	});

	test('refreshes markers between arrivals updates, so a silent vehicle can fade', () => {
		vi.useFakeTimers();
		const mapProvider = makeProvider();
		renderVehicles(mapProvider, { vehicles: [vehicle('v1', 'r_c', ['t_c'])] });
		expect(mapProvider.updateVehicleMarker).not.toHaveBeenCalled();

		vi.advanceTimersByTime(30_000);
		expect(mapProvider.updateVehicleMarker).toHaveBeenCalledTimes(1);
	});

	test('draws a vehicle again after something else cleared it from the map', async () => {
		const mapProvider = makeProvider();
		const vehicles = [vehicle('v1', 'r_c', ['t_c'])];
		const { rerender } = renderVehicles(mapProvider, { vehicles });

		mapProvider.hasVehicleMarker.mockReturnValueOnce(false);
		await rerender({ vehicles: [...vehicles] });
		expect(mapProvider.addVehicleMarker).toHaveBeenCalledTimes(2);
		expect(mapProvider.updateVehicleMarker).not.toHaveBeenCalled();
	});

	test('one vehicle that cannot be drawn does not cost the rest', () => {
		const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const mapProvider = makeProvider();
		mapProvider.addVehicleMarker.mockImplementationOnce(() => {
			throw new Error('boom');
		});
		renderVehicles(mapProvider, {
			vehicles: [vehicle('v1', 'r_c', ['t_c']), vehicle('v2', 'r_22', ['t_22'])]
		});
		expect(mapProvider.addVehicleMarker).toHaveBeenCalledTimes(2);
		consoleErrorSpy.mockRestore();
	});
});
