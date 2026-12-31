/**
 * OneBusAway Pocket regions on the server: the manifest of published
 * regions, their bundles (downloaded when first asked for and kept in the
 * module's memory), and calls into the module for one region.
 *
 * Everything is fetched from the bucket the deployment names
 * (`PUBLIC_POCKET_BUCKET_URL`): `manifest.json`, then `bundles/…` and
 * `walks/…` by the paths the manifest gives.
 */
import { webcrypto } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip as gunzipWithCallback } from 'node:zlib';
import { readProblems, type FeedProblem } from '$lib/pocket/feedProblems';
import type {
	PocketBounds,
	PocketCredit,
	PocketRegion,
	PocketRegionSummary,
	PocketState
} from '$lib/pocket/types';
import { httpUrlOrNull } from '$lib/urls';
import { contextLanguages } from './context';
import { PocketFeeds } from './feeds';
import { PocketError, PocketModule, PocketTrap } from 'onebusaway-pocket-wasm';

const gunzip = promisify(gunzipWithCallback);

/** How long a manifest is used before it is fetched again (in the background). */
const MANIFEST_FRESH_MS = 5 * 60_000;
/** After a failed manifest fetch, how long before the next try. */
const MANIFEST_RETRY_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
/**
 * How long what the relay said of a region's feeds is used. Short: it speaks
 * only of live feeds that riders have just asked for, so a rider at another
 * agency's stop can bring out another problem.
 */
const PROBLEMS_FRESH_MS = 10_000;
/** The stop's arrivals are already on the page, so this can be left out. */
const PROBLEMS_TIMEOUT_MS = 5_000;
/** A replaced bundle stays open this long, for calls already using it. */
const CLOSE_REPLACED_AFTER_MS = 60_000;
/** After a region's newer bundle wouldn't load, how long the open one answers before the next try. */
const BUNDLE_RETRY_MS = 30_000;
/** The same with no bundle of the region open, when riders are refused meanwhile: sooner. */
const FIRST_BUNDLE_RETRY_MS = 5_000;
/**
 * The module's methods that are about Service Alerts alone: with nothing else
 * to answer with, they wait for the whole of them.
 */
const ALERTS_METHODS: ReadonlySet<string> = new Set(['alerts', 'alerts_for_route']);
/**
 * Bundles and walk files kept open at once, by their files' sizes. The whole
 * country's bundles are about 175 MB.
 */
export const DEFAULT_MAX_BUNDLE_BYTES = 1024 * 1024 * 1024;

/** A file the manifest names: a bundle or a walk file. */
interface PublishedFile {
	url: string;
	sha256: string;
	size: number;
}

/** One region of the manifest, as the module reads it (`PublishedRegion`). */
interface PublishedRegion extends PublishedFile {
	id: string;
	name: string;
	bounds: { min_lat: number; min_lon: number; max_lat: number; max_lon: number } | null;
	center: { lat: number; lon: number } | null;
	feeds: { key: string; name: string }[];
	walk: PublishedFile | null;
}

type AvailableRegions =
	| { Regions: { regions: PublishedRegion[] } }
	| { UpdateApp: { required_version: string | null; message: string | null } };

/** The module's `BundleAgency`: one feed of a bundle. */
export interface BundleFeed {
	key: string;
	name: string;
	timezone: string;
	trip_updates_url: string | null;
	vehicle_positions_url: string | null;
	alerts_url: string | null;
	header_names: string[];
}

/** The module's `BundleInfo`. */
export interface BundleInfo {
	first_service_date: number | null;
	last_service_date: number | null;
	agencies: BundleFeed[];
	stop_count: number;
	route_count: number;
	trip_count: number;
	bytes: number;
	region_id: string | null;
	built_at: number | null;
}

/** A region whose bundle is open in the module. */
export interface LoadedRegion extends PocketRegion {
	/** Names the bundle in calls to the module. Don't keep it: use {@link Pocket.call}. */
	handle: number;
	sha256: string;
	info: BundleInfo;
}

