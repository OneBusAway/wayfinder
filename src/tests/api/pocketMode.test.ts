import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pocket } from '$lib/server/pocket/service';
import { NOW, feed, testBucket, testPocket } from '../helpers/testPocket';

/** The API routes and page loads as a Pocket mode deployment runs them. */

const { holder, publicEnv, privateEnv } = vi.hoisted(() => ({
	holder: { pocket: null as unknown },
	publicEnv: {
		PUBLIC_OBA_SERVER_URL: '',
		PUBLIC_POCKET_BUCKET_URL: 'https://bucket.example/prod/',
		PUBLIC_POCKET_RELAY_URL: 'https://relay.example'
	} as Record<string, string>,
	// Not used in Pocket mode, and must not empty its lists.
	privateEnv: { PRIVATE_OBA_AGENCY_FILTER: '19' } as Record<string, string>
}));
vi.mock('$env/dynamic/public', () => ({ env: publicEnv }));
vi.mock('$env/dynamic/private', () => ({ env: privateEnv }));
vi.mock('$env/static/private', () => ({
	PRIVATE_OBA_API_KEY: '',
	PRIVATE_OBA_GEOCODER_PROVIDER: 'google'
}));
vi.mock('$lib/server/pocket', () => ({ requirePocket: async () => holder.pocket as Pocket }));

import { runWithRegion } from '$lib/server/pocket/context';
import { GET as alerts } from '../../routes/api/oba/alerts/+server';
import { GET as arrivals } from '../../routes/api/oba/arrivals-and-departures-for-stop/[id]/+server';
import { GET as geocode } from '../../routes/api/oba/geocode-location/+server';
import { GET as onDemand } from '../../routes/api/oba/ondemand/services-for-location/+server';
import { GET as onDemandService } from '../../routes/api/oba/ondemand/service/[id]/+server';
import { GET as suggestions } from '../../routes/api/oba/place-suggestions/+server';
import { GET as routes } from '../../routes/api/oba/routes/+server';
import { GET as schedule } from '../../routes/api/oba/schedule-for-stop/[stopId]/+server';
import { GET as search } from '../../routes/api/oba/search/+server';
import { GET as surveys } from '../../routes/api/oba/surveys/+server';
import { POST as submitSurvey } from '../../routes/api/oba/surveys/submit-survey/+server';
import { POST as updateSurvey } from '../../routes/api/oba/surveys/update-survey/[id]/+server';
import { GET as plan } from '../../routes/api/otp/plan/+server';
import { GET as agencyAlerts } from '../../routes/api/pocket/alerts/+server';
import { load as loadMapStop } from '../../routes/(map)/map/stops/[stopID]/+page.server';
import { load as loadStop } from '../../routes/stops/[stopID]/+page.server';
import { load as loadSchedule } from '../../routes/stops/[stopID]/schedule/+page.server';

type Handler = (event: unknown) => Promise<Response>;

const ask = (
	handler: unknown,
	query: Record<string, string> = {},
	params: Record<string, string> = {},
	region: string | null = 'test-region'
) => {
	const url = new URL(`https://wayfinder.example/?${new URLSearchParams(query)}`);
	const request = new Request(url);
	return runWithRegion(region, () => (handler as Handler)({ url, params, request }));
};
const json = async (...args: Parameters<typeof ask>) => (await ask(...args)).json();

const fetchSpy = vi.fn<typeof fetch>();

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'], now: NOW * 1000 });
	vi.stubGlobal('fetch', fetchSpy);
	fetchSpy.mockReset();
	holder.pocket = testPocket();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('without a geocoder', () => {
	it('searches stops and routes', async () => {
		const found = await json(search, { query: 'pike' });
		expect(found).toMatchObject({ location: null, query: 'pike' });
		expect(found.stops.map((stop: { id: string }) => stop.id)).toEqual(['test-region_p1']);
		expect((await json(search, { query: 'E Line' })).routes).toHaveLength(1);
		expect(await json(search, { query: 'pike' }, {}, null)).toMatchObject({
			stops: [],
			routes: []
		});
	});

	it('suggests stops, and finds the suggested one again by its name', async () => {
		const { suggestions: found } = await json(suggestions, { query: 'pike' });
		expect(found).toEqual([
			{
				name: '3rd Ave & Pike St (#1000)',
				displayText: '3rd Ave & Pike St (#1000)',
				location: { lat: 47.6097, lng: -122.3378 }
			}
		]);
		// Another stop has the code 1000 too.
		expect(await json(geocode, { query: found[0].name })).toEqual({
			location: {
				name: '3rd Ave & Pike St (#1000)',
				formatted_address: '3rd Ave & Pike St (#1000)',
				geometry: { location: { lat: 47.6097, lng: -122.3378 } }
			}
		});
		expect(await json(geocode, { query: 'zzz' })).toEqual({ location: null });
		expect(await json(suggestions, { query: 'pike' }, {}, null)).toEqual({ suggestions: [] });
		expect(await json(suggestions, { query: 'pike' }, {}, 'gone')).toEqual({ suggestions: [] });
	});
});

