import { beforeEach, describe, expect, it, vi } from 'vitest';
import { publishedRegion, testBucket, testPocket } from '../helpers/testPocket';

const holder = vi.hoisted(() => ({ pocket: null as unknown }));
vi.mock('$lib/server/pocket', () => ({ getPocket: () => holder.pocket }));

import { GET as getProblems } from '../../routes/api/pocket/problems/+server';
import { GET as getRegion } from '../../routes/api/pocket/region/+server';
import { GET as getRegions } from '../../routes/api/pocket/regions/+server';

const ask = async (handler: unknown, query: string) => {
	const url = new URL(`https://wayfinder.example/api${query}`);
	const response = await (handler as (event: { url: URL }) => Promise<Response>)({ url });
	return response.json();
};

beforeEach(() => {
	holder.pocket = Promise.resolve(
		testPocket(
			testBucket([
				publishedRegion('zeta', { name: 'Zeta' }),
				publishedRegion('alpha', {
					name: 'Alpha',
					bounds: { min_lat: 40, min_lon: -75, max_lat: 41, max_lon: -73 },
					feeds: [{ key: 'sub', name: 'Subway', static_urls: [] }]
				})
			])
		)
	);
});

describe('/api/pocket/regions', () => {
	it('lists every region by name', async () => {
		const { regions } = await ask(getRegions, '');
		expect(regions.map((region: { name: string }) => region.name)).toEqual(['Alpha', 'Zeta']);
	});
});

describe('/api/pocket/region', () => {
	it('gives the region around a point or by ID, with its timezone', async () => {
		const here = await ask(getRegion, '?lat=47.6&lng=-122.3');
		expect(here.region).toMatchObject({ id: 'zeta', timezone: 'America/Los_Angeles' });
		expect((await ask(getRegion, '?id=alpha')).region.id).toBe('alpha');
		expect(await ask(getRegion, '?lat=0&lng=0')).toEqual({ region: null });
		expect(await ask(getRegion, '?id=gone')).toEqual({ region: null });
	});

	it('refuses a request without a place', async () => {
		for (const query of ['', '?lat=1', '?lat=x&lng=1', '?lat=95&lng=1', '?id=../x']) {
			await expect(ask(getRegion, query)).rejects.toMatchObject({ status: 400 });
		}
	});
});

describe('/api/pocket/problems', () => {
	it("gives what is wrong with a region's feeds", async () => {
		const problems = [{ feed: 'kcm', code: 'live_empty' }];
		const relayed = vi.fn(async () => problems);
		holder.pocket = Promise.resolve({ problems: relayed });
		expect(await ask(getProblems, '?region=zeta')).toEqual({ problems });
		expect(relayed).toHaveBeenCalledWith('zeta');
	});

	it('refuses a request without a region', async () => {
		for (const query of ['', '?region=', '?region=../x']) {
			await expect(ask(getProblems, query)).rejects.toMatchObject({ status: 400 });
		}
	});
});

it('is not there outside Pocket mode', async () => {
	holder.pocket = null;
	await expect(ask(getRegions, '')).rejects.toMatchObject({ status: 404 });
	await expect(ask(getRegion, '?id=zeta')).rejects.toMatchObject({ status: 404 });
	await expect(ask(getProblems, '?region=zeta')).rejects.toMatchObject({ status: 404 });
});
