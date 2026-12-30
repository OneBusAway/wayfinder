import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PocketConfig } from '$lib/server/pocket/config';
import { contextRegionId, requestedRegionId, runWithRegion } from '$lib/server/pocket/context';
import {
	isPrivateAddress,
	locateVisitor,
	pointFromHeaders,
	pointFromLookup
} from '$lib/server/pocket/geo';
import { startRegion } from '$lib/server/pocket/start';
import { publishedRegion, testBucket, testPocket } from '../../../helpers/testPocket';

interface Visit {
	url?: string;
	cookie?: string;
	headers?: Record<string, string>;
	params?: Record<string, string>;
	ip?: string;
}

function visit({ url = '/', cookie, headers, params = {}, ip = '203.0.113.9' }: Visit) {
	return {
		url: new URL(url, 'https://wayfinder.example'),
		cookies: { get: () => cookie },
		request: new Request('https://wayfinder.example', { headers }),
		params,
		getClientAddress: () => ip
	} as unknown as Parameters<typeof startRegion>[0];
}

const EAST = { lat: 40.7, lng: -74 };
const IN_EAST = { 'cf-iplatitude': '40.7', 'cf-iplongitude': '-74' };

describe('where a visitor is', () => {
	it("comes from a CDN's headers", () => {
		expect(pointFromHeaders(new Headers(IN_EAST))).toEqual(EAST);
		expect(
			pointFromHeaders(new Headers({ 'x-vercel-ip-latitude': '1', 'x-vercel-ip-longitude': '2' }))
		).toEqual({ lat: 1, lng: 2 });
		for (const [lat, lng] of [
			['', ''],
			['0', '0'],
			['91', '0'],
			['x', '1']
		]) {
			const headers = new Headers({ 'cf-iplatitude': lat, 'cf-iplongitude': lng });
			expect(pointFromHeaders(headers)).toBeNull();
		}
	});

	it("comes from a lookup service's answer, under its usual names", () => {
		for (const answer of [
			{ latitude: 40.7, longitude: -74 },
			{ lat: '40.7', lon: '-74' },
			{ lat: 40.7, lng: -74 },
			{ loc: '40.7,-74' },
			{ location: { latitude: 40.7, longitude: -74 } }
		]) {
			expect(pointFromLookup(answer)).toEqual(EAST);
		}
		for (const answer of [null, 'x', {}, { success: false }]) {
			expect(pointFromLookup(answer)).toBeNull();
		}
	});

	it('is looked up only when a service is configured, once a visitor', async () => {
		const fetchFn = vi.fn<typeof fetch>(async () => Response.json({ lat: 40.7, lon: -74 }));
		const service = 'https://geo.example/{ip}';
		expect(await locateVisitor(visit({}), null, fetchFn)).toBeNull();
		expect(await locateVisitor(visit({ headers: IN_EAST }), service, fetchFn)).toEqual(EAST);
		expect(fetchFn).not.toHaveBeenCalled();

		expect(await locateVisitor(visit({}), service, fetchFn)).toEqual(EAST);
		expect(await locateVisitor(visit({}), service, fetchFn)).toEqual(EAST);
		expect(fetchFn).toHaveBeenCalledTimes(1);
		expect(fetchFn.mock.calls[0][0]).toBe('https://geo.example/203.0.113.9');

		// A developer's own machine asks about the server's address.
		await locateVisitor(visit({ ip: '127.0.0.1' }), service, fetchFn);
		expect(fetchFn.mock.calls[1][0]).toBe('https://geo.example/');

		fetchFn.mockRejectedValueOnce(new Error('timeout'));
		expect(await locateVisitor(visit({ ip: '203.0.113.10' }), service, fetchFn)).toBeNull();
	});

	it('gives a service that failed a minute before asking about that visitor again', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			const fetchFn = vi.fn<typeof fetch>(async () => Response.json({ lat: 40.7, lon: -74 }));
			const service = 'https://geo.example/{ip}';
			for (const [i, failure] of [
				() => Promise.reject(new Error('timeout')),
				async () => new Response('busy', { status: 429 })
			].entries()) {
				const visitor = visit({ ip: `203.0.113.${20 + i}` });
				fetchFn.mockClear();
				fetchFn.mockImplementationOnce(failure);
				// Each page a visitor without a region of their own loads asks.
				expect(await locateVisitor(visitor, service, fetchFn)).toBeNull();
				expect(await locateVisitor(visitor, service, fetchFn)).toBeNull();
				expect(fetchFn).toHaveBeenCalledTimes(1);
				vi.advanceTimersByTime(61_000);
				expect(await locateVisitor(visitor, service, fetchFn)).toEqual(EAST);
			}
		} finally {
			vi.useRealTimers();
		}
	});

	it('knows private addresses', () => {
		const own = ['127.0.0.1', '10.1.2.3', '192.168.0.2', '172.20.0.1', '::1', 'fd00::1', ''];
		expect(own.every(isPrivateAddress)).toBe(true);
		expect(isPrivateAddress('::ffff:10.0.0.1')).toBe(true);
		const others = ['8.8.8.8', '172.32.0.1', '2606:4700::1111'];
		expect(others.some(isPrivateAddress)).toBe(false);
	});
});

