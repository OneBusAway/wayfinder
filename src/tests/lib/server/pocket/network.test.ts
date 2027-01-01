import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pocket } from '$lib/server/pocket/service';
import { NOW, lateBus, publishedRegion, testBucket, testPocket } from '../../../helpers/testPocket';

const holder = vi.hoisted(() => ({ pocket: null as unknown }));
vi.mock('$lib/server/pocket', () => ({
	getPocket: () => Promise.resolve(holder.pocket as Pocket),
	requirePocket: async () => holder.pocket as Pocket
}));

import { runWithRegion } from '$lib/server/pocket/context';
import { contextRoutes } from '$lib/server/pocket/oba';
import { regionNetwork, regionVehicles } from '$lib/server/pocket/network';
import { encodePolyline } from '$lib/server/pocket/polyline';
import { GET as getNetwork } from '../../../../routes/api/pocket/network/+server';
import { GET as getVehicles } from '../../../../routes/api/pocket/vehicles/+server';

type Handler = (event: { url: URL; request: Request }) => Promise<Response>;
const ask = (handler: unknown, query: string, headers: Record<string, string> = {}) => {
	const url = new URL(`https://wayfinder.example/api${query}`);
	return (handler as Handler)({ url, request: new Request(url, { headers }) });
};

/** The test bundle has no shapes: gives every route but `kcm_400` one line. */
function use(pocket: Pocket) {
	const call = pocket.call.bind(pocket);
	vi.spyOn(pocket, 'call').mockImplementation(async (regionId, method, args) => {
		if (method !== 'route_shapes') return call(regionId, method, args);
		if (args?.route_id === 'kcm_400') return [];
		return [
			[
				{ lat: 47.7245, lon: -122.3448 },
				{ lat: 47.662, lon: -122.3497 }
			],
			[{ lat: 47.6, lon: -122.3 }]
		];
	});
	holder.pocket = pocket;
	return pocket;
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'], now: NOW * 1000 });
	use(testPocket(testBucket()));
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('regionNetwork', () => {
	it('gives each route its lines, under the IDs the list of routes uses', async () => {
		const network = await regionNetwork('test-region');
		const listed = await runWithRegion('test-region', () => contextRoutes());
		const listedIds = (listed ?? []).map((route: { id: string }) => route.id);

		const ids = network?.routes.map((route) => route.id) ?? [];
		expect(ids.length).toBeGreaterThan(0);
		expect(listedIds).toEqual(expect.arrayContaining(ids));
		for (const route of network?.routes ?? []) {
			// A line of one point is no line.
			expect(route.lines).toHaveLength(1);
			expect(route.lines[0]).toBe(
				encodePolyline([
					{ lat: 47.7245, lon: -122.3448 },
					{ lat: 47.662, lon: -122.3497 }
				])
			);
			expect(route).toMatchObject({ isBus: true });
		}
	});

	it('leaves out a route with no line to draw', async () => {
		const network = await regionNetwork('test-region');
		expect(network?.routes.map((route) => route.id)).not.toContain('test-region_kcm_400');
	});

	it('has nothing for a region whose routes have no lines', async () => {
		vi.mocked((holder.pocket as Pocket).call).mockRestore();
		expect(await regionNetwork('test-region')).toBeNull();
	});

	it('reads a bundle once', async () => {
		const pocket = holder.pocket as Pocket;
		const call = vi.mocked(pocket.call);
		const first = await regionNetwork('test-region');
		const calls = call.mock.calls.length;
		expect(await regionNetwork('test-region')).toBe(first);
		expect(call.mock.calls.length).toBe(calls);
	});

	it('starts over when a new bundle is opened while it reads', async () => {
		const pocket = holder.pocket as Pocket;
		const old = await pocket.region('test-region');
		const renewed = { ...old, sha256: 'renewed' } as typeof old;
		let reads = 0;
		const region = vi.spyOn(pocket, 'region').mockImplementation(async () => {
			return reads > 1 ? renewed : old;
		});
		const line = (lat: number) => [
			{ lat, lon: -122.3 },
			{ lat, lon: -122.4 }
		];
		const call = vi.mocked(pocket.call).getMockImplementation()!;
		vi.mocked(pocket.call).mockImplementation(async (id, method, args) => {
			if (method !== 'route_shapes') return call(id, method, args);
			return [line(++reads > 1 ? 48 : 47)];
		});

		const network = await regionNetwork('test-region');
		expect(network?.routes.length).toBeGreaterThan(1);
		// Not the line read from the old one.
		for (const { lines } of network?.routes ?? [])
			expect(lines).toEqual([encodePolyline(line(48))]);
		expect(await regionNetwork('test-region')).toBe(network);
		region.mockRestore();
	});

	it('has nothing for a region that is not published', async () => {
		expect(await regionNetwork('nowhere')).toBeNull();
		expect(await regionVehicles('nowhere')).toBeNull();
	});
});

describe('regionVehicles', () => {
	it('places each vehicle on its route', async () => {
		use(testPocket(testBucket([publishedRegion('busy')], lateBus())));
		const vehicles = await regionVehicles('busy');
		const network = await regionNetwork('busy');

		expect(vehicles).toHaveLength(1);
		expect(vehicles?.[0].lat).toBeCloseTo(47.67, 4);
		expect(vehicles?.[0].lon).toBeCloseTo(-122.349, 4);
		expect(network?.routes.map((route) => route.id)).toContain(vehicles?.[0].routeId);
	});

	it('has none where no feed places any', async () => {
		use(testPocket(testBucket([publishedRegion('quiet')])));
		expect(await regionVehicles('quiet')).toEqual([]);
	});
});

describe('/api/pocket/network', () => {
	it('answers with the routes, and with nothing new to one who has them', async () => {
		const response = await ask(getNetwork, '?region=test-region');
		const { network } = await response.json();
		expect(network.routes.length).toBeGreaterThan(0);

		const etag = response.headers.get('ETag') as string;
		const region = await (holder.pocket as Pocket).region('test-region');
		expect(etag).toContain(region?.sha256);
		const again = await ask(getNetwork, '?region=test-region', { 'If-None-Match': etag });
		expect(again.status).toBe(304);
		const any = await ask(getNetwork, '?region=test-region', { 'If-None-Match': '*' });
		expect(any.status).toBe(304);
		const weak = await ask(getNetwork, '?region=test-region', { 'If-None-Match': `W/${etag}` });
		expect(weak.status).toBe(304);
	});

	it('says so when a region has no routes to draw', async () => {
		const response = await ask(getNetwork, '?region=nowhere');
		expect(await response.json()).toEqual({ network: null });
		expect(response.headers.get('Cache-Control')).toBe('no-store');
	});

	it('refuses a region that could not be one', async () => {
		await expect(ask(getNetwork, '?region=../x')).rejects.toMatchObject({ status: 400 });
		await expect(ask(getVehicles, '')).rejects.toMatchObject({ status: 400 });
	});
});

describe('/api/pocket/vehicles', () => {
	it('answers with the vehicles', async () => {
		use(testPocket(testBucket([publishedRegion('rush')], lateBus())));
		const { vehicles } = await (await ask(getVehicles, '?region=rush')).json();
		expect(vehicles).toHaveLength(1);
	});
});
