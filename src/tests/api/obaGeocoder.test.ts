import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The routes that look places up, on a deployment that uses OneBusAway's geocoder. */

const { privateEnv, mode } = vi.hoisted(() => ({
	privateEnv: {} as Record<string, string>,
	mode: { isPocket: false }
}));
vi.mock('$env/dynamic/private', () => ({ env: privateEnv }));
vi.mock('$env/static/private', () => ({ PRIVATE_OBA_GEOCODER_PROVIDER: 'onebusaway' }));
vi.mock('$lib/pocket/mode', () => ({
	serverSetting: (name: string) => (name.endsWith('LAT') ? '47.6' : '-122.3')
}));
vi.mock('$lib/server/pocket/config', () => ({ isPocketMode: () => mode.isPocket }));
vi.mock('$lib/server/pocket/places', () => {
	const bounds = { north: 28, south: 27, east: -82, west: -83 };
	const contextRegion = async () => ({ bounds, center: { lat: 27.9, lng: -82.4 } });
	const stop = { name: 'Pike St (#431)', displayText: 'Pike St (#431)' };
	return {
		contextRegion,
		contextBounds: async () => bounds,
		suggestStops: async () => [stop],
		geocodeStop: async () => ({ name: stop.name })
	};
});
vi.mock('$lib/serverCache.js', () => ({
	getBoundsCache: () => ({ north: 48, south: 47, east: -121, west: -123 })
}));
vi.mock('$lib/obaSdk.js', () => {
	const none = { list: async () => ({ data: { list: [] } }) };
	const stops = { list: async () => ({ data: { list: [{ id: '1_431' }] } }) };
	return { default: { routesForLocation: none, stopsForLocation: stops, searchForStop: none } };
});

import { GET as geocodeLocation } from '../../routes/api/oba/geocode-location/+server';
import { GET as placeSuggestions } from '../../routes/api/oba/place-suggestions/+server';
import { GET as search } from '../../routes/api/oba/search/+server';

const ask = async (handler: unknown) => {
	const url = new URL('http://localhost/?query=needle');
	const response = await (handler as (event: unknown) => Promise<Response>)({ url });
	expect(response.status).toBe(200);
	return response.json();
};
const name = 'Space Needle, Seattle';
const location = { lat: 47.62, lng: -122.35 };
const found = { name, formatted_address: name, geometry: { location } };
const fetchSpy = vi.fn<typeof fetch>();
const asked = () => Object.fromEntries(new URL(String(fetchSpy.mock.calls[0][0])).searchParams);

