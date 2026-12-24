import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
	FRESH_FOR_MS,
	LATE_FRESH_FOR_MS,
	MAX_FEED_BYTES,
	PocketFeeds,
	WAIT_FOR_ALERTS_MS
} from '$lib/server/pocket/feeds';
import type { HeldFeed, PocketModule } from 'onebusaway-pocket-wasm';

/** A module that wants `links`, and answers with what it was given for them. */
function moduleWanting(...links: string[]) {
	const held = new Map<string, HeldFeed>();
	const misses = new Set<string>();
	const module = {
		misses,
		clearMisses: () => misses.clear(),
		hold: (link: string, feed: HeldFeed) => held.set(link, feed),
		drop: (link: string) => held.delete(link)
	} as unknown as PocketModule;
	const run = () =>
		links.map((link) => {
			if (!held.has(link)) misses.add(link);
			return held.get(link)?.status ?? null;
		});
	return { module, run };
}

/**
 * A module as the real one keeps feeds: a link it asks for and isn't given is
 * noted as failed, and isn't asked for again until it is told to forget it.
 * `fetchFn` answers each link when the test opens its gate.
 */
function moduleNotingMisses() {
	const held = new Map<string, HeldFeed>();
	const misses = new Set<string>();
	const failed = new Set<string>();
	const module = {
		misses,
		clearMisses: () => misses.clear(),
		hold: (link: string, feed: HeldFeed) => held.set(link, feed),
		drop: (link: string) => held.delete(link)
	} as unknown as PocketModule;
	const wanting =
		(...links: string[]) =>
		() =>
			links.map((link) => {
				if (failed.has(link)) return null;
				if (!held.has(link)) {
					misses.add(link);
					failed.add(link);
				}
				return held.get(link)?.status ?? null;
			});
	const forget = (links: string[]) => links.forEach((link) => failed.delete(link));
	const gates = new Map<string, () => void>();
	const fetchFn = vi.fn<typeof fetch>(
		(input) =>
			new Promise<Response>((resolve) =>
				gates.set(String(input), () => resolve(new Response('feed')))
			)
	);
	const asked = (link: string) => vi.waitFor(() => expect(gates.has(link)).toBe(true));
	const came = (link: string) => vi.waitFor(() => expect(held.has(link)).toBe(true));
	const feeds = new PocketFeeds(module, null, fetchFn);
	return { feeds, wanting, forget, gates, asked, came, fetchFn };
}

const LINK = 'https://feeds.example/a.pb';
const OTHER_LINK = 'https://feeds.example/b.pb';
const ALERTS_LINK = 'https://feeds.example/alerts.pb';
const RELAY_LINK = 'https://relay.pocket.onebusaway.org/v1/feeds/mta/alerts';

/** Puts the clock that a wait for alerts runs on in the test's hands, too. */
function holdTheClock() {
	vi.useRealTimers();
	vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: 1_000_000 });
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

it('fetches what a call misses, runs it again, and keeps it a moment', async () => {
	const { module, run } = moduleWanting(LINK);
	const fetchFn = vi.fn<typeof fetch>(async () => new Response('feed'));
	const feeds = new PocketFeeds(module, null, fetchFn);
	const forget = vi.fn();

	const both = await Promise.all([feeds.withFeeds(run, forget), feeds.withFeeds(run, forget)]);
	expect(both).toEqual([[200], [200]]);
	expect(forget).toHaveBeenCalledWith([LINK]);
	expect(fetchFn).toHaveBeenCalledTimes(1);

	vi.setSystemTime(Date.now() + FRESH_FOR_MS);
	expect(await feeds.withFeeds(run, forget)).toEqual([200]);
	expect(fetchFn).toHaveBeenCalledTimes(2);
});

it('gives each call on a bundle the feeds it wants, whichever call missed them first', async () => {
	const { feeds, wanting, forget, gates, asked } = moduleNotingMisses();
	const bundle = {};
	const first = feeds.withFeeds(wanting(LINK), forget, bundle);
	await asked(LINK);
	// Two more while the first waits: the module has `OTHER_LINK` noted as
	// failed from the moment one of them misses it.
	const second = feeds.withFeeds(wanting(OTHER_LINK), forget, bundle);
	const third = feeds.withFeeds(wanting(OTHER_LINK, LINK), forget, bundle);
	await asked(OTHER_LINK);
	gates.get(LINK)!();
	gates.get(OTHER_LINK)!();

	expect(await Promise.all([first, second, third])).toEqual([[200], [200], [200, 200]]);
});

it("doesn't hold a call up for a feed only another call wants", async () => {
	const { feeds, wanting, forget, gates, asked } = moduleNotingMisses();
	const bundle = {};
	const slow = feeds.withFeeds(wanting(LINK), forget, bundle);
	await asked(LINK);

	const heldUp = new Promise((resolve) => setTimeout(() => resolve('held up'), 50));
	expect(await Promise.race([feeds.withFeeds(wanting(), forget, bundle), heldUp])).toEqual([]);
	const other = feeds.withFeeds(wanting(OTHER_LINK), forget, bundle);
	await asked(OTHER_LINK);
	gates.get(OTHER_LINK)!();
	expect(await Promise.race([other, heldUp])).toEqual([200]);

	gates.get(LINK)!();
	expect(await slow).toEqual([200]);
});