interface Loaded {
	region: LoadedRegion;
	size: number;
	usedAt: number;
	/** Calls waiting on feeds between two passes: not evicted meanwhile. */
	pins: number;
	/** Its feeds' Service Alerts links: arrivals don't wait long for these. */
	alertsLinks: ReadonlySet<string>;
	walk: { sha256: string; handle: number; size: number } | null;
	/** The walk file on its way, so requests at once share one download. */
	walkLoading: Promise<number | null> | null;
	/** The walk file that wouldn't load, and when. */
	walkUnloadable: { sha256: string; at: number } | null;
}

interface Manifest {
	fetchedAt: number;
	etag: string | null;
	json: string;
	regions: Map<string, PublishedRegion>;
	summaries: PocketRegionSummary[];
	/** Whose data must be credited, by region. */
	credits: Map<unknown, PocketCredit[]>;
	/** Each file's path under the bucket, by its hash. */
	paths: Map<string, string>;
}

export interface PocketOptions {
	/** Where `manifest.json` is, e.g. `https://regions.pocket.onebusaway.org/prod/`. */
	bucketUrl: string;
	/** The real-time relay, e.g. `https://relay.pocket.onebusaway.org`. */
	relayUrl: string | null;
	/** The compiled module (`PocketModule.compile`). */
	compiled: WebAssembly.Module;
	fetch?: typeof fetch;
	maxBundleBytes?: number;
}

export class PocketUnavailable extends Error {
	constructor(message: string, options?: ErrorOptions) {
		super(message, options);
		this.name = 'PocketUnavailable';
	}
}

export class Pocket {
	#bucketUrl: URL;
	#relayUrl: string | null;
	#compiled: WebAssembly.Module;
	#fetch: typeof fetch;
	#maxBundleBytes: number;

	#module: PocketModule;
	#feeds: PocketFeeds;
	#manifest: Manifest | null = null;
	#manifestRefresh: Promise<void> | null = null;
	#manifestFailedAt = 0;
	#loaded = new Map<string, Loaded>();
	#loading = new Map<string, Promise<Loaded>>();
	/** The bundle of a region that wouldn't load, when and why, by region. */
	#unloadable = new Map<string, { sha256: string; at: number; error: unknown }>();

	/** What the relay said of each region's feeds, and when it was asked. */
	#problems = new Map<string, { askedAt: number; answer: Promise<FeedProblem[]> }>();

	constructor(options: PocketOptions) {
		// A base URL: `manifest.json` and the manifest's paths are under it.
		this.#bucketUrl = new URL(options.bucketUrl.replace(/\/*$/, '/'));
		this.#relayUrl = options.relayUrl?.replace(/\/+$/, '') ?? null;
		this.#compiled = options.compiled;
		this.#fetch = options.fetch ?? fetch;
		this.#maxBundleBytes = options.maxBundleBytes ?? DEFAULT_MAX_BUNDLE_BYTES;
		this.#module = new PocketModule(this.#compiled);
		this.#feeds = new PocketFeeds(this.#module, this.#relayUrl, this.#fetch);
	}

	// The manifest.

