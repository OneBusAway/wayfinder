import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PocketModule, PocketTrap } from 'onebusaway-pocket-wasm';
import { PocketUnavailable } from '$lib/server/pocket/service';
import {
	BUCKET,
	FEEDS,
	NOW,
	bundle,
	lateBus,
	publishedRegion,
	testBucket,
	testPocket
} from '../../../helpers/testPocket';

const MANIFEST = `${BUCKET}manifest.json`;
const minutes = (count: number) => vi.setSystemTime(Date.now() + count * 60_000);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'], now: NOW * 1000 });
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('the regions', () => {
	const west = publishedRegion('west');
	const east = publishedRegion('east', {
		name: 'East',
		bounds: { min_lat: 40, min_lon: -75, max_lat: 41, max_lon: -73 },
		center: { lat: 40.7, lon: -74 },
		feeds: [{ key: 'mta', name: 'Subway', static_urls: [] }]
	});

	it('are found by place and area', async () => {
		const pocket = testPocket(testBucket([west, east]));
		const ids = (regions: { id: string }[]) => regions.map(({ id }) => id);

		expect(ids(await pocket.regions()).sort()).toEqual(['east', 'west']);
		expect(await pocket.summary('east')).toMatchObject({
			center: { lat: 40.7, lng: -74 },
			agencies: ['Subway']
		});
		expect(await pocket.summary('north')).toBeNull();
		expect(ids(await pocket.regionsAt(47.6, -122.3))).toEqual(['west']);
		expect(ids(await pocket.regionsAt(0, 0))).toEqual([]);
		const country = { north: 49, south: 39, west: -125, east: -70 };
		expect(ids(await pocket.regionsIn(country)).sort()).toEqual(['east', 'west']);
		expect(ids(await pocket.regionsIn({ ...country, west: -80 }))).toEqual(['east']);
	});

	it('say which country and states they are in, when the manifest does', async () => {
		const states = [
			{ code: 'US-NY', name: 'New York' },
			{ code: 'US-NJ', name: 'New Jersey' }
		];
		const place = async (overrides: Record<string, unknown>) =>
			(await testPocket(testBucket([publishedRegion('one', overrides)])).summary('one'))?.place;

		expect(await place({ country: 'US', states })).toEqual({ country: 'US', states });
		expect(await place({ country: 'NZ' })).toEqual({ country: 'NZ', states: [] });
		expect(await place({ country: 'US', states: [...states, states[0]] })).toEqual({
			country: 'US',
			states
		});
		const unusable = [null, { code: 1 }, { code: '', name: 'Ohio' }, { code: 'US-OH', name: '' }];
		expect(await place({ country: 'US', states: unusable })).toEqual({
			country: 'US',
			states: []
		});
		expect(await place({})).toBeUndefined();
		expect(await place({ country: 'nowhere', states })).toBeUndefined();
	});

	it('say whose data they must credit', async () => {
		const agency = { id: 'agency', text: 'Data from the agency', url: 'https://agency.example/' };
		const streets = { id: 'osm', text: '© Mappers', url: 'https://osm.example/', streets: true };
		const credits = async (listed: unknown) =>
			(await testPocket(testBucket([publishedRegion('west', { credits: listed })])).region('west'))
				?.credits;

		expect(await credits([{ ...agency, feeds: ['west'] }, streets, agency])).toEqual([
			{ ...agency, streets: false },
			streets
		]);
		// Of feeds as well as the streets: shown with the feeds' data too.
		expect(await credits([{ ...streets, feeds: ['west'] }])).toEqual([
			{ ...streets, streets: false }
		]);
		expect(await credits([{ ...agency, url: 'javascript:alert(1)' }])).toEqual([
			{ ...agency, url: null, streets: false }
		]);
		expect(await credits([null, { id: 1, text: 'x' }, { id: 'x', text: '' }])).toEqual([]);
		expect(await credits(undefined)).toEqual([]);
	});

	it('credit whom a newer manifest names, without a new bundle', async () => {
		const credit = { id: 'agency', text: 'Data from the agency', url: null, streets: false };
		const bucket = testBucket([west]);
		const pocket = testPocket(bucket);
		expect((await pocket.region('west'))?.credits).toEqual([]);

		bucket.regions = [publishedRegion('west', { credits: [credit] })];
		minutes(6);
		await vi.waitFor(async () => expect((await pocket.region('west'))?.credits).toEqual([credit]));
		expect(bucket.count(`${BUCKET}bundles/`)).toBe(1);
	});

	it('credit whom the entry in use names, when a region is listed in two formats', async () => {
		const credit = { id: 'agency', text: 'Data from the agency', url: null, streets: false };
		const inUse = publishedRegion('west', { credits: [credit] });
		const tooNew = publishedRegion('west', { format: 99, sha256: 'f'.repeat(64) });
		const pocket = testPocket(testBucket([inUse, tooNew]));
		expect((await pocket.region('west'))?.credits).toEqual([credit]);
	});

	it('are read again after five minutes, and kept when that fails', async () => {
		const bucket = testBucket([west]);
		const pocket = testPocket(bucket);
		await pocket.regions();
		minutes(1);
		await pocket.regions();
		expect(bucket.count(MANIFEST)).toBe(1);

		minutes(6);
		bucket.regions = [west, east];
		// The old list answers while the new one is on its way.
		expect(await pocket.regions()).toHaveLength(1);
		await vi.waitFor(async () => expect(await pocket.regions()).toHaveLength(2));

		minutes(6);
		bucket.fetch.mockRejectedValueOnce(new Error('offline'));
		expect(await pocket.regions()).toHaveLength(2);
	});

	it('are still found by place when a newer list is one this version cannot read', async () => {
		const bucket = testBucket([west, east]);
		const pocket = testPocket(bucket);
		expect(await pocket.regionsAt(47.6, -122.3)).toHaveLength(1);

		const plain = bucket.fetch.getMockImplementation()!;
		bucket.fetch.mockImplementation(async (input, init) =>
			String(input) === MANIFEST
				? new Response(JSON.stringify({ schema: 99, generated: '2026-12-01T09:00:00Z' }))
				: plain(input, init)
		);
		minutes(6);
		await pocket.regions();
		await vi.waitFor(() => expect(bucket.count(MANIFEST)).toBe(2));
		await new Promise((resolve) => setTimeout(resolve, 10));

		expect(await pocket.regions()).toHaveLength(2);
		expect(await pocket.regionsAt(47.6, -122.3)).toHaveLength(1);
	});

	it('are unavailable when never read, and tried again a while later', async () => {
		const bucket = testBucket();
		const pocket = testPocket(bucket);
		bucket.fetch.mockRejectedValueOnce(new Error('offline'));
		await expect(pocket.regions()).rejects.toBeInstanceOf(PocketUnavailable);
		await expect(pocket.regions()).rejects.toBeInstanceOf(PocketUnavailable);
		expect(bucket.count(MANIFEST)).toBe(1);
		minutes(1);
		expect(await pocket.regions()).toHaveLength(1);
	});
});

