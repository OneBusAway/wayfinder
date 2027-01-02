/* eslint-disable no-restricted-syntax */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockRoutesForLocation = vi.fn();
const mockStopsForLocation = vi.fn();
const mockSearchForStop = vi.fn();
const mockGetBoundsCache = vi.fn();

const mockEnv = vi.hoisted(() => ({
	PRIVATE_OBA_AGENCY_FILTER: '',
	PRIVATE_OBA_GEOCODER_API_KEY: 'test-key'
}));

vi.mock('$env/dynamic/private', () => ({
	get env() {
		return mockEnv;
	}
}));

vi.mock('$env/static/public', () => ({
	PUBLIC_OBA_SERVER_URL: 'https://test.example.com/',
	PUBLIC_OBA_REGION_CENTER_LAT: '47.6',
	PUBLIC_OBA_REGION_CENTER_LNG: '-122.3'
}));

vi.mock('$env/static/private', () => ({
	PRIVATE_OBA_API_KEY: 'test-key',
	PRIVATE_OBA_GEOCODER_PROVIDER: 'google'
}));

vi.mock('$lib/obaSdk.js', () => ({
	default: {
		routesForLocation: { list: (...args) => mockRoutesForLocation(...args) },
		stopsForLocation: { list: (...args) => mockStopsForLocation(...args) },
		searchForStop: { list: (...args) => mockSearchForStop(...args) }
	}
}));

vi.mock('$lib/serverCache.js', () => ({
	getBoundsCache: (...args) => mockGetBoundsCache(...args)
}));

vi.mock('$lib/geocoder', () => ({
	googleGeocode: vi.fn().mockResolvedValue(null),
	bingGeocode: vi.fn().mockResolvedValue(null)
}));

const { GET } = await import('../../routes/api/oba/search/+server.js');

describe('search endpoint', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockRoutesForLocation.mockResolvedValue({ data: { list: [] } });
		mockStopsForLocation.mockResolvedValue({ data: { list: [] } });
		mockSearchForStop.mockResolvedValue({ data: { list: [] } });
		mockEnv.PRIVATE_OBA_AGENCY_FILTER = '';
		mockGetBoundsCache.mockReturnValue(null);
	});

	function makeRequest(query) {
		return GET({
			url: new URL(`http://localhost/api/oba/search?query=${encodeURIComponent(query)}`)
		});
	}

	it('returns empty results without querying upstream when query is missing or blank', async () => {
		for (const rawUrl of [
			'http://localhost/api/oba/search',
			'http://localhost/api/oba/search?query=%20%20%20'
		]) {
			const response = await GET({ url: new URL(rawUrl) });
			expect(response.status).toBe(200);
			const json = await response.json();
			expect(json).toEqual({
				routes: [],
				stops: [],
				location: null,
				query: ''
			});
		}

		expect(mockRoutesForLocation).not.toHaveBeenCalled();
		expect(mockStopsForLocation).not.toHaveBeenCalled();
		expect(mockSearchForStop).not.toHaveBeenCalled();
	});

	it('finds stops by name', async () => {
		mockSearchForStop.mockResolvedValue({
			data: { list: [{ id: '1_1', name: 'Westlake Station', routeIds: [] }] }
		});

		const json = await (await makeRequest('Westlake')).json();

		expect(mockSearchForStop).toHaveBeenCalledWith({ input: 'Westlake' });
		expect(json.stops.map((stop) => stop.id)).toEqual(['1_1']);
	});

	it('lists code matches first and a stop that matches both ways once', async () => {
		mockStopsForLocation.mockResolvedValue({
			data: { list: [{ id: 'code', routeIds: [] }] }
		});
		mockSearchForStop.mockResolvedValue({
			data: {
				list: [
					{ id: 'name', routeIds: [] },
					{ id: 'code', routeIds: [] }
				]
			}
		});

		const json = await (await makeRequest('Main')).json();

		expect(json.stops.map((stop) => stop.id)).toEqual(['code', 'name']);
	});

	it('applies the agency filter to stops found by name', async () => {
		mockEnv.PRIVATE_OBA_AGENCY_FILTER = '19';
		mockSearchForStop.mockResolvedValue({
			data: {
				list: [
					{ id: 's1', routeIds: ['19_100'] },
					{ id: 's2', routeIds: ['29_200'] }
				]
			}
		});

		const json = await (await makeRequest('Main')).json();

		expect(json.stops.map((stop) => stop.id)).toEqual(['s1']);
	});

	// The Java server answers 404 when no stop name matches.
	it('keeps the other results when the name search answers 404', async () => {
		mockStopsForLocation.mockResolvedValue({
			data: { list: [{ id: 'code', routeIds: [] }] }
		});
		mockSearchForStop.mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));

		const response = await makeRequest('75403');

		expect(response.status).toBe(200);
		expect((await response.json()).stops.map((stop) => stop.id)).toEqual(['code']);
	});

	it('fails the search when the name search fails for another reason', async () => {
		mockSearchForStop.mockRejectedValue(Object.assign(new Error('bad gateway'), { status: 502 }));

		expect((await makeRequest('Westlake')).status).toBe(500);
	});

	it('returns filtered routes and trims excluded routeIds on shared stops when agency filter is set', async () => {
		mockEnv.PRIVATE_OBA_AGENCY_FILTER = '19';

		mockRoutesForLocation.mockResolvedValue({
			data: {
				list: [
					{ id: 'r1', agencyId: '19', shortName: '1' },
					{ id: 'r2', agencyId: '29', shortName: '2' }
				]
			}
		});
		mockStopsForLocation.mockResolvedValue({
			data: {
				list: [
					{ id: 's1', routeIds: ['19_100', '29_200'] },
					{ id: 's2', routeIds: ['29_200'] }
				]
			}
		});

		const response = await makeRequest('test');
		const json = await response.json();

		expect(json.routes).toHaveLength(1);
		expect(json.routes[0].agencyId).toBe('19');
		expect(json.stops).toHaveLength(1);
		expect(json.stops[0].id).toBe('s1');
		expect(json.stops[0].routeIds).toEqual(['19_100']);
	});

	it('returns all routes when agency filter is not set', async () => {
		mockRoutesForLocation.mockResolvedValue({
			data: {
				list: [
					{ id: 'r1', agencyId: '19', shortName: '1' },
					{ id: 'r2', agencyId: '29', shortName: '2' }
				]
			}
		});
		mockStopsForLocation.mockResolvedValue({
			data: {
				list: [
					{ id: 's1', routeIds: ['19_100'] },
					{ id: 's2', routeIds: ['29_200'] }
				]
			}
		});

		const response = await makeRequest('test');
		const json = await response.json();

		expect(json.routes).toHaveLength(2);
		expect(json.stops).toHaveLength(2);
	});

	it('returns 500 with error message when search fails', async () => {
		mockRoutesForLocation.mockRejectedValue(new Error('Network failure'));

		const response = await makeRequest('test');

		expect(response.status).toBe(500);
		const json = await response.json();
		expect(json.error).toBe('Search failed');
		expect(json.message).toBe('Network failure');
	});
});