	/** Every published region, by ID. */
	async regions(): Promise<PocketRegionSummary[]> {
		return (await this.#ensureManifest()).summaries;
	}

	async summary(regionId: string): Promise<PocketRegionSummary | null> {
		const manifest = await this.#ensureManifest();
		return manifest.summaries.find((region) => region.id === regionId) ?? null;
	}

	/**
	 * The regions whose area holds the point, nearest first. Areas overlap (a
	 * small city's region can lie inside a large one's rectangle), so "nearest"
	 * is by each region's `center`, a stop in its densest part: a point in
	 * downtown Portland is nearer Portland's center than Corvallis's, though
	 * both regions' rectangles hold it.
	 */
	async regionsAt(lat: number, lng: number): Promise<PocketRegionSummary[]> {
		const manifest = await this.#ensureManifest();
		const found = this.#running().call<PublishedRegion[]>('manifest.regions_at', { lat, lon: lng });
		const scale = Math.cos((lat * Math.PI) / 180);
		return found
			.flatMap((region) => manifest.summaries.find((s) => s.id === region.id) ?? [])
			.map((region) => ({
				region,
				distance: Math.hypot(lat - region.center.lat, (lng - region.center.lng) * scale)
			}))
			.sort((a, b) => a.distance - b.distance)
			.map(({ region }) => region);
	}

	/** The regions whose area overlaps `bounds`, those nearest its middle first. */
	async regionsIn(bounds: PocketBounds): Promise<PocketRegionSummary[]> {
		const manifest = await this.#ensureManifest();
		const lat = (bounds.north + bounds.south) / 2;
		const lng = (bounds.east + bounds.west) / 2;
		return manifest.summaries
			.filter(
				(region) =>
					region.bounds.south <= bounds.north &&
					region.bounds.north >= bounds.south &&
					region.bounds.west <= bounds.east &&
					region.bounds.east >= bounds.west
			)
			.map((region) => ({ region, distance: distanceToBounds(lat, lng, region) }))
			.sort((a, b) => a.distance - b.distance)
			.map(({ region }) => region);
	}

	// Bundles.

	/** The region `regionId` with its bundle open, or null if none is published. */
	async region(regionId: string): Promise<LoadedRegion | null> {
		const loaded = await this.#load(regionId);
		return loaded?.region ?? null;
	}

	/**
	 * Calls the module's `method` for a region's bundle (the crate's notes
	 * list each method's arguments; `h` is filled in here).
	 *
	 * @throws {PocketError} `UnknownRegion` when no such region is published
	 */
	async call<T = unknown>(
		regionId: string,
		method: string,
		args: Record<string, unknown> = {}
	): Promise<T> {
		return this.#retryingOnce(async () => {
			const loaded = await this.#require(regionId);
			return this.#module.call<T>(method, { ...args, h: loaded.region.handle });
		});
	}

	/**
	 * {@link call} for a method that uses real-time feeds (arrivals, trip
	 * details, vehicles, alerts): the feeds it wants are fetched first. Only a
	 * method about alerts alone waits long for Service Alerts.
	 */
	async callLive<T = unknown>(
		regionId: string,
		method: string,
		args: Record<string, unknown> = {}
	): Promise<T> {
		return this.#retryingOnce(async () => {
			const loaded = await this.#require(regionId);
			const module = this.#module;
			const h = loaded.region.handle;
			const languages = contextLanguages();
			loaded.pins++;
			try {
				return await this.#feeds.withFeeds(
					() => {
						// The bundle is shared by every rider, so its alerts' language
						// is set in the same breath as each read.
						module.call('set_languages', { h, languages });
						return module.call<T>(method, { ...args, h });
					},
					(links) => module.call('forget_realtime', { h, links }),
					loaded,
					ALERTS_METHODS.has(method) ? undefined : loaded.alertsLinks
				);
			} finally {
				loaded.pins--;
			}
		});
	}

	/**
	 * The handle of the region's walk file (its walking network, for the trip
	 * planner's `walk` argument), or null when it has none. While a newer file
	 * won't load, the one that is open answers.
	 */
	async walk(regionId: string): Promise<number | null> {
		const loaded = await this.#require(regionId);
		const published = this.#manifest?.regions.get(regionId)?.walk;
		if (!published) return null;
		if (loaded.walk?.sha256 === published.sha256) return loaded.walk.handle;
		// One that wouldn't load a moment ago isn't downloaded again for every trip.
		const failed = loaded.walkUnloadable;
		if (failed?.sha256 === published.sha256 && Date.now() - failed.at < BUNDLE_RETRY_MS) {
			return loaded.walk?.handle ?? null;
		}
		loaded.walkLoading ??= this.#openWalk(loaded, published).finally(() => {
			loaded.walkLoading = null;
		});
		return loaded.walkLoading;
	}

	async #openWalk(loaded: Loaded, published: PublishedFile): Promise<number | null> {
		const module = this.#module;
		// Not evicted meanwhile: closing the region closes its walk file with it.
		loaded.pins++;
		try {
			const bytes = await this.#download(published);
			const replaced = loaded.walk;
			const handle = module.open(bytes, 'walk');
			loaded.walk = { sha256: published.sha256, handle, size: bytes.length };
			if (replaced) module.call('close', { h: replaced.handle });
			// A walk file takes room as a bundle does.
			if (this.#loaded.get(loaded.region.id) === loaded) this.#evict(loaded.region.id);
			return handle;
		} catch (error) {
			console.error(`[pocket] couldn't load the walk file of ${loaded.region.id}:`, error);
			// A module that stopped says nothing of the file, and has nothing
			// open: the new one opens it again.
			if (error instanceof PocketTrap) return null;
			loaded.walkUnloadable = { sha256: published.sha256, at: Date.now() };
			// Trips are still planned: on the older file when one is open, else
			// with straight-line walks.
			return loaded.walk?.handle ?? null;
		} finally {
			loaded.pins--;
		}
	}

	/**
	 * What is wrong with the region's schedules and real-time feeds, as the
	 * relay tells it. None when the relay can't say: never rejects for that.
	 * Ask after a rider's real-time feeds are fetched, not before.
	 */
	async problems(regionId: string): Promise<FeedProblem[]> {
		if (!this.#relayUrl || !(await this.summary(regionId))) return [];
		const last = this.#problems.get(regionId);
		if (last && Date.now() - last.askedAt < PROBLEMS_FRESH_MS) return last.answer;
		const answer = this.#askProblems(this.#relayUrl, regionId);
		this.#problems.set(regionId, { askedAt: Date.now(), answer });
		return answer;
	}

	async #askProblems(relayUrl: string, regionId: string): Promise<FeedProblem[]> {
		try {
			const response = await this.#fetch(`${relayUrl}/v1/regions/${regionId}/problems`, {
				signal: AbortSignal.timeout(PROBLEMS_TIMEOUT_MS)
			});
			return response.ok ? readProblems(await response.json()) : [];
		} catch {
			return [];
		}
	}

	/** The module, started again if it had stopped. */
	#running(): PocketModule {
		if (this.#module.dead) this.#restart();
		return this.#module;
	}

	async #require(regionId: string): Promise<Loaded> {
		const loaded = await this.#load(regionId);
		if (!loaded) {
			throw new PocketError('UnknownRegion', `No region ${regionId} is published.`);
		}
		loaded.usedAt = Date.now();
		return loaded;
	}

	/** Runs `run`; if the module stopped, starts a new one and runs it once more. */
	async #retryingOnce<T>(run: () => Promise<T>): Promise<T> {
		try {
			return await run();
		} catch (error) {
			if (!(error instanceof PocketTrap)) throw error;
			console.error('[pocket] the module stopped; starting it again:', error);
			// Unless another call already has: a call that was waiting on feeds
			// when the module stopped finds out only now, and starting once more
			// would close every bundle opened since.
			if (this.#module.dead) this.#restart();
			return run();
		}
	}

	/** A new module, with nothing open: bundles load again as they are asked for. */
	#restart(): void {
		this.#module = new PocketModule(this.#compiled);
		this.#feeds = new PocketFeeds(this.#module, this.#relayUrl, this.#fetch);
		this.#loaded.clear();
		this.#loading.clear();
		if (this.#manifest) {
			this.#module.call('manifest.parse', { json: this.#manifest.json });
		}
	}

	async #load(regionId: string): Promise<Loaded | null> {
		const manifest = await this.#ensureManifest();
		if (this.#module.dead) this.#restart();
		const published = manifest.regions.get(regionId);
		if (!published) return null;

		const current = this.#loaded.get(regionId);
		if (current && current.region.sha256 === published.sha256) {
			return current;
		}
		// A bundle that wouldn't load a moment ago isn't downloaded again for
		// every request: the open one answers, or with none open the same
		// refusal does.
		const failed = this.#unloadable.get(regionId);
		const retryAfter = current ? BUNDLE_RETRY_MS : FIRST_BUNDLE_RETRY_MS;
		if (failed?.sha256 === published.sha256 && Date.now() - failed.at < retryAfter) {
			if (current) return current;
			throw failed.error;
		}
		let pending = this.#loading.get(regionId);
		if (!pending) {
			pending = this.#open(published, manifest)
				.then((loaded) => {
					const replaced = this.#loaded.get(regionId);
					this.#loaded.set(regionId, loaded);
					this.#unloadable.delete(regionId);
					if (replaced) this.#closeLater(replaced);
					this.#evict(regionId);
					return loaded;
				})
				.catch((error) => {
					// Noted for the bundle that was tried, which a newer manifest may
					// no longer name. A module that stopped says nothing of the
					// bundle: the new one opens it again.
					if (!(error instanceof PocketTrap)) {
						this.#unloadable.set(regionId, { sha256: published.sha256, at: Date.now(), error });
					}
					throw error;
				})
				.finally(() => this.#loading.delete(regionId));
			this.#loading.set(regionId, pending);
		}
		try {
			return await pending;
		} catch (error) {
			// A newer bundle that won't load: keep serving the one that is open,
			// unless it was closed meanwhile to make room for another region.
			if (current && this.#loaded.get(regionId) === current) {
				console.error(`[pocket] couldn't load the new bundle of ${regionId}:`, error);
				return current;
			}
			throw error;
		}
	}

	async #open(published: PublishedRegion, manifest: Manifest): Promise<Loaded> {
		const summary = manifest.summaries.find((region) => region.id === published.id);
		if (!summary) {
			throw new PocketUnavailable(`The region ${published.id} has no area in the manifest.`);
		}
		const bytes = await this.#download(published);
		const module = this.#module;
		const handle = module.open(bytes);
		const info = module.call<BundleInfo>('info', { h: handle });
		const credits = () => this.#manifest?.credits.get(published.id) ?? [];
		return {
			region: {
				...summary,
				timezone: commonTimezone(info),
				// Read each time: a newer manifest can change them without a new bundle.
				get credits() {
					return credits();
				},
				handle,
				sha256: published.sha256,
				info
			},
			size: bytes.length,
			usedAt: Date.now(),
			pins: 0,
			alertsLinks: alertsLinksOf(info),
			walk: null,
			walkLoading: null,
			walkUnloadable: null
		};
	}

	/**
	 * Downloads a file the manifest names and checks it is the one it names.
	 * Unpacking and hashing run off the main thread: a file is megabytes, and
	 * other riders' requests go on meanwhile.
	 */
	async #download(file: PublishedFile): Promise<Uint8Array> {
		const path = this.#manifest?.paths.get(file.sha256);
		const url = path ? new URL(path, this.#bucketUrl) : new URL(file.url);
		let response: Response;
		try {
			response = await this.#fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
		} catch (error) {
			throw new PocketUnavailable(`Couldn't download ${url.href}`, { cause: error });
		}
		if (!response.ok) {
			throw new PocketUnavailable(`${url.href} answered ${response.status}`);
		}
		let bytes = new Uint8Array(await response.arrayBuffer());
		// Stored gzip compressed. `fetch` undoes that when the server says so
		// (`Content-Encoding`); a server that doesn't say leaves it to us.
		if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
			bytes = new Uint8Array(await gunzip(bytes, { maxOutputLength: file.size + 1 }));
		}
		if (bytes.length !== file.size) {
			throw new PocketUnavailable(`${url.href} is ${bytes.length} bytes, not ${file.size}`);
		}
		const digest = await webcrypto.subtle.digest('SHA-256', bytes);
		const sha256 = Buffer.from(digest).toString('hex');
		if (sha256 !== file.sha256) {
			throw new PocketUnavailable(`${url.href} isn't the file the manifest names`);
		}
		return bytes;
	}

	#loadedBytes(): number {
		let total = 0;
		for (const loaded of this.#loaded.values()) total += sizeOf(loaded);
		return total;
	}

	/**
	 * Closes the bundles used longest ago, each with its walk file, until what
	 * is open fits, sparing `keep`.
	 */
	#evict(keep: string): void {
		const byAge = [...this.#loaded.entries()].sort((a, b) => a[1].usedAt - b[1].usedAt);
		let total = this.#loadedBytes();
		for (const [regionId, loaded] of byAge) {
			if (total <= this.#maxBundleBytes) break;
			if (regionId === keep || loaded.pins > 0) continue;
			this.#loaded.delete(regionId);
			this.#close(loaded);
			total -= sizeOf(loaded);
		}
	}

	#closeLater(loaded: Loaded): void {
		const module = this.#module;
		const timer = setTimeout(() => {
			if (this.#module === module) this.#close(loaded);
		}, CLOSE_REPLACED_AFTER_MS);
		timer.unref?.();
	}

	#close(loaded: Loaded): void {
		try {
			this.#module.call('close', { h: loaded.region.handle });
			if (loaded.walk) this.#module.call('close', { h: loaded.walk.handle });
		} catch (error) {
			console.error('[pocket] closing a bundle failed:', error);
		}
	}

	// Fetching the manifest.

	async #ensureManifest(): Promise<Manifest> {
		const now = Date.now();
		const stale = !this.#manifest || now - this.#manifest.fetchedAt > MANIFEST_FRESH_MS;
		const mayTry = now - this.#manifestFailedAt > MANIFEST_RETRY_MS;
		if (stale && mayTry && !this.#manifestRefresh) {
			this.#manifestRefresh = this.#fetchManifest()
				.catch((error) => {
					this.#manifestFailedAt = Date.now();
					console.error('[pocket] fetching the manifest failed:', error);
				})
				.finally(() => {
					this.#manifestRefresh = null;
				});
		}
		// The first one is waited for; later ones replace it when they arrive.
		if (!this.#manifest && this.#manifestRefresh) {
			await this.#manifestRefresh;
		}
		if (!this.#manifest) {
			throw new PocketUnavailable("The list of regions couldn't be fetched.");
		}
		return this.#manifest;
	}

	async #fetchManifest(): Promise<void> {
		const url = new URL('manifest.json', this.#bucketUrl);
		const headers: Record<string, string> = { Accept: 'application/json' };
		if (this.#manifest?.etag) headers['If-None-Match'] = this.#manifest.etag;
		const response = await this.#fetch(url, {
			headers,
			signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
		});
		if (response.status === 304 && this.#manifest) {
			this.#manifest.fetchedAt = Date.now();
			return;
		}
		if (!response.ok) {
			throw new PocketUnavailable(`${url.href} answered ${response.status}`);
		}
		const json = await response.text();
		if (this.#module.dead) this.#restart();
		// The module reads it as the phone apps do: each region once, in the
		// newest bundle format it reads, without entries it can't use.
		const available = this.#module.call<AvailableRegions>('manifest.parse', { json });
		if (!('Regions' in available)) {
			// The module keeps the manifest it read last, and finds regions by
			// place in it: give it back the one still in use here.
			if (this.#manifest) {
				this.#module.call('manifest.parse', { json: this.#manifest.json });
			}
			throw new PocketUnavailable(
				'The manifest is newer than this version of Wayfinder reads. Update onebusaway-pocket-wasm.'
			);
		}
		const regions = new Map(available.Regions.regions.map((region) => [region.id, region]));
		const entries = entriesOf(json);
		const places = placesOf(entries);
		this.#manifest = {
			fetchedAt: Date.now(),
			etag: response.headers.get('etag'),
			json,
			regions,
			summaries: [...regions.values()].flatMap(
				(region) => summaryOf(region, places.get(region.id)) ?? []
			),
			// A region can be listed once per bundle format: only the entry in use counts.
			credits: creditsOf(entries.filter((e) => regions.get(String(e.id))?.sha256 === e.sha256)),
			paths: pathsOf(entries, this.#bucketUrl)
		};
	}
}