describe('the region a request is about', () => {
	it('is named by the address, else by the cookie', () => {
		expect(requestedRegionId(visit({ url: '/?region=a', cookie: 'b' }))).toBe('a');
		expect(requestedRegionId(visit({ url: '/?region=../x', cookie: 'b' }))).toBe('b');
		expect(requestedRegionId(visit({}))).toBeNull();
	});

	it('is known while the request is handled', async () => {
		expect(contextRegionId()).toBeNull();
		await runWithRegion('a', async () => {
			await Promise.resolve();
			expect(contextRegionId()).toBe('a');
		});
	});
});

describe('the region a page opens in', () => {
	const config: PocketConfig = {
		bucketUrl: '',
		relayUrl: '',
		defaultCenter: null,
		defaultRegionId: null,
		geoIpUrl: null
	};
	let pocket: ReturnType<typeof testPocket>;

	beforeEach(() => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		pocket = testPocket(
			testBucket([
				publishedRegion('west'),
				publishedRegion('east', {
					bounds: { min_lat: 40, min_lon: -75, max_lat: 41, max_lon: -73 },
					center: { lat: 40.7, lon: -74 },
					feeds: ['a', 'b'].map((key) => ({ key, name: key, static_urls: [] }))
				}),
				publishedRegion('broken', {
					sha256: 'f'.repeat(64),
					bounds: { min_lat: 30, min_lon: -100, max_lat: 31, max_lon: -99 }
				})
			])
		);
	});

	const start = async (event: Visit, overrides: Partial<PocketConfig> = {}) => {
		const page = await startRegion(visit(event), pocket, { ...config, ...overrides });
		return page && [page.region.id, page.source, page.start];
	};

	it('is the first of the address, the last visit, where they are, and the default', async () => {
		const everything = { url: '/?region=west', cookie: 'east', headers: IN_EAST };
		expect(await start(everything)).toEqual(['west', 'url', null]);
		expect(await start({ params: { stopID: 'west_p1' }, cookie: 'east' })).toEqual([
			'west',
			'url',
			null
		]);
		const linked = { url: '/?lat=40.7&lng=-74', cookie: 'west' };
		expect(await start(linked)).toEqual(['east', 'url', EAST]);
		expect(await start({ url: '/?lat=95&lng=-74', cookie: 'west' })).toEqual([
			'west',
			'cookie',
			null
		]);
		expect(await start({ cookie: 'west', headers: IN_EAST })).toEqual(['west', 'cookie', null]);
		expect(await start({ headers: IN_EAST })).toEqual(['east', 'ip', EAST]);
		const defaultCenter = { lat: 47.6, lng: -122.3 };
		expect(await start({}, { defaultCenter, defaultRegionId: 'east' })).toEqual([
			'west',
			'default',
			defaultCenter
		]);
		expect(await start({}, { defaultRegionId: 'west' })).toEqual(['west', 'default', null]);
		expect(await start({})).toEqual(['east', 'default', null]);
	});

	it('passes over one that is unknown or will not load', async () => {
		expect(await start({ url: '/?region=broken', cookie: 'gone' })).toEqual([
			'east',
			'default',
			null
		]);
	});

	it("sends the browser nothing of the server's", async () => {
		const page = await startRegion(visit({ cookie: 'west' }), pocket, config);
		expect(Object.keys(page!.region).sort()).toEqual([
			'agencies',
			'bounds',
			'center',
			'credits',
			'id',
			'name',
			'timezone'
		]);
	});
});