describe("a region's bundle", () => {
	it('is downloaded once, by whoever asks first', async () => {
		const bucket = testBucket();
		const pocket = testPocket(bucket);
		const [region] = await Promise.all([
			pocket.region('test-region'),
			pocket.region('test-region')
		]);
		expect(region).toMatchObject({ id: 'test-region', timezone: 'America/Los_Angeles' });
		expect(bucket.count(`${BUCKET}bundles/`)).toBe(1);
		expect(await pocket.region('nowhere')).toBeNull();
		await expect(pocket.call('nowhere', 'info')).rejects.toMatchObject({ kind: 'UnknownRegion' });
	});

	it("is refused when it isn't the file the manifest names", async () => {
		for (const wrong of [{ sha256: 'f'.repeat(64) }, { size: bundle.length + 1 }]) {
			const pocket = testPocket(testBucket([publishedRegion('test-region', wrong)]));
			await expect(pocket.region('test-region')).rejects.toBeInstanceOf(PocketUnavailable);
		}
	});

	it('is unpacked when the server leaves that to us', async () => {
		const bucket = testBucket();
		const plain = bucket.fetch.getMockImplementation()!;
		bucket.fetch.mockImplementation(async (input, init) =>
			String(input).startsWith(`${BUCKET}bundles/`)
				? new Response(gzipSync(bundle) as BodyInit)
				: plain(input, init)
		);
		expect(await testPocket(bucket).region('test-region')).toMatchObject({ id: 'test-region' });
	});

	it('keeps answering when a newer one is broken', async () => {
		const bucket = testBucket();
		const pocket = testPocket(bucket);
		const before = await pocket.region('test-region');
		bucket.regions = [publishedRegion('test-region', { sha256: 'f'.repeat(64) })];
		minutes(6);
		await pocket.regions();
		await vi.waitFor(async () => {
			expect(await pocket.region('test-region')).toBe(before);
			expect(bucket.count(`${BUCKET}bundles/`)).toBeGreaterThan(1);
		});
	});

	it("isn't downloaded again for every request when a newer one is broken", async () => {
		const bucket = testBucket();
		const pocket = testPocket(bucket);
		await pocket.call('test-region', 'info');
		bucket.regions = [publishedRegion('test-region', { sha256: 'f'.repeat(64) })];
		minutes(6);
		await pocket.regions();
		await vi.waitFor(async () => {
			await pocket.call('test-region', 'info');
			expect(bucket.count(`${BUCKET}bundles/`)).toBe(2);
		});

		for (let i = 0; i < 5; i++) await pocket.call('test-region', 'info');
		expect(bucket.count(`${BUCKET}bundles/`)).toBe(2);
		// And is tried again a while later.
		minutes(1);
		await pocket.call('test-region', 'info');
		expect(bucket.count(`${BUCKET}bundles/`)).toBe(3);
	});

	it("isn't downloaded again for every request when it is broken and none is open", async () => {
		const bucket = testBucket([publishedRegion('test-region', { sha256: 'f'.repeat(64) })]);
		const pocket = testPocket(bucket);
		for (let i = 0; i < 5; i++) {
			await expect(pocket.region('test-region')).rejects.toBeInstanceOf(PocketUnavailable);
		}
		expect(bucket.count(`${BUCKET}bundles/`)).toBe(1);
		// And is tried again a little later, sooner than with an older one to answer from.
		vi.setSystemTime(Date.now() + 5_000);
		await expect(pocket.region('test-region')).rejects.toBeInstanceOf(PocketUnavailable);
		expect(bucket.count(`${BUCKET}bundles/`)).toBe(2);
		// The one the manifest names next is tried at once.
		bucket.regions = [publishedRegion()];
		minutes(6);
		await pocket.regions();
		await vi.waitFor(async () =>
			expect(await pocket.region('test-region')).toMatchObject({ id: 'test-region' })
		);
	});

	it("isn't answered from when it gave way while a newer one failed to load", async () => {
		const bucket = testBucket(['a', 'b'].map((id) => publishedRegion(id)));
		const pocket = testPocket(bucket, bundle.length);
		await pocket.call('a', 'info');

		// A newer bundle of `a` that isn't the file the manifest names, and
		// arrives when the test lets it.
		const plain = bucket.fetch.getMockImplementation()!;
		let arrive!: () => void;
		const arrived = new Promise<void>((resolve) => (arrive = resolve));
		bucket.fetch.mockImplementation(async (input, init) => {
			if (String(input) === `${BUCKET}bundles/newer.boba`) await arrived;
			return plain(input, init);
		});
		bucket.regions = [
			publishedRegion('a', { sha256: 'f'.repeat(64), path: 'bundles/newer.boba' }),
			publishedRegion('b')
		];
		minutes(6);
		await pocket.regions();
		const newer = `${BUCKET}bundles/newer.boba`;
		await vi.waitFor(() => {
			pocket.region('a').catch(() => undefined);
			expect(bucket.count(newer)).toBe(1);
		});

		const waiting = pocket.call('a', 'info');
		const refused = expect(waiting).rejects.toBeInstanceOf(PocketUnavailable);
		// There is room for one: opening `b` closes the open bundle of `a`.
		await pocket.call('b', 'info');
		arrive();
		await refused;
	});

	it('gives way, used longest ago first, when there is no room', async () => {
		const bucket = testBucket(['a', 'b', 'c'].map((id) => publishedRegion(id)));
		const pocket = testPocket(bucket, bundle.length * 2);
		for (const id of ['a', 'b', 'a', 'c']) {
			await pocket.call(id, 'info');
			vi.setSystemTime(Date.now() + 1000);
		}
		await pocket.call('a', 'info');
		await pocket.call('c', 'info');
		expect(bucket.count(`${BUCKET}bundles/`)).toBe(3);
		// And comes back when asked for.
		expect(await pocket.call('b', 'info')).toMatchObject({ region_id: 'test-region' });
		expect(bucket.count(`${BUCKET}bundles/`)).toBe(4);
	});
});