it('answers without Service Alerts that are slow to come, and holds them for a later call', async () => {
	holdTheClock();
	const { feeds, wanting, forget, gates, came, fetchFn } = moduleNotingMisses();
	const bundle = {};
	const alerts = new Set([ALERTS_LINK]);
	const board = wanting(LINK, ALERTS_LINK);

	const first = feeds.withFeeds(board, forget, bundle, alerts);
	gates.get(LINK)!();
	await vi.advanceTimersByTimeAsync(WAIT_FOR_ALERTS_MS - 1);
	const answered = vi.fn();
	void first.then(answered);
	await vi.advanceTimersByTimeAsync(0);
	expect(answered).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1);
	expect(await first).toEqual([200, null]);
	// The page's other calls don't wait for the same alerts over again.
	expect(await feeds.withFeeds(board, forget, bundle, alerts)).toEqual([200, null]);
	expect(fetchFn).toHaveBeenCalledTimes(2);

	// They come with no call waiting, and are there when the rider's page asks next.
	gates.get(ALERTS_LINK)!();
	await came(ALERTS_LINK);
	vi.setSystemTime(Date.now() + 30_000);
	const next = feeds.withFeeds(board, forget, bundle, alerts);
	gates.get(LINK)!();
	expect(await next).toEqual([200, 200]);
	expect(fetchFn).toHaveBeenCalledTimes(3);

	// But no longer than that: they are fetched again like any feed.
	vi.setSystemTime(Date.now() + LATE_FRESH_FOR_MS);
	const later = feeds.withFeeds(board, forget, bundle, alerts);
	gates.get(LINK)!();
	gates.get(ALERTS_LINK)!();
	expect(await later).toEqual([200, 200]);
	expect(fetchFn).toHaveBeenCalledTimes(5);
});

it('waits for Service Alerts as long as they take when a call is about them alone', async () => {
	holdTheClock();
	const { feeds, wanting, forget, gates } = moduleNotingMisses();
	const bundle = {};
	const board = feeds.withFeeds(wanting(ALERTS_LINK), forget, bundle, new Set([ALERTS_LINK]));
	const page = feeds.withFeeds(wanting(ALERTS_LINK), forget, bundle);
	const answered = vi.fn();
	void page.then(answered);

	await vi.advanceTimersByTimeAsync(WAIT_FOR_ALERTS_MS);
	expect(await board).toEqual([null]);
	await vi.advanceTimersByTimeAsync(WAIT_FOR_ALERTS_MS);
	expect(answered).not.toHaveBeenCalled();

	gates.get(ALERTS_LINK)!();
	expect(await page).toEqual([200]);
});

it('gives the module a failure for a feed that fails', async () => {
	const failures: [typeof fetch, number][] = [
		[async () => new Response('', { status: 403 }), 403],
		[async () => Promise.reject(new Error('offline')), 504]
	];
	for (const [fetchFn, status] of failures) {
		const { module, run } = moduleWanting(LINK);
		expect(await new PocketFeeds(module, null, fetchFn).withFeeds(run, () => undefined)).toEqual([
			status
		]);
	}
	const { module, run } = moduleWanting('file:///etc/passwd');
	const fetchFn = vi.fn();
	expect(await new PocketFeeds(module, null, fetchFn).withFeeds(run, () => undefined)).toEqual([
		400
	]);
	expect(fetchFn).not.toHaveBeenCalled();
});

it('stops reading a feed that is far too large', async () => {
	const chunk = new Uint8Array(8 * 1024 * 1024);
	let sent = 0;
	const endless = () =>
		new Response(
			new ReadableStream<Uint8Array>({
				pull(controller) {
					sent += chunk.length;
					controller.enqueue(chunk);
				}
			})
		);
	const { module, run } = moduleWanting(LINK);
	const feeds = new PocketFeeds(module, null, async () => endless());

	expect(await feeds.withFeeds(run, () => undefined)).toEqual([502]);
	expect(sent).toBeLessThan(MAX_FEED_BYTES * 2);
});

it("sends only the relay's links to the configured relay", () => {
	const { module } = moduleWanting();
	const feeds = new PocketFeeds(module, 'http://localhost:9000/relay/');
	expect(feeds.resolve(RELAY_LINK)).toBe('http://localhost:9000/relay/v1/feeds/mta/alerts');
	expect(feeds.resolve(LINK)).toBe(LINK);
	const lookalike = 'https://evil.example/v1/feeds/mta/alerts';
	expect(feeds.resolve(lookalike)).toBe(lookalike);
	expect(feeds.resolve('nonsense')).toBeNull();
	expect(new PocketFeeds(module, null).resolve(RELAY_LINK)).toBe(RELAY_LINK);
});
