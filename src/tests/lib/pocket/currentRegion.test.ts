import { writable } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
	clearRegionCookie,
	EVERETT,
	pageData,
	POCKET_ENV,
	regionResponse,
	SEATTLE,
	TAMPA
} from './fixtures';

const mocks = vi.hoisted(() => ({
	browser: true,
	env: {} as Record<string, string>,
	/** What the build was made with, for a server that runs without the setting. */
	builtWith: {} as Record<string, string>,
	page: null as unknown as { set: (value: unknown) => void; subscribe: (fn: never) => () => void }
}));

vi.mock('$app/environment', () => ({
	get browser() {
		return mocks.browser;
	}
}));
vi.mock('$env/dynamic/public', () => ({
	get env() {
		return mocks.env;
	}
}));
vi.mock('$env/static/public', () => mocks.builtWith);
vi.mock('$app/stores', () => ({
	page: { subscribe: (fn: never) => mocks.page.subscribe(fn) }
}));

import {
	adoptPageData,
	followMap,
	resetCurrentRegionForTesting,
	setCurrentRegion,
	stopFollowing,
	switchToRegion,
	switchToRegionAt,
	switchToRegionOf,
	useCurrentRegion,
	withRegion
} from '$lib/pocket/currentRegion.svelte';
import { pocketModeEnabled, serverSetting, tripPlannerEnabled } from '$lib/pocket/mode';

const fetchMock = vi.fn();

function openPage(pocket: unknown) {
	mocks.page.set({ data: { pocket } });
}

/** A response the test answers when it wants to. */
function deferredResponse() {
	let answer!: (response: Response) => void;
	const promise = new Promise<Response>((resolve) => (answer = resolve));
	fetchMock.mockReturnValueOnce(promise);
	return answer;
}

