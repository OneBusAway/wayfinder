/**
 * Real-time feeds (GTFS-Realtime) for the Pocket module.
 *
 * A region bundle names each agency's real-time links: the agency's own
 * server for an open feed, or the Pocket relay for one that needs a key
 * (the relay holds the key). The module can't fetch them itself, so this
 * fetches them and holds them for it:
 *
 * 1. Call the module. A link it wants that isn't held here is a miss.
 * 2. Fetch the misses, hold them, have the module forget that they failed,
 *    and call it again.
 *
 * The call must be safe to repeat: it runs once per pass.
 *
 * Between the two steps the module has the miss noted as a failed fetch, so
 * another call on the same bundle would get an answer without the feed and
 * never ask for it. So each call first has the module forget what the
 * bundle's calls have missed: it then asks for the ones it wants itself, and
 * waits for those and no others.
 *
 * The module keeps a feed for 30 seconds itself (2 minutes for alerts), as
 * the phone apps do, so it asks for each link about that often. A feed held
 * here answers only while it is {@link FRESH_FOR_MS} old; after that it is a
 * miss again and is fetched again.
 *
 * Arrivals are what a rider came for, so a call that can answer without
 * Service Alerts waits only {@link WAIT_FOR_ALERTS_MS} for them, as the phone
 * apps do. The fetch goes on, and what it brings is held for a later call
 * ({@link LATE_FRESH_FOR_MS}).
 */
import type { HeldFeed, PocketModule } from 'onebusaway-pocket-wasm';

/** How long a fetched feed answers the module's requests. */
export const FRESH_FOR_MS = 5_000;
/** How long an agency's server is given to answer. */
export const FETCH_TIMEOUT_MS = 8_000;
/**
 * How long a call that has something else to answer with waits for Service
 * Alerts: the phone apps' `WAIT_FOR_ALERTS`.
 */
export const WAIT_FOR_ALERTS_MS = 3_000;
/**
 * How long a feed answers the module when it came after a call had stopped
 * waiting for it: until the rider's page asks again (every 30 seconds), and
 * the module has it to keep.
 */
export const LATE_FRESH_FOR_MS = 60_000;
/** Feeds are a few megabytes at most; anything far larger isn't one. */
export const MAX_FEED_BYTES = 64 * 1024 * 1024;

/** How many times a call is run while it keeps missing feeds. */
const MAX_PASSES = 3;

const NO_LINKS: ReadonlySet<string> = new Set();

/** The relay's feed addresses: `/v1/feeds/{key}/{kind}`. */
const RELAY_PATH = /^\/v1\/feeds\/[a-z0-9-]+\/(trip-updates|vehicle-positions|alerts)$/;

export class PocketFeeds {
	#module: PocketModule;
	#relayUrl: URL | null;
	/** When each feed the module holds was fetched, by link. */
	#fetchedAt = new Map<string, number>();
	/** The fetches under way, and when each began, by link. */
	#inFlight = new Map<string, { loading: Promise<void>; began: number }>();
	/** The links a call stopped waiting for: what comes of them is held longer. */
	#late = new Set<string>();
	#fetch: typeof fetch;
	/**
	 * The links a bundle's calls missed that it hasn't been told to forget yet,
	 * by what stands for the bundle. The module notes a miss as a fetch that
	 * failed, and keeps that as long as it would have kept the feed: until it
	 * is told to forget it, any call on the bundle is answered without the
	 * feed, and doesn't ask for it.
	 */
	#missed = new WeakMap<object, Set<string>>();

	/**
	 * @param relayUrl The Pocket relay to use. A bundle's relay links are sent
	 *   there, whichever relay the bundle was published for.
	 */
	constructor(module: PocketModule, relayUrl: string | null, fetchFn: typeof fetch = fetch) {
		this.#module = module;
		this.#relayUrl = relayUrl ? new URL(relayUrl) : null;
		this.#fetch = fetchFn;
	}

	/**
	 * Runs `run` (calls into the module that may want real-time feeds), then
	 * fetches what it missed and runs it again. `forget` has the module forget
	 * that those links failed.
	 *
	 * @param bundle What the calls are about (any object that stands for the
	 *   open bundle `forget` speaks to). A call is never answered without a
	 *   feed only because another call on the bundle asked for it first, and
	 *   waits for no feed but the ones it wants.
	 * @param alerts The Service Alerts links the call can answer without: it
	 *   waits for one only until its fetch is {@link WAIT_FOR_ALERTS_MS} old.
	 *   None for a call that is about alerts alone.
	 */
	async withFeeds<T>(
		run: () => T,
		forget: (links: string[]) => void,
		bundle: object = this,
		alerts: ReadonlySet<string> = NO_LINKS
	): Promise<T> {
		this.#expire();
		// Almost always one pass, or two. A third covers a call that only
		// finds out which feed it wants from another feed.
		for (let pass = 1; ; pass++) {
			// What the module has noted as failed because it wasn't here yet,
			// for this call's last pass or for another call on the bundle: once
			// forgotten, this pass asks for the ones it wants, and is given them
			// or misses them itself.
			const missed = this.#missed.get(bundle);
			if (missed?.size) {
				forget([...missed]);
				missed.clear();
			}
			this.#module.clearMisses();
			let result: T;
			let misses: string[];
			try {
				result = run();
			} finally {
				// Even when the call fails: the module has noted them all the same.
				misses = this.#noteMisses(bundle);
			}
			// Out of passes: the bundle's next call has them forgotten before it runs.
			if (misses.length === 0 || pass === MAX_PASSES) {
				return result;
			}
			const came = await Promise.all(
				misses.map((link) =>
					alerts.has(link) ? this.#loadBriefly(link) : this.#load(link).then(() => true)
				)
			);
			// Only alerts that are slow to come are left, and the module would
			// answer the same again: they are forgotten for the bundle's next call.
			if (!came.includes(true)) {
				return result;
			}
		}
	}

