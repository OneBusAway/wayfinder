/* eslint-disable no-restricted-syntax */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockEnv = vi.hoisted(() => ({
	PUBLIC_ANALYTICS_PROVIDER: 'plausible'
}));

const mockAnalyticsId = vi.hoisted(() => ({ value: undefined }));

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$env/dynamic/public', () => ({
	get env() {
		return mockEnv;
	}
}));

vi.mock('$lib/Insights/insightsUtils.js', async (importOriginal) => {
	const actual = await importOriginal();
	return {
		...actual,
		getAnalyticsId: () => mockAnalyticsId.value
	};
});

import { Analytics } from '$lib/Insights/Insights.js';
import { resetCurrentRegionForTesting, setCurrentRegion } from '$lib/pocket/currentRegion.svelte';
import { clearRegionCookie, POCKET_ENV, SEATTLE } from '../pocket/fixtures';

describe('Analytics (constructor + isEnabled)', () => {
	beforeEach(() => {
		mockEnv.PUBLIC_ANALYTICS_PROVIDER = 'plausible';
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('falls back to dynamic env when none provided', () => {
		mockEnv.PUBLIC_ANALYTICS_PROVIDER = 'umami';
		expect(new Analytics().isEnabled()).toBe(true);
	});

	it('accepts an env arg', () => {
		const instance = new Analytics({ PUBLIC_ANALYTICS_PROVIDER: 'plausible' });
		expect(instance.isEnabled()).toBe(true);
	});

	it('isEnabled() returns false when provider is "none"', () => {
		expect(new Analytics({ PUBLIC_ANALYTICS_PROVIDER: 'none' }).isEnabled()).toBe(false);
	});

	it('isEnabled() returns false when provider is empty string', () => {
		expect(new Analytics({ PUBLIC_ANALYTICS_PROVIDER: '' }).isEnabled()).toBe(false);
	});

	it('isEnabled() returns false when provider is undefined', () => {
		expect(new Analytics({}).isEnabled()).toBe(false);
	});

	it('initialises defaultProperties to empty object', () => {
		expect(new Analytics({}).defaultProperties).toEqual({});
	});
});

describe('Analytics envelope construction', () => {
	beforeEach(() => {
		mockEnv.PUBLIC_ANALYTICS_PROVIDER = 'umami';
		mockAnalyticsId.value = undefined;
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ status: 'ok' })
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('envelope includes id when getAnalyticsId() returns a value', async () => {
		mockAnalyticsId.value = 'stable-id-123';
		await new Analytics().reportPageView('/test');
		const [, init] = global.fetch.mock.calls[0];
		const body = JSON.parse(init.body);
		expect(body.id).toBe('stable-id-123');
	});

	it('envelope omits id when getAnalyticsId() returns undefined', async () => {
		mockAnalyticsId.value = undefined;
		await new Analytics().reportPageView('/test');
		const [, init] = global.fetch.mock.calls[0];
		const body = JSON.parse(init.body);
		expect(body).not.toHaveProperty('id');
	});

	it('reportPageView POSTs envelope to /api/events', async () => {
		await new Analytics().reportPageView('/test');
		expect(global.fetch).toHaveBeenCalledWith(
			'/api/events',
			expect.objectContaining({
				method: 'POST',
				headers: { 'Content-Type': 'application/json' }
			})
		);
	});

	it('envelope includes name=pageview and url', async () => {
		await new Analytics().reportPageView('/test');
		const [, init] = global.fetch.mock.calls[0];
		const body = JSON.parse(init.body);
		expect(body.name).toBe('pageview');
		expect(body.url).toBe('/test');
	});

	it('envelope includes browser context (referrer, title, language, screen)', async () => {
		Object.defineProperty(window, 'screen', {
			value: { width: 1920, height: 1080 },
			writable: true,
			configurable: true
		});
		Object.defineProperty(document, 'title', {
			value: 'Test Title',
			writable: true,
			configurable: true
		});

		await new Analytics().reportPageView('/test');
		const [, init] = global.fetch.mock.calls[0];
		const body = JSON.parse(init.body);
		expect(body.screen).toBe('1920x1080');
		expect(body.title).toBe('Test Title');
		expect(body.language).toBeTypeOf('string');
		expect(body.referrer).toBeTypeOf('string');
	});

	it('merges defaultProperties into envelope.props', async () => {
		const analytics = new Analytics();
		analytics.defaultProperties = { id: '1_00' };
		await analytics.reportPageView('/test', { extra: 'x' });
		const [, init] = global.fetch.mock.calls[0];
		const body = JSON.parse(init.body);
		expect(body.props).toEqual({ id: '1_00', extra: 'x' });
	});

	it('short-circuits without fetching when provider is none', async () => {
		const analytics = new Analytics({ PUBLIC_ANALYTICS_PROVIDER: 'none' });
		const result = await analytics.reportPageView('/test');
		expect(result).toBeUndefined();
		expect(global.fetch).not.toHaveBeenCalled();
	});

	it('swallows and logs (does not throw) when /api/events responds non-OK', async () => {
		global.fetch = vi.fn().mockResolvedValue({
			ok: false,
			status: 500,
			statusText: 'Server Error',
			text: async () => 'boom'
		});
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const result = await new Analytics().reportPageView('/test');
		expect(result).toBeUndefined();
		expect(errorSpy).toHaveBeenCalledWith(
			'Analytics error:',
			expect.objectContaining({ message: 'Error sending event: 500 Server Error — boom' })
		);
	});

	it('swallows and logs (does not throw) when fetch rejects', async () => {
		global.fetch = vi.fn().mockRejectedValue(new Error('Network failure'));
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const result = await new Analytics().reportPageView('/test');
		expect(result).toBeUndefined();
		expect(errorSpy).toHaveBeenCalledWith(
			'Analytics error:',
			expect.objectContaining({ message: 'Network failure' })
		);
	});

	it('falls back to empty strings when window is undefined', async () => {
		const originalWindow = global.window;
		delete global.window;
		try {
			const analytics = new Analytics();
			const ctx = analytics.collectBrowserContext();
			expect(ctx).toEqual({ referrer: '', title: '', language: '', screen: '' });
		} finally {
			global.window = originalWindow;
		}
	});
});

describe('Analytics convenience methods', () => {
	beforeEach(() => {
		mockEnv.PUBLIC_ANALYTICS_PROVIDER = 'umami';
		mockAnalyticsId.value = undefined;
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({ status: 'ok' })
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('reportSearchQuery posts search event', async () => {
		await new Analytics().reportSearchQuery('bus 44');
		const [, init] = global.fetch.mock.calls[0];
		const body = JSON.parse(init.body);
		expect(body.name).toBe('search');
		expect(body.url).toBe('/search');
		expect(body.props.query).toBe('bus 44');
	});

	it('reportStopViewed posts pageview with id+distance', async () => {
		await new Analytics().reportStopViewed('1_100', 'User Distance: 00050-00100m');
		const [, init] = global.fetch.mock.calls[0];
		const body = JSON.parse(init.body);
		expect(body.name).toBe('pageview');
		expect(body.url).toBe('/stop');
		expect(body.props).toMatchObject({
			id: '1_100',
			distance: 'User Distance: 00050-00100m'
		});
	});

	it('reportRouteClicked posts click with route id', async () => {
		await new Analytics().reportRouteClicked('544');
		const [, init] = global.fetch.mock.calls[0];
		const body = JSON.parse(init.body);
		expect(body.name).toBe('click');
		expect(body.url).toBe('/route');
		expect(body.props.id).toBe('544');
	});

	it('reportArrivalClicked posts click with item_id', async () => {
		await new Analytics().reportArrivalClicked('arrival-tap');
		const [, init] = global.fetch.mock.calls[0];
		const body = JSON.parse(init.body);
		expect(body.name).toBe('click');
		expect(body.url).toBe('/arrivals');
		expect(body.props.item_id).toBe('arrival-tap');
	});
});

describe('Analytics sendBeacon fallback on page unload', () => {
	let sendBeaconSpy;
	beforeEach(() => {
		mockEnv.PUBLIC_ANALYTICS_PROVIDER = 'umami';
		mockAnalyticsId.value = undefined;
		sendBeaconSpy = vi.fn(() => true);
		Object.defineProperty(global.navigator, 'sendBeacon', {
			value: sendBeaconSpy,
			writable: true,
			configurable: true
		});
		Object.defineProperty(document, 'visibilityState', {
			value: 'hidden',
			writable: true,
			configurable: true
		});
		global.fetch = vi.fn();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		Object.defineProperty(document, 'visibilityState', {
			value: 'visible',
			writable: true,
			configurable: true
		});
	});

	it('uses sendBeacon when document is hidden', async () => {
		await new Analytics().reportArrivalClicked('arrival-tap');
		expect(sendBeaconSpy).toHaveBeenCalledWith('/api/events', expect.any(Blob));
		expect(global.fetch).not.toHaveBeenCalled();
	});

	it('falls back to fetch when sendBeacon returns false', async () => {
		sendBeaconSpy.mockReturnValue(false);
		global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
		await new Analytics().reportArrivalClicked('arrival-tap');
		expect(global.fetch).toHaveBeenCalled();
	});
});

describe('Analytics in a region', () => {
	const sentProps = () => JSON.parse(global.fetch.mock.calls.at(-1)[1].body).props;

	beforeEach(() => {
		Object.assign(mockEnv, POCKET_ENV, { PUBLIC_ANALYTICS_PROVIDER: 'umami' });
		global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
		setCurrentRegion(SEATTLE);
	});

	afterEach(() => {
		resetCurrentRegionForTesting();
		clearRegionCookie();
		for (const name of Object.keys(POCKET_ENV)) delete mockEnv[name];
	});

	it.each([
		['a page view', (analytics) => analytics.reportPageView('/')],
		['a search', (analytics) => analytics.reportSearchQuery('bus 44')],
		['an arrival', (analytics) => analytics.reportArrivalClicked('tap', 'wa-seattle_p1')]
	])('says which region %s is in', async (_, report) => {
		await report(new Analytics());
		expect(sentProps()).toMatchObject({ region: 'wa-seattle', region_source: 'picked' });
	});

	it.each([
		['stop', (analytics) => analytics.reportStopViewed('fl-tampa_p1')],
		['route', (analytics) => analytics.reportRouteClicked('fl-tampa_hart_1')]
	])('goes by a %s in a region the tab has yet to switch to', async (_, report) => {
		await report(new Analytics());
		expect(sentProps()).toMatchObject({ region: 'fl-tampa', region_source: 'opened' });
	});

	it('says which region the rider came from', async () => {
		await new Analytics().reportRegionView('fl-tampa');
		const body = JSON.parse(global.fetch.mock.calls[0][1].body);
		expect(body).toMatchObject({
			name: 'pageview',
			url: '/region',
			props: { region: 'wa-seattle', from: 'fl-tampa' }
		});
	});

	it('says nothing of regions with one OneBusAway server, whose IDs also have a prefix', async () => {
		for (const name of Object.keys(POCKET_ENV)) delete mockEnv[name];
		await new Analytics().reportStopViewed('1_100');
		expect(sentProps()).toEqual({ id: '1_100' });
	});
});