it('plans on without a walk file that is missing or broken', async () => {
	expect(await testPocket().walk('test-region')).toBeNull();
	const walk = {
		format: 1,
		url: `${BUCKET}walks/x.bobw`,
		path: 'walks/x.bobw',
		sha256: 'e'.repeat(64),
		size: 9,
		download_size: 9
	};
	const bucket = testBucket([publishedRegion('test-region', { walk })]);
	const pocket = testPocket(bucket);
	const both = await Promise.all([pocket.walk('test-region'), pocket.walk('test-region')]);
	expect(both).toEqual([null, null]);
	expect(bucket.count(walk.url)).toBe(1);

	// Nor is it downloaded again for every trip, but a while later.
	expect(await pocket.walk('test-region')).toBeNull();
	expect(bucket.count(walk.url)).toBe(1);
	minutes(1);
	expect(await pocket.walk('test-region')).toBeNull();
	expect(bucket.count(walk.url)).toBe(2);
});

it('keeps the walk file it has when a newer one is broken', async () => {
	const bytes = new Uint8Array(64).fill(7);
	const walk = {
		format: 1,
		url: `${BUCKET}walks/a.bobw`,
		path: 'walks/a.bobw',
		sha256: createHash('sha256').update(bytes).digest('hex'),
		size: bytes.length,
		download_size: bytes.length
	};
	const bucket = testBucket([publishedRegion('test-region', { walk })]);
	const plain = bucket.fetch.getMockImplementation()!;
	bucket.fetch.mockImplementation(async (input, init) =>
		String(input).startsWith(`${BUCKET}walks/`)
			? new Response(bytes as BodyInit)
			: plain(input, init)
	);
	// The module would refuse these bytes: what matters here is which file answers.
	const open = PocketModule.prototype.open;
	vi.spyOn(PocketModule.prototype, 'open').mockImplementation(function (
		this: PocketModule,
		file,
		kind
	) {
		return kind === 'walk' ? 999 : open.call(this, file, kind);
	});
	const pocket = testPocket(bucket);
	expect(await pocket.walk('test-region')).toBe(999);

	// A newer one that isn't the file the manifest names.
	const newer = {
		...walk,
		url: `${BUCKET}walks/b.bobw`,
		path: 'walks/b.bobw',
		sha256: 'e'.repeat(64)
	};
	bucket.regions = [publishedRegion('test-region', { walk: newer })];
	minutes(6);
	await pocket.regions();
	await vi.waitFor(async () => {
		expect(await pocket.walk('test-region')).toBe(999);
		expect(bucket.count(newer.url)).toBe(1);
	});
	// Nor is the newer one downloaded again for every trip.
	expect(await pocket.walk('test-region')).toBe(999);
	expect(bucket.count(newer.url)).toBe(1);
});

