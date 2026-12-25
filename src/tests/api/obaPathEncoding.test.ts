import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/static/public', () => ({
	PUBLIC_OBA_SERVER_URL: 'https://test-api.example.com'
}));

vi.mock('$env/static/private', () => ({
	PRIVATE_OBA_API_KEY: 'test-api-key'
}));

vi.mock('$env/dynamic/private', () => ({
	env: {
		PRIVATE_OBA_AGENCY_FILTER: ''
	}
}));

vi.mock('$env/dynamic/public', () => ({
	env: {
		PUBLIC_OBA_TIMEZONE: 'America/Los_Angeles'
	}
}));

import oba from '$lib/obaSdk.js';
import { clearCache, preloadRoutesData } from '$lib/serverCache.js';
import { GET as getArrivals } from '$src/routes/api/oba/arrivals-and-departures-for-stop/[id]/+server.js';
import { GET as getScheduleForStop } from '$src/routes/api/oba/schedule-for-stop/[stopId]/+server.js';
import { GET as getShape } from '$src/routes/api/oba/shape/[shapeId]/+server.js';
import { GET as getStop } from '$src/routes/api/oba/stop/[stopID]/+server.js';
import { GET as getStopsForRoute } from '$src/routes/api/oba/stops-for-route/[routeId]/+server.js';
import { GET as getTrip } from '$src/routes/api/oba/trip/[tripId]/+server.js';
import { GET as getTripDetails } from '$src/routes/api/oba/trip-details/[tripId]/+server.js';
import { GET as getTripsForRoute } from '$src/routes/api/oba/trips-for-route/[routeId]/+server.js';
import { load as loadMapStop } from '$src/routes/(map)/map/stops/[stopID]/+page.server.js';
import { load as loadStop } from '$src/routes/stops/[stopID]/+page.server.js';

function jsonResponse(body: unknown) {
	return new Response(JSON.stringify(body), {
		status: 200,
		headers: { 'Content-Type': 'application/json' }
	});
}

