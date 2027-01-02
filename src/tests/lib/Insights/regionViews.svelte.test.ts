import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	clearRegionCookie,
	pageData,
	POCKET_ENV,
	regionResponse,
	SEATTLE,
	TAMPA
} from '../pocket/fixtures';

const env = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$env/dynamic/public', () => ({ env }));
vi.mock('$lib/Insights', () => ({ default: { reportRegionView: vi.fn() } }));

import analytics from '$lib/Insights';
import { reportRegionViews, SETTLE_MS } from '$lib/Insights/regionViews.svelte';
import {
	adoptPageData,
	confirmRegionAt,
	resetCurrentRegionForTesting,
	setCurrentRegion,
	switchToRegionAt,
	switchToRegionOf
} from '$lib/pocket/currentRegion.svelte';

let stop: () => void;

function open(source: 'ip' | 'default') {
	adoptPageData(pageData(SEATTLE, source));
	stop = $effect.root(() => reportRegionViews());
	flushSync();
}

function settle(ms = SETTLE_MS) {
	flushSync();
	vi.advanceTimersByTime(ms);
}

beforeEach(() => {
	Object.assign(env, POCKET_ENV);
	vi.useFakeTimers();
	vi.mocked(analytics.reportRegionView).mockClear();
});

afterEach(() => {
	stop();
	resetCurrentRegionForTesting();
	clearRegionCookie();
	vi.useRealTimers();
});

describe('reportRegionViews', () => {
	it('leaves the region the page opened in to the page view', () => {
		open('ip');
		settle();
		expect(analytics.reportRegionView).not.toHaveBeenCalled();
	});

	it('reports a region once the rider has stayed there', () => {
		open('ip');
		setCurrentRegion(TAMPA);
		settle(SETTLE_MS - 1);
		expect(analytics.reportRegionView).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(vi.mocked(analytics.reportRegionView).mock.calls).toEqual([['wa-seattle']]);
	});

	it('does not report a region the rider only passed over', () => {
		open('ip');
		setCurrentRegion(TAMPA);
		settle(1_000);
		setCurrentRegion(SEATTLE);
		settle();
		expect(analytics.reportRegionView).not.toHaveBeenCalled();
	});

	it('reports the default region once the rider shares a location in it', () => {
		open('default');
		confirmRegionAt(TAMPA.center.lat, TAMPA.center.lng);
		settle();
		expect(analytics.reportRegionView).not.toHaveBeenCalled();
		confirmRegionAt(SEATTLE.center.lat, SEATTLE.center.lng);
		settle();
		expect(vi.mocked(analytics.reportRegionView).mock.calls).toEqual([[null]]);
	});

	it.each([
		['in it', SEATTLE, [[null]]],
		['where there is no region', null, []]
	])('on a walking trip that starts %s', async (_, found, views) => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(regionResponse(found)));
		open('default');
		await switchToRegionAt(SEATTLE.center.lat, SEATTLE.center.lng);
		settle();
		expect(vi.mocked(analytics.reportRegionView).mock.calls).toEqual(views);
		expect(document.cookie.includes('wf_region=wa-seattle')).toBe(views.length > 0);
		vi.unstubAllGlobals();
	});

	it('reports the default region once the rider opens something in it', async () => {
		open('default');
		settle();
		expect(analytics.reportRegionView).not.toHaveBeenCalled();
		await switchToRegionOf('wa-seattle_p1040');
		settle();
		expect(vi.mocked(analytics.reportRegionView).mock.calls).toEqual([[null]]);
	});
});