/** The room a region takes: its bundle, and its walk file once that is open. */
function sizeOf(loaded: Loaded): number {
	return loaded.size + (loaded.walk?.size ?? 0);
}

/** The regions of the manifest's own JSON, for what the module doesn't pass on. */
function entriesOf(json: string): Record<string, unknown>[] {
	try {
		const { regions } = JSON.parse(json) as { regions?: unknown };
		return Array.isArray(regions) ? regions.filter((r) => r && typeof r === 'object') : [];
	} catch {
		// The module read it, so this doesn't happen; the regions work without.
		return [];
	}
}

/** Each file's path, by hash, when it stays in the bucket. */
function pathsOf(entries: Record<string, unknown>[], bucketUrl: URL): Map<string, string> {
	const paths = new Map<string, string>();
	const note = (file: unknown) => {
		if (!file || typeof file !== 'object') return;
		const { sha256, path } = file as { sha256?: unknown; path?: unknown };
		if (typeof sha256 !== 'string' || typeof path !== 'string') return;
		try {
			const url = new URL(path, bucketUrl);
			if (url.origin === bucketUrl.origin && url.pathname.startsWith(bucketUrl.pathname)) {
				paths.set(sha256, path);
			}
		} catch {
			// Not a path: the absolute URL is used instead.
		}
	};
	for (const entry of entries) {
		note(entry);
		note(entry.walk);
	}
	return paths;
}