describe('Upstream OBA SDK path ID encoding', () => {
	const fetchSpy = vi.fn();
	const obaWithFetch = oba as unknown as { fetch: typeof fetch };

	beforeEach(() => {
		clearCache();
		fetchSpy.mockReset();
		obaWithFetch.fetch = fetchSpy as unknown as typeof fetch;
	});

	function capturedUrls(): URL[] {
		return fetchSpy.mock.calls.map(([input]) => new URL(String(input)));
	}

	it('encodes tripId in trip-details upstream SDK URL', async () => {
		fetchSpy.mockResolvedValue(jsonResponse({ code: 200, data: { entry: {} } }));

		await getTripDetails({
			params: { tripId: '1_trip#A/B' },
			url: new URL('http://localhost/api/oba/trip-details/1_trip%23A%2FB')
		} as unknown as Parameters<typeof getTripDetails>[0]);

		const [upstreamUrl] = capturedUrls();
		expect(upstreamUrl.pathname).toBe('/api/where/trip-details/1_trip%23A%2FB.json');
		expect(upstreamUrl.hash).toBe('');
		expect(upstreamUrl.searchParams.get('key')).toBe('test-api-key');
	});

	it('encodes shapeId in shape upstream SDK URL', async () => {
		fetchSpy.mockResolvedValue(jsonResponse({ code: 200, data: { entry: {} } }));

		await getShape({
			params: { shapeId: '1_shape#A/B' }
		} as unknown as Parameters<typeof getShape>[0]);

		const [upstreamUrl] = capturedUrls();
		expect(upstreamUrl.pathname).toBe('/api/where/shape/1_shape%23A%2FB.json');
		expect(upstreamUrl.hash).toBe('');
	});

	it('encodes routeId in stops-for-route upstream SDK URL', async () => {
		fetchSpy.mockResolvedValue(jsonResponse({ code: 200, data: { entry: {} } }));

		await getStopsForRoute({
			params: { routeId: '1_route#A/B' }
		} as unknown as Parameters<typeof getStopsForRoute>[0]);

		const [upstreamUrl] = capturedUrls();
		expect(upstreamUrl.pathname).toBe('/api/where/stops-for-route/1_route%23A%2FB.json');
		expect(upstreamUrl.hash).toBe('');
	});

	it('encodes routeId in trips-for-route upstream SDK URL', async () => {
		fetchSpy.mockResolvedValue(jsonResponse({ code: 200, data: { list: [] } }));

		await getTripsForRoute({
			params: { routeId: '1_route#A/B' },
			url: new URL('http://localhost/api/oba/trips-for-route/1_route%23A%2FB')
		} as unknown as Parameters<typeof getTripsForRoute>[0]);

		const [upstreamUrl] = capturedUrls();
		expect(upstreamUrl.pathname).toBe('/api/where/trips-for-route/1_route%23A%2FB.json');
		expect(upstreamUrl.hash).toBe('');
	});

	it('encodes stopID in arrivals-and-departures-for-stop upstream SDK URL', async () => {
		fetchSpy.mockResolvedValue(
			jsonResponse({ code: 200, data: { entry: { arrivalsAndDepartures: [] } } })
		);

		await getArrivals({
			params: { id: '1_stop#A/B' },
			url: new URL('http://localhost/api/oba/arrivals-and-departures-for-stop/1_stop%23A%2FB')
		} as unknown as Parameters<typeof getArrivals>[0]);

		const [upstreamUrl] = capturedUrls();
		expect(upstreamUrl.pathname).toBe(
			'/api/where/arrivals-and-departures-for-stop/1_stop%23A%2FB.json'
		);
		expect(upstreamUrl.hash).toBe('');
	});

	it('encodes stopID in stop upstream SDK URL', async () => {
		fetchSpy.mockResolvedValue(jsonResponse({ code: 200, data: { entry: {} } }));

		await getStop({
			params: { stopID: '1_stop#A/B' }
		} as unknown as Parameters<typeof getStop>[0]);

		const [upstreamUrl] = capturedUrls();
		expect(upstreamUrl.pathname).toBe('/api/where/stop/1_stop%23A%2FB.json');
		expect(upstreamUrl.hash).toBe('');
	});

	it('encodes tripId in trip upstream SDK URL', async () => {
		fetchSpy.mockResolvedValue(jsonResponse({ code: 200, data: { entry: {} } }));

		await getTrip({
			params: { tripId: '1_trip#A/B' }
		} as unknown as Parameters<typeof getTrip>[0]);

		const [upstreamUrl] = capturedUrls();
		expect(upstreamUrl.pathname).toBe('/api/where/trip/1_trip%23A%2FB.json');
		expect(upstreamUrl.hash).toBe('');
	});

	it('encodes stopId and routeId in schedule-for-stop and schedule-for-route SDK URLs', async () => {
		fetchSpy
			.mockResolvedValueOnce(
				jsonResponse({
					code: 200,
					data: {
						entry: {
							stopRouteSchedules: [
								{
									routeId: '1_route#A/B',
									stopRouteDirectionSchedules: [
										{
											scheduleStopTimes: [{ tripId: 't1' }, { tripId: 't2' }]
										}
									]
								}
							]
						}
					}
				})
			)
			.mockResolvedValueOnce(
				jsonResponse({
					code: 200,
					data: { references: { trips: [] } }
				})
			);

		await getScheduleForStop({
			params: { stopId: '1_stop#A/B' },
			url: new URL('http://localhost/api/oba/schedule-for-stop/1_stop%23A%2FB?date=2026-12-25')
		} as unknown as Parameters<typeof getScheduleForStop>[0]);

		const [stopScheduleUrl, routeScheduleUrl] = capturedUrls();
		expect(stopScheduleUrl.pathname).toBe('/api/where/schedule-for-stop/1_stop%23A%2FB.json');
		expect(stopScheduleUrl.hash).toBe('');
		expect(routeScheduleUrl.pathname).toBe('/api/where/schedule-for-route/1_route%23A%2FB.json');
		expect(routeScheduleUrl.hash).toBe('');
	});

	it('encodes stopID in stop and map-stop page server loaders', async () => {
		fetchSpy
			.mockResolvedValueOnce(jsonResponse({ code: 200, data: { entry: { id: '1_stop#A/B' } } }))
			.mockResolvedValueOnce(
				jsonResponse({ code: 200, data: { entry: { arrivalsAndDepartures: [] } } })
			)
			.mockResolvedValueOnce(jsonResponse({ code: 200, data: { entry: { id: '1_stop#A/B' } } }));

		await loadStop({ params: { stopID: '1_stop#A/B' } } as unknown as Parameters<
			typeof loadStop
		>[0]);
		await loadMapStop({ params: { stopID: '1_stop#A/B' } } as unknown as Parameters<
			typeof loadMapStop
		>[0]);

		const [stopUrl, arrivalsUrl, mapStopUrl] = capturedUrls();
		expect(stopUrl.pathname).toBe('/api/where/stop/1_stop%23A%2FB.json');
		expect(arrivalsUrl.pathname).toBe(
			'/api/where/arrivals-and-departures-for-stop/1_stop%23A%2FB.json'
		);
		expect(mapStopUrl.pathname).toBe('/api/where/stop/1_stop%23A%2FB.json');
	});

	it('encodes agencyId in serverCache preloadRoutesData', async () => {
		fetchSpy
			.mockResolvedValueOnce(
				jsonResponse({
					code: 200,
					data: {
						list: [
							{
								agencyId: 'agency#A/B',
								lat: 47.6,
								lon: -122.3,
								latSpan: 0.1,
								lonSpan: 0.1
							}
						]
					}
				})
			)
			.mockResolvedValueOnce(
				jsonResponse({
					code: 200,
					data: {
						list: [],
						references: { agencies: [{ id: 'agency#A/B', name: 'Agency' }] }
					}
				})
			);

		await preloadRoutesData(true);

		const [, routesUrl] = capturedUrls();
		expect(routesUrl.pathname).toBe('/api/where/routes-for-agency/agency%23A%2FB.json');
		expect(routesUrl.hash).toBe('');
	});
});