it("lists the region's routes with their agencies", async () => {
	const { routes: list } = await json(routes);
	expect(list).toHaveLength(4);
	expect(list[0].agencyInfo).toMatchObject({ name: 'Metro Transit' });
});

it("gives a region's alerts about whole agencies, and none to open every page with", async () => {
	expect(await json(agencyAlerts)).toEqual({ alerts: [] });
	const important = {
		informedEntity: [{ agencyId: '1' }],
		severityLevel: 'SEVERE',
		headerText: { translation: [{ text: 'Snow' }] },
		activePeriod: [{ start: NOW - 3600 }]
	};
	holder.pocket = testPocket(testBucket(undefined, { alerts: feed({ alert: important }) }));
	expect(await json(agencyAlerts)).toMatchObject({ alerts: [{ summary: { value: 'Snow' } }] });
	expect((await ask(alerts)).status).toBe(204);
});

it('has no surveys or on-demand services, and asks nobody for them', async () => {
	expect(await json(surveys)).toEqual({ surveys: [] });
	expect((await ask(submitSurvey)).status).toBe(503);
	expect((await ask(updateSurvey, {}, { id: '1' })).status).toBe(503);
	const area = { lat: '47.6', lon: '-122.3', radius: '500' };
	expect((await ask(onDemand, area)).status).toBe(501);
	expect((await ask(onDemandService, {}, { id: 'x_1' })).status).toBe(501);
	expect(fetchSpy).not.toHaveBeenCalled();
});

it('plans trips without an OpenTripPlanner server', async () => {
	const { plan: found } = await json(plan, {
		fromPlace: '47.7245,-122.3448',
		toPlace: '47.6097,-122.3378',
		date: '11-30-2026',
		time: '1:50 PM'
	});
	expect(found.itineraries.length).toBeGreaterThan(0);
});

describe('a stop', () => {
	const stopID = 'test-region_p1';

	it('has arrivals and a schedule, whatever the agency filter', async () => {
		const { data } = await json(arrivals, {}, { id: stopID });
		expect(data.entry.arrivalsAndDepartures.length).toBeGreaterThan(0);

		// 1 AM Tuesday in UTC is still Monday where the stop is.
		vi.setSystemTime(Date.UTC(2026, 11, 1, 1));
		const day = await json(schedule, {}, { stopId: stopID });
		expect(day.data.entry.date).toBe(Date.UTC(2026, 10, 30, 8));
	});

	it('has pages', async () => {
		const page = await loadStop({ params: { stopID } } as never);
		expect(page).toMatchObject({ stopID, stopData: { entry: { id: stopID } } });
		expect(await loadMapStop({ params: { stopID } } as never)).toMatchObject({
			stopData: { id: stopID }
		});
		vi.setSystemTime(Date.UTC(2026, 11, 1, 1));
		const day = await loadSchedule({ params: { stopID } } as never);
		expect(day).toMatchObject({ serviceDay: '2026-11-30', stop: { id: stopID } });
		expect(day!.schedules.length).toBeGreaterThan(0);
	});

	it('that does not exist is not found', async () => {
		for (const id of ['test-region_nope', 'gone_p1', '1_100']) {
			const params = { stopID: id } as never;
			await expect(loadStop({ params } as never)).rejects.toMatchObject({ status: 404 });
			await expect(loadMapStop({ params } as never)).rejects.toMatchObject({ status: 404 });
			await expect(loadSchedule({ params } as never)).rejects.toMatchObject({ status: 404 });
		}
	});
});

// Last: it loads the modules again, as the key is read when they load.
it("looks for addresses in the region's area with a geocoder", async () => {
	vi.resetModules();
	privateEnv.PRIVATE_OBA_GEOCODER_API_KEY = 'key';
	try {
		fetchSpy.mockImplementation(async () => Response.json({ status: 'ZERO_RESULTS', results: [] }));
		const { runWithRegion: run } = await import('$lib/server/pocket/context');
		const { GET } = await import('../../routes/api/oba/geocode-location/+server');
		const url = new URL('https://wayfinder.example/?query=Space+Needle');
		const response = await run('test-region', () => (GET as unknown as Handler)({ url }));
		expect(await response.json()).toEqual({ location: null });
		expect(String(fetchSpy.mock.calls[0][0])).toContain('&bounds=47.4,-122.5|47.9,-122.1');
	} finally {
		delete privateEnv.PRIVATE_OBA_GEOCODER_API_KEY;
	}
});