beforeEach(() => {
	mocks.browser = true;
	mocks.env = { ...POCKET_ENV };
	for (const name of Object.keys(mocks.builtWith)) delete mocks.builtWith[name];
	mocks.page = writable() as unknown as typeof mocks.page;
	openPage(null);
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	clearRegionCookie();
	resetCurrentRegionForTesting();
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('one OneBusAway server', () => {
	beforeEach(() => {
		mocks.env = {
			...POCKET_ENV,
			PUBLIC_OBA_SERVER_URL: 'https://api.example.com',
			PUBLIC_OBA_REGION_NAME: 'New York',
			PUBLIC_OBA_REGION_CENTER_LAT: '40.7',
			PUBLIC_OBA_REGION_CENTER_LNG: '-73.9',
			PUBLIC_OBA_TIMEZONE: 'America/New_York'
		};
	});

	test('describes the region from the environment, ignoring page data', () => {
		openPage(pageData(SEATTLE));
		expect(useCurrentRegion()).toMatchObject({
			pocketMode: false,
			id: null,
			name: 'New York',
			timezone: 'America/New_York',
			center: { lat: 40.7, lng: -73.9 },
			start: { lat: 40.7, lng: -73.9 },
			bounds: null
		});
	});

	test('has no timezone or name when none is set', () => {
		mocks.env.PUBLIC_OBA_TIMEZONE = '';
		delete mocks.env.PUBLIC_OBA_REGION_NAME;
		expect(useCurrentRegion().timezone).toBeUndefined();
		expect(useCurrentRegion().name).toBe('');
	});

	test('uses what it was built with for a setting the server runs without', () => {
		Object.assign(mocks.builtWith, {
			PUBLIC_OBA_SERVER_URL: 'https://built.example.com',
			PUBLIC_OBA_REGION_NAME: 'Built',
			PUBLIC_OBA_REGION_CENTER_LAT: '41.1',
			PUBLIC_OBA_REGION_CENTER_LNG: '-81.5'
		});
		expect(serverSetting('PUBLIC_OBA_SERVER_URL')).toBe('https://api.example.com');
		expect(useCurrentRegion()).toMatchObject({
			name: 'New York',
			center: { lat: 40.7, lng: -73.9 }
		});

		// As a deployment that gives these only when Wayfinder is built.
		mocks.env = {};
		expect(pocketModeEnabled()).toBe(false);
		expect(serverSetting('PUBLIC_OBA_SERVER_URL')).toBe('https://built.example.com');
		expect(useCurrentRegion()).toMatchObject({ name: 'Built', center: { lat: 41.1, lng: -81.5 } });
	});

	test('never asks for a region or writes the cookie', async () => {
		adoptPageData(pageData(SEATTLE));
		await followMap(47.6, -122.3);
		await switchToRegionOf('wa-seattle_1');
		await switchToRegionAt(47.6, -122.3);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(document.cookie).not.toContain('wf_region');
	});

	test('leaves the addresses of requests as they are', () => {
		adoptPageData(pageData(SEATTLE));
		expect(withRegion('/api/oba/routes')).toBe('/api/oba/routes');
		expect(withRegion('/api/oba/search?query=main')).toBe('/api/oba/search?query=main');
	});

	test('plans trips only with an OpenTripPlanner server', () => {
		expect(tripPlannerEnabled()).toBe(false);
		mocks.env.PUBLIC_OTP_SERVER_URL = 'https://otp.example.com';
		expect(tripPlannerEnabled()).toBe(true);
	});
});

test('Pocket mode needs both addresses, and http(s) ones', () => {
	expect(pocketModeEnabled()).toBe(true);
	for (const name of ['PUBLIC_POCKET_BUCKET_URL', 'PUBLIC_POCKET_RELAY_URL']) {
		for (const value of ['', 'nonsense', 'ftp://files.example.com/']) {
			mocks.env = { ...POCKET_ENV, [name]: value };
			expect(pocketModeEnabled()).toBe(false);
		}
	}
});

test('a OneBusAway server named only when Wayfinder was built is kept', () => {
	mocks.builtWith.PUBLIC_OBA_SERVER_URL = 'https://built.example.com';
	delete mocks.env.PUBLIC_OBA_SERVER_URL;
	expect(pocketModeEnabled()).toBe(false);
	// Cleared for the running server, it is not.
	mocks.env.PUBLIC_OBA_SERVER_URL = '';
	expect(pocketModeEnabled()).toBe(true);
});

test('Pocket mode plans trips without an OpenTripPlanner server', () => {
	expect(tripPlannerEnabled()).toBe(true);
});

describe('on the server', () => {
	beforeEach(() => {
		mocks.browser = false;
	});

	test("each request reads its own page's region", () => {
		openPage(pageData(SEATTLE));
		const first = useCurrentRegion();
		openPage(pageData(TAMPA, 'ip', { lat: 27.9, lng: -82.4 }));
		const second = useCurrentRegion();

		expect(first).toMatchObject({ id: 'wa-seattle', start: SEATTLE.center });
		expect(second).toMatchObject({ id: 'fl-tampa', start: { lat: 27.9, lng: -82.4 } });
	});

	test('nothing changes state a later request would see', async () => {
		adoptPageData(pageData(SEATTLE));
		setCurrentRegion(SEATTLE);
		await followMap(47.6, -122.3);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(useCurrentRegion().id).toBeNull();
		expect(withRegion('/api/oba/routes')).toBe('/api/oba/routes');
	});
});

describe('page data in the browser', () => {
	test('seeds the region and where the map opens', () => {
		openPage(pageData(SEATTLE, 'ip', { lat: 47.7, lng: -122.4 }));
		const region = useCurrentRegion();
		expect(region.name).toBe('Seattle');
		expect(region.start).toEqual({ lat: 47.7, lng: -122.4 });

		setCurrentRegion(TAMPA);
		expect(region.start).toEqual(TAMPA.center);
	});

	test.each(['ip', 'default'] as const)(
		'a region guessed from %s is shown but not kept',
		(source) => {
			const write = vi.spyOn(document, 'cookie', 'set');
			adoptPageData(pageData(SEATTLE, source));
			expect(useCurrentRegion().id).toBe('wa-seattle');
			expect(write).not.toHaveBeenCalled();
		}
	);

	test('a guess leaves the region the rider chose before in the cookie', () => {
		setCurrentRegion(TAMPA);
		// The next visit: Tampa wouldn't load, so the server guessed.
		resetCurrentRegionForTesting();
		adoptPageData(pageData(SEATTLE, 'ip'));
		expect(useCurrentRegion().id).toBe('wa-seattle');
		expect(document.cookie).toContain('wf_region=fl-tampa');
	});

	test.each(['url', 'cookie'] as const)('a region from the %s is kept for a year', (source) => {
		const write = vi.spyOn(document, 'cookie', 'set');
		adoptPageData(pageData(SEATTLE, source));
		expect(write.mock.calls).toEqual([
			['wf_region=wa-seattle; path=/; max-age=31536000; SameSite=Lax']
		]);
	});

	test("a rider's choice is kept for a year, in place of the last", () => {
		const write = vi.spyOn(document, 'cookie', 'set');
		adoptPageData(pageData(SEATTLE, 'ip'));
		setCurrentRegion(TAMPA);
		expect(write.mock.calls).toEqual([
			['wf_region=fl-tampa; path=/; max-age=31536000; SameSite=Lax']
		]);
	});

	test('later pages move the rider only when their address names a region', () => {
		openPage(pageData(SEATTLE));
		const region = useCurrentRegion();
		adoptPageData(pageData(TAMPA, 'cookie'));
		expect(region.id).toBe('wa-seattle');
		const named = pageData(TAMPA, 'url');
		adoptPageData(named);
		expect(region.id).toBe('fl-tampa');

		// The same data again doesn't undo what the rider did since.
		setCurrentRegion(SEATTLE);
		adoptPageData(named);
		expect(region.id).toBe('wa-seattle');
	});
});

describe("a request that names the tab's region", () => {
	test('adds it to an address, with or without a query', () => {
		adoptPageData(pageData(SEATTLE, 'ip'));
		expect(withRegion('/api/oba/routes')).toBe('/api/oba/routes?region=wa-seattle');
		expect(withRegion('/api/oba/search?query=main')).toBe(
			'/api/oba/search?query=main&region=wa-seattle'
		);
	});

	test("names this tab's region, whatever another tab left in the cookie", () => {
		adoptPageData(pageData(SEATTLE));
		// Another tab, where the rider chose Tampa.
		document.cookie = 'wf_region=fl-tampa; path=/';
		expect(withRegion('/api/oba/alerts')).toBe('/api/oba/alerts?region=wa-seattle');
		setCurrentRegion(EVERETT);
		expect(withRegion('/api/oba/alerts')).toBe('/api/oba/alerts?region=wa-everett');
	});

	test('adds nothing before a region is known', () => {
		expect(withRegion('/api/oba/routes')).toBe('/api/oba/routes');
	});
});

describe('following the map', () => {
	beforeEach(() => adoptPageData(pageData(SEATTLE)));

	test('switches to the region under the map, cookie included', async () => {
		fetchMock.mockResolvedValue(regionResponse(TAMPA));
		await followMap(27.9, -82.45 + 360);
		expect(fetchMock.mock.calls[0][0]).toBe('/api/pocket/region?lat=27.900&lng=-82.450');
		expect(useCurrentRegion().timezone).toBe('America/New_York');
		expect(document.cookie).toContain('wf_region=fl-tampa');
	});

	test('keeps the region where there is no other', async () => {
		fetchMock.mockResolvedValue(regionResponse(null));
		await followMap(0, 0);
		expect(useCurrentRegion().id).toBe('wa-seattle');
	});

	test('asks once for the same place, and again after a switch', async () => {
		fetchMock.mockResolvedValue(regionResponse(SEATTLE));
		await followMap(47.6, -122.3);
		await followMap(47.6001, -122.3001);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		setCurrentRegion(TAMPA);
		await followMap(47.6, -122.3);
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(useCurrentRegion().id).toBe('wa-seattle');
	});

	test('an answer for an earlier place is dropped', async () => {
		const answerFirst = deferredResponse();
		const first = followMap(27.9, -82.4);
		fetchMock.mockResolvedValueOnce(regionResponse(SEATTLE));
		await followMap(47.6, -122.3);
		expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
		answerFirst(regionResponse(TAMPA));
		await first;
		expect(useCurrentRegion().id).toBe('wa-seattle');
	});

	test.each([
		['stopping', () => stopFollowing()],
		["a rider's choice", () => setCurrentRegion(EVERETT)]
	])('%s drops the answer on its way', async (_name, interrupt) => {
		const answer = deferredResponse();
		const following = followMap(27.9, -82.4);
		interrupt();
		answer(regionResponse(TAMPA));
		await following;
		expect(useCurrentRegion().id).not.toBe('fl-tampa');
	});

	test('where regions overlap, the one with the nearer center wins', async () => {
		fetchMock.mockResolvedValue(regionResponse(EVERETT));
		await followMap(47.62, -122.3);
		expect(useCurrentRegion().id).toBe('wa-seattle');
		await followMap(47.95, -122.2);
		expect(useCurrentRegion().id).toBe('wa-everett');
	});

	test('a failed request can be tried again from the same place', async () => {
		const logged = vi.spyOn(console, 'error').mockReturnValue(undefined);
		fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });
		await followMap(27.9, -82.4);
		expect(logged).toHaveBeenCalled();
		fetchMock.mockResolvedValueOnce(regionResponse(TAMPA));
		await followMap(27.9, -82.4);
		expect(useCurrentRegion().id).toBe('fl-tampa');
	});
});