/** Where each region is, by its ID, when the manifest says. */
function placesOf(entries: Record<string, unknown>[]): Map<unknown, PocketRegionSummary['place']> {
	const isState = (state: unknown): state is PocketState => {
		const { code, name } = (state ?? {}) as Partial<PocketState>;
		return !!code && typeof code === 'string' && !!name && typeof name === 'string';
	};
	const places = new Map<unknown, PocketRegionSummary['place']>();
	for (const { id, country, states } of entries) {
		if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country)) continue;
		// Each once, or the region would be listed twice in the same state.
		const byCode = new Map<string, PocketState>();
		for (const { code, name } of Array.isArray(states) ? states.filter(isState) : []) {
			if (!byCode.has(code)) byCode.set(code, { code, name });
		}
		places.set(id, { country, states: [...byCode.values()] });
	}
	return places;
}

/** Whose data each region must credit, by the region's ID. */
function creditsOf(entries: Record<string, unknown>[]): Map<unknown, PocketCredit[]> {
	return new Map(
		entries.map(({ id, credits }) => {
			// Each once: they are listed by their IDs.
			const byId = new Map<string, PocketCredit>();
			for (const credit of Array.isArray(credits) ? credits : []) {
				const { id, text, url, feeds, streets } = (credit ?? {}) as Record<string, unknown>;
				if (typeof id !== 'string' || typeof text !== 'string' || !text) continue;
				// One can cover feeds too, and is then for more than the streets.
				const onlyStreets = streets === true && !(Array.isArray(feeds) && feeds.length > 0);
				byId.set(id, { id, text, url: httpUrlOrNull(url), streets: onlyStreets });
			}
			return [id, [...byId.values()]];
		})
	);
}