it('counts a walk file as room taken', async () => {
	const bytes = new Uint8Array(64).fill(7);
	const walk = {
		format: 1,
		url: `${BUCKET}walks/a.bobw`,
		path: 'walks/a.bobw',
		sha256: createHash('sha256').update(bytes).digest('hex'),
		size: bytes.length,
		download_size: bytes.length
	};
	const bucket = testBucket([publishedRegion('a', { walk }), publishedRegion('b')]);
	const plain = bucket.fetch.getMockImplementation()!;
	bucket.fetch.mockImplementation(async (input, init) =>
		String(input) === walk.url ? new Response(bytes as BodyInit) : plain(input, init)
	);
	// The module would refuse these bytes: what matters here is the room.
	const open = PocketModule.prototype.open;
	vi.spyOn(PocketModule.prototype, 'open').mockImplementation(function (
		this: PocketModule,
		file,
		kind
	) {
		return kind === 'walk' ? 999 : open.call(this, file, kind);
	});
	// Room for the two bundles, and nothing more.
	const pocket = testPocket(bucket, bundle.length * 2);
	for (const id of ['b', 'a']) {
		await pocket.call(id, 'info');
		vi.setSystemTime(Date.now() + 1000);
	}
	expect(bucket.count(`${BUCKET}bundles/`)).toBe(2);

	expect(await pocket.walk('a')).toBe(999);
	await pocket.call('b', 'info');
	expect(bucket.count(`${BUCKET}bundles/`)).toBe(3);
});

