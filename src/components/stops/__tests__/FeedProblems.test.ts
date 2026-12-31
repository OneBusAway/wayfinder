import { render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const mode = vi.hoisted(() => ({ pocket: true }));
vi.mock('$lib/pocket/mode', async (original) => ({
	...(await original<typeof import('$lib/pocket/mode')>()),
	pocketModeEnabled: () => mode.pocket
}));

import FeedProblems from '../FeedProblems.svelte';

const NOW = 1_796_076_000_000;
const ended = {
	feed: 'kcm',
	name: 'Metro Transit',
	code: 'schedule_ended',
	effect: 'no_schedule',
	text: 'From the relay.'
};
const props = {
	stopId: 'wa-seattle_p1',
	routeIds: ['wa-seattle_kcm_100'],
	arrivals: [],
	updatedAt: NOW
};

let problems: Record<string, unknown>[];
let request: ReturnType<typeof vi.fn<typeof fetch>>;
/** What the rider reads, without the marks that keep names in order. */
const text = () => document.body.textContent?.replace(/[\u2068\u2069]/g, '').trim() ?? '';

beforeEach(() => {
	mode.pocket = true;
	problems = [ended];
	request = vi.fn<typeof fetch>(async () => Response.json({ problems }));
	vi.stubGlobal('fetch', request);
});
afterEach(() => vi.unstubAllGlobals());

describe('FeedProblems', () => {
	test("says what is wrong in the rider's language", async () => {
		render(FeedProblems, props);
		await waitFor(() => expect(text()).toContain('The schedule from Metro Transit has ended'));
		expect(text()).toContain("we can't show its departures");
		expect(text()).not.toContain('From the relay.');
		expect(request.mock.calls[0][0]).toBe('/api/pocket/problems?region=wa-seattle');
	});

	test("shows the relay's own words for what it has none for", async () => {
		problems = [
			{ ...ended, code: 'notice', effect: 'none', text: 'Buses are free today.' },
			{ ...ended, code: 'added_later', text: 'A new kind of problem.' },
			{ ...ended, effect: 'added_later', text: 'A new effect.' }
		];
		render(FeedProblems, props);
		await waitFor(() => expect(text()).toContain('Buses are free today.'));
		expect(text()).toContain('A new kind of problem.');
		expect(text()).toContain('A new effect.');
		// So that a screen reader in another language reads it as English.
		expect(screen.getByText('A new effect.').lang).toBe('en');
	});

	test('shows two problems of one feed with one code', async () => {
		problems = [
			{ ...ended, code: 'notice', effect: 'none', text: 'Buses are free today.' },
			{ ...ended, code: 'notice', effect: 'none', text: 'Snow routes are in use.' }
		];
		render(FeedProblems, props);
		await waitFor(() => expect(text()).toContain('Buses are free today.'));
		expect(text()).toContain('Snow routes are in use.');
	});

	test('waits for the arrivals, and asks again after each time they are updated', async () => {
		const { rerender } = render(FeedProblems, { ...props, updatedAt: null });
		expect(request).not.toHaveBeenCalled();

		await rerender({ ...props, updatedAt: NOW });
		await waitFor(() => expect(text()).not.toBe(''));
		// The same arrivals again are not an update.
		await rerender({ ...props, arrivals: [] });
		expect(request).toHaveBeenCalledTimes(1);

		problems = [];
		await rerender({ ...props, updatedAt: NOW + 30_000 });
		await waitFor(() => expect(text()).toBe(''));
		expect(request).toHaveBeenCalledTimes(2);
	});

	test('says nothing of arrivals that are still being looked for', async () => {
		const { rerender } = render(FeedProblems, props);
		await waitFor(() => expect(text()).not.toBe(''));
		await rerender({ ...props, updatedAt: null });
		expect(text()).toBe('');
	});

	test('shows nothing without an answer', async () => {
		const { rerender } = render(FeedProblems, props);
		await waitFor(() => expect(text()).not.toBe(''));
		request.mockResolvedValue(new Response(null, { status: 500 }));
		await rerender({ ...props, updatedAt: NOW + 30_000 });
		await waitFor(() => expect(text()).toBe(''));
		expect(screen.queryByTestId('feed-problems')).toBeNull();
	});

	test("does not show one region's problems at another's stop", async () => {
		const { rerender } = render(FeedProblems, props);
		await waitFor(() => expect(text()).not.toBe(''));
		request.mockReturnValue(new Promise(() => undefined));
		await rerender({ ...props, stopId: 'wa-spokane_p1', routeIds: ['wa-spokane_kcm_1'] });
		expect(text()).toBe('');
	});

	test('asks nothing outside Pocket mode', () => {
		mode.pocket = false;
		render(FeedProblems, props);
		expect(request).not.toHaveBeenCalled();
	});
});