	/**
	 * Waits for `link` while its fetch is under {@link WAIT_FOR_ALERTS_MS} old,
	 * whichever call began it: a rider's page makes several calls, and waits
	 * that long once. Answers whether the feed came. When it didn't, the fetch
	 * goes on, and what it brings is held for a later call.
	 */
	async #loadBriefly(link: string): Promise<boolean> {
		const loading = this.#load(link);
		const began = this.#inFlight.get(link)?.began;
		// Held already.
		if (began === undefined) {
			return true;
		}
		const left = began + WAIT_FOR_ALERTS_MS - Date.now();
		if (left > 0) {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const waited = new Promise<void>((resolve) => {
				timer = setTimeout(resolve, left);
			});
			await Promise.race([loading, waited]).finally(() => clearTimeout(timer));
		}
		if (!this.#inFlight.has(link)) {
			return true;
		}
		this.#late.add(link);
		return false;
	}

	/** Notes the links the call just made missed against its bundle, and returns them. */
	#noteMisses(bundle: object): string[] {
		const misses = [...this.#module.misses];
		this.#module.clearMisses();
		if (misses.length > 0) {
			const missed = this.#missed.get(bundle) ?? new Set<string>();
			for (const link of misses) missed.add(link);
			this.#missed.set(bundle, missed);
		}
		return misses;
	}

	/** Stops answering for feeds past their freshness, so the module asks again. */
	#expire(): void {
		const now = Date.now();
		for (const [link, fetchedAt] of this.#fetchedAt) {
			if (now - fetchedAt >= this.#freshFor(link)) {
				this.#module.drop(link);
				this.#fetchedAt.delete(link);
				this.#late.delete(link);
			}
		}
	}

	#freshFor(link: string): number {
		return this.#late.has(link) ? LATE_FRESH_FOR_MS : FRESH_FOR_MS;
	}

	/** Fetches `link` and holds what came, unless a fresh copy is held. */
	#load(link: string): Promise<void> {
		const fetchedAt = this.#fetchedAt.get(link);
		if (fetchedAt !== undefined && Date.now() - fetchedAt < this.#freshFor(link)) {
			return Promise.resolve();
		}
		let loading = this.#inFlight.get(link)?.loading;
		if (!loading) {
			loading = this.#fetchFeed(link)
				.then((feed) => {
					this.#module.hold(link, feed);
					this.#fetchedAt.set(link, Date.now());
				})
				.finally(() => this.#inFlight.delete(link));
			this.#inFlight.set(link, { loading, began: Date.now() });
		}
		return loading;
	}

	/** The address to fetch for a bundle's `link`: the configured relay for a relay link. */
	resolve(link: string): string | null {
		let url: URL;
		try {
			url = new URL(link);
		} catch {
			return null;
		}
		if (url.protocol !== 'https:' && url.protocol !== 'http:') {
			return null;
		}
		if (this.#relayUrl && RELAY_PATH.test(url.pathname) && isRelayHost(url.hostname)) {
			const base = this.#relayUrl.href.replace(/\/+$/, '');
			return `${base}${url.pathname}${url.search}`;
		}
		return url.href;
	}

	/** Never rejects: a feed that can't be fetched is held as a failure. */
	async #fetchFeed(link: string): Promise<HeldFeed> {
		const failed = (status: number): HeldFeed => ({ status, body: new Uint8Array() });
		const address = this.resolve(link);
		if (!address) {
			return failed(400);
		}
		try {
			const response = await this.#fetch(address, {
				headers: { Accept: 'application/x-protobuf, application/octet-stream, */*' },
				signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
			});
			if (!response.ok) {
				return failed(response.status);
			}
			const body = await bodyUpTo(response, MAX_FEED_BYTES);
			return body ? { status: 200, body } : failed(502);
		} catch {
			// Offline, a timeout, a refused connection: the agency's server, to the module.
			return failed(504);
		}
	}
}

/**
 * The response's body, or null when it is more than `limit` bytes. What is
 * past the limit isn't read: a server that sends far too much, or never
 * stops, doesn't get to fill this one's memory.
 */
async function bodyUpTo(response: Response, limit: number): Promise<Uint8Array | null> {
	const reader = response.body?.getReader();
	if (!reader) {
		return new Uint8Array();
	}
	if (Number(response.headers.get('content-length')) > limit) {
		await reader.cancel();
		return null;
	}
	const chunks: Uint8Array[] = [];
	let length = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		length += value.length;
		if (length > limit) {
			await reader.cancel();
			return null;
		}
		chunks.push(value);
	}
	const body = new Uint8Array(length);
	let at = 0;
	for (const chunk of chunks) {
		body.set(chunk, at);
		at += chunk.length;
	}
	return body;
}

/** The Pocket relays' hosts: only links to them are sent to the configured relay. */
function isRelayHost(hostname: string): boolean {
	return (
		/^relay\.pocket(-[a-z0-9]+)?\.onebusaway\.org$/.test(hostname) ||
		/^oba-pocket-relay(-[a-z0-9]+)?\.onrender\.com$/.test(hostname)
	);
}