it('is started again once when it stops under several calls', async () => {
	const bucket = testBucket(undefined, lateBus());
	const plain = bucket.fetch.getMockImplementation()!;
	let arrive!: () => void;
	const arrived = new Promise<void>((resolve) => (arrive = resolve));
	bucket.fetch.mockImplementation(async (input, init) => {
		if (String(input).startsWith(FEEDS)) await arrived;
		return plain(input, init);
	});
	// A module that stops when told to, and says so afterwards.
	const stopped = new WeakSet<PocketModule>();
	let stopNext = false;
	const call = PocketModule.prototype.call;
	vi.spyOn(PocketModule.prototype, 'call').mockImplementation(function (
		this: PocketModule,
		method,
		args
	) {
		if (stopNext) {
			stopNext = false;
			stopped.add(this);
		}
		if (stopped.has(this)) throw new PocketTrap('stopped');
		return call.call(this, method, args);
	});
	const dead = Object.getOwnPropertyDescriptor(PocketModule.prototype, 'dead')!;
	Object.defineProperty(PocketModule.prototype, 'dead', {
		configurable: true,
		get(this: PocketModule) {
			return stopped.has(this);
		}
	});

	try {
		const pocket = testPocket(bucket);
		// One call is waiting for its feeds when another finds the module stopped.
		const waiting = pocket.callLive('test-region', 'arrivals', {
			stop_id: 'kcm_1000',
			now: NOW,
			minutes_before: 5,
			minutes_after: 60
		});
		await vi.waitFor(() => expect(bucket.count(FEEDS)).toBeGreaterThan(0));
		stopNext = true;
		expect(await pocket.call('test-region', 'info')).toMatchObject({ region_id: 'test-region' });
		expect(bucket.count(`${BUCKET}bundles/`)).toBe(2);

		// The first call finds out later, and uses the module started since.
		arrive();
		await waiting;
		expect(bucket.count(`${BUCKET}bundles/`)).toBe(2);
	} finally {
		Object.defineProperty(PocketModule.prototype, 'dead', dead);
	}
});