beforeEach(() => {
	mode.isPocket = false;
	privateEnv.PRIVATE_OBA_GEOCODER_URL = 'http://geocoder.example/';
	delete privateEnv.PRIVATE_OBA_GEOCODER_API_KEY;
	vi.stubGlobal('fetch', fetchSpy);
	fetchSpy.mockReset().mockImplementation(async (url) => {
		const place = { name, location };
		const { pathname } = new URL(String(url));
		return Response.json(pathname === '/suggest' ? { places: [place] } : { place });
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("with OneBusAway's geocoder", () => {
	it('finds places without a key', async () => {
		expect(await ask(placeSuggestions)).toEqual({
			suggestions: [{ name, displayText: name, location }]
		});
		expect(await ask(geocodeLocation)).toEqual({ location: found });
		expect(await ask(search)).toMatchObject({ location: found, stops: [{ id: '1_431' }] });
		expect(fetchSpy.mock.calls.map(([, init]) => init?.headers)).toEqual([{}, {}, {}]);
	});

	it('sends its key when it has one', async () => {
		privateEnv.PRIVATE_OBA_GEOCODER_API_KEY = ' secret-key\n';
		for (const route of [placeSuggestions, geocodeLocation, search]) await ask(route);
		const headers = { Authorization: 'Bearer secret-key' };
		expect(fetchSpy.mock.calls.map(([, init]) => init?.headers)).toEqual([
			headers,
			headers,
			headers
		]);
	});

	it('keeps a key that is not valid out of the log', async () => {
		privateEnv.PRIVATE_OBA_GEOCODER_API_KEY = 'secret\nkey';
		const logged = vi.spyOn(console, 'error').mockReturnValue(undefined);
		expect(await ask(search)).toMatchObject({ location: null, stops: [{ id: '1_431' }] });
		const message = String(logged.mock.calls[0][1]);
		expect(message).toContain('PRIVATE_OBA_GEOCODER_API_KEY has');
		expect(message).not.toContain('secret');
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('looks in the area that the OneBusAway server covers', async () => {
		await ask(placeSuggestions);
		expect(asked()).toEqual({ q: 'needle', bbox: '-123,47,-121,48', lat: '47.6', lng: '-122.3' });
	});

	it('looks in the region the rider is looking at in Pocket mode', async () => {
		mode.isPocket = true;
		await ask(geocodeLocation);
		expect(asked()).toEqual({ q: 'needle', bbox: '-83,27,-82,28', lat: '27.9', lng: '-82.4' });
	});

	it('finds stops in Pocket mode when the geocoder has no address', async () => {
		mode.isPocket = true;
		privateEnv.PRIVATE_OBA_GEOCODER_URL = '';
		const logged = vi.spyOn(console, 'error');
		expect(await ask(placeSuggestions)).toMatchObject({
			suggestions: [{ name: 'Pike St (#431)' }]
		});
		expect(await ask(geocodeLocation)).toEqual({ location: { name: 'Pike St (#431)' } });
		expect(await ask(search)).toMatchObject({ location: null, stops: [{ id: '1_431' }] });
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(logged).not.toHaveBeenCalled();
	});

	it('finds no place when the geocoder has none', async () => {
		fetchSpy.mockImplementation(async () => Response.json({ place: null }));
		expect(await ask(geocodeLocation)).toEqual({ location: null });
	});

	it('finds stops in Pocket mode where the geocoder has nothing', async () => {
		mode.isPocket = true;
		fetchSpy.mockImplementation(async () => Response.json({ places: [], place: null }));
		expect(await ask(placeSuggestions)).toMatchObject({
			suggestions: [{ name: 'Pike St (#431)' }]
		});
		expect(await ask(geocodeLocation)).toEqual({ location: { name: 'Pike St (#431)' } });

		mode.isPocket = false;
		expect(await ask(placeSuggestions)).toEqual({ suggestions: [] });
	});

	it('still finds stops when the geocoder is down', async () => {
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		fetchSpy.mockResolvedValue(new Response('', { status: 502 }));
		expect(await ask(search)).toMatchObject({ location: null, stops: [{ id: '1_431' }] });
		const response = await placeSuggestions({
			url: new URL('http://localhost/?query=needle')
		} as Parameters<typeof placeSuggestions>[0]);
		expect(response.status).toBe(500);
		expect(await response.json()).toMatchObject({ message: 'The geocoder answered 502' });
	});

	it('does not follow redirects, whose errors can have the search in them', async () => {
		vi.spyOn(console, 'error').mockReturnValue(undefined);
		fetchSpy.mockResolvedValue(new Response(null, { status: 302 }));
		expect(await ask(search)).toMatchObject({ location: null, stops: [{ id: '1_431' }] });
		expect(fetchSpy.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
	});

	it.each(['geocoder.example', 'geocoder.example:8080', 'http://me:hunter2@geocoder.example'])(
		'keeps the search and any password out of the log when the address is %s',
		async (address) => {
			privateEnv.PRIVATE_OBA_GEOCODER_URL = address;
			const logged = vi.spyOn(console, 'error').mockReturnValue(undefined);
			expect(await ask(search)).toMatchObject({ location: null, stops: [{ id: '1_431' }] });
			const message = String(logged.mock.calls[0][1]);
			expect(message).toContain('PRIVATE_OBA_GEOCODER_URL must be');
			expect(message).not.toMatch(/needle|hunter2/);
			expect(fetchSpy).not.toHaveBeenCalled();
		}
	);
});