describe('switching', () => {
	beforeEach(() => adoptPageData(pageData(SEATTLE)));

	test("to a stop's region, from its ID", async () => {
		fetchMock.mockResolvedValue(regionResponse(TAMPA));
		await switchToRegionOf('fl-tampa_h12');
		expect(fetchMock.mock.calls[0][0]).toBe('/api/pocket/region?id=fl-tampa');
		expect(useCurrentRegion().id).toBe('fl-tampa');
	});

	test('asks nothing for a stop here or an ID without a region', async () => {
		await switchToRegionOf('wa-seattle_p1');
		await switchToRegionOf('nonsense');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	test('opening a stop in a guessed region keeps the region', async () => {
		resetCurrentRegionForTesting();
		clearRegionCookie();
		adoptPageData(pageData(SEATTLE, 'ip'));
		await switchToRegionOf('nonsense');
		expect(document.cookie).not.toContain('wf_region');
		await switchToRegionOf('wa-seattle_p1');
		expect(document.cookie).toContain('wf_region=wa-seattle');
	});

	test('survives the map no longer being followed', async () => {
		const answer = deferredResponse();
		const switching = switchToRegionOf('fl-tampa_h12');
		stopFollowing();
		answer(regionResponse(TAMPA));
		await switching;
		expect(useCurrentRegion().id).toBe('fl-tampa');
	});

	test.each([
		['a route here', () => switchToRegionOf('wa-seattle_7', { keepPick: true })],
		['a route elsewhere', () => switchToRegionOf('wa-everett_7', { keepPick: true })],
		['a trip', () => switchToRegionAt(47.98, -122.2)],
		['the map', () => followMap(47.98, -122.2)]
	])('%s that finishes loading does not undo a pick on its way', async (_name, finish) => {
		const answerPick = deferredResponse();
		const picking = switchToRegion('fl-tampa');
		fetchMock.mockResolvedValue(regionResponse(EVERETT));
		await finish();
		answerPick(regionResponse(TAMPA));
		expect((await picking)?.id).toBe('fl-tampa');
		expect(useCurrentRegion().id).toBe('fl-tampa');
	});

	test('a pick drops the answer to an older switch', async () => {
		const answerRoute = deferredResponse();
		const switching = switchToRegionOf('wa-everett_7', { keepPick: true });
		fetchMock.mockResolvedValueOnce(regionResponse(TAMPA));
		await switchToRegion('fl-tampa');
		answerRoute(regionResponse(EVERETT));
		await switching;
		expect(useCurrentRegion().id).toBe('fl-tampa');
	});

	test.each([
		['the map', () => followMap(47.98, -122.2)],
		['a route', () => switchToRegionOf('wa-everett_7', { keepPick: true })]
	])('a pick that fails leaves the region of %s on its way', async (_name, start) => {
		const answer = deferredResponse();
		const arriving = start();
		fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });
		await expect(switchToRegion('fl-tampa')).rejects.toThrow();
		answer(regionResponse(EVERETT));
		await arriving;
		expect(useCurrentRegion().id).toBe('wa-everett');
	});

	test('opening a stop is a newer choice than a pick on its way', async () => {
		const answerPick = deferredResponse();
		const picking = switchToRegion('fl-tampa');
		await switchToRegionOf('wa-seattle_p1');
		answerPick(regionResponse(TAMPA));
		expect(await picking).toBeNull();
		expect(useCurrentRegion().id).toBe('wa-seattle');
	});

	test('to where a trip starts', async () => {
		fetchMock.mockResolvedValue(regionResponse(TAMPA));
		await switchToRegionAt(27.9, -82.4);
		expect(useCurrentRegion().id).toBe('fl-tampa');
	});

	test('rejects for a region that is not available, and keeps the current one', async () => {
		fetchMock.mockResolvedValue(regionResponse(null));
		await expect(switchToRegion('xx-gone')).rejects.toThrow('not available');
		expect(useCurrentRegion().id).toBe('wa-seattle');

		vi.spyOn(console, 'error').mockReturnValue(undefined);
		await switchToRegionOf('xx-gone_1');
		expect(useCurrentRegion().id).toBe('wa-seattle');
	});
});