function summaryOf(
	region: PublishedRegion,
	place: PocketRegionSummary['place']
): PocketRegionSummary | null {
	if (!region.bounds) return null;
	const bounds: PocketBounds = {
		north: region.bounds.max_lat,
		south: region.bounds.min_lat,
		east: region.bounds.max_lon,
		west: region.bounds.min_lon
	};
	return {
		id: region.id,
		name: region.name,
		center: region.center
			? { lat: region.center.lat, lng: region.center.lon }
			: { lat: (bounds.north + bounds.south) / 2, lng: (bounds.east + bounds.west) / 2 },
		bounds,
		agencies: [...new Set(region.feeds.map((feed) => feed.name))],
		...(place && { place })
	};
}

/**
 * The links of a bundle that are Service Alerts feeds and nothing else. A
 * link that is also a feed's arrivals or vehicles isn't one: those are
 * waited for.
 */
function alertsLinksOf(info: BundleInfo): Set<string> {
	const links = new Set(info.agencies.flatMap((feed) => feed.alerts_url ?? []));
	for (const feed of info.agencies) {
		for (const link of [feed.trip_updates_url, feed.vehicle_positions_url]) {
			if (link) links.delete(link);
		}
	}
	return links;
}

/** The timezone most of a bundle's feeds are in. */
function commonTimezone(info: BundleInfo): string {
	const counts = new Map<string, number>();
	for (const feed of info.agencies) {
		counts.set(feed.timezone, (counts.get(feed.timezone) ?? 0) + 1);
	}
	let best = 'UTC';
	let bestCount = 0;
	for (const [timezone, count] of counts) {
		if (count > bestCount) {
			best = timezone;
			bestCount = count;
		}
	}
	return best;
}

/**
 * How far the point is from a region, for ordering: 0 inside its area (then
 * by how far its middle is, scaled to stay under any outside distance).
 */
function distanceToBounds(lat: number, lng: number, region: PocketRegionSummary): number {
	const { north, south, east, west } = region.bounds;
	const dLat = Math.max(south - lat, 0, lat - north);
	const dLng = Math.max(west - lng, 0, lng - east) * Math.cos((lat * Math.PI) / 180);
	const outside = Math.hypot(dLat, dLng);
	if (outside > 0) return 1000 + outside;
	const midLat = (north + south) / 2;
	const midLng = (east + west) / 2;
	return Math.hypot(lat - midLat, (lng - midLng) * Math.cos((lat * Math.PI) / 180));
}
