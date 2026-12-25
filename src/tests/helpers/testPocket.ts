import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { vi } from 'vitest';
import { PocketModule } from 'onebusaway-pocket-wasm';
import { Pocket } from '$lib/server/pocket/service';

/**
 * A `Pocket` running the real module on a small region, `test-region`, from
 * a bucket that is only a `fetch` here. The region has one agency (`kcm`,
 * Metro Transit) with a handful of stops and trips; stop `kcm_1000` is place
 * `p1`, and has service on the weekday afternoon of {@link NOW}.
 */

const root = resolve(__dirname, '../../..');

/** Monday, November 30, 2026, 2:00 PM in Los Angeles. */
export const NOW = 1_796_076_000;

export const BUCKET = 'https://bucket.example/prod/';
export const FEEDS = 'https://feeds.example/kcm/';

const compiled = await PocketModule.compile();

export const bundle = new Uint8Array(
	readFileSync(resolve(root, 'src/tests/fixtures/pocket/test-region.boba'))
);
const sha256 = createHash('sha256').update(bundle).digest('hex');

/** A region's entry in the manifest, serving the test bundle. */
export function publishedRegion(id = 'test-region', overrides: Record<string, unknown> = {}) {
	return {
		id,
		name: 'Test Region',
		format: 4,
		url: `${BUCKET}bundles/${id}.boba`,
		path: `bundles/${id}.boba`,
		sha256,
		size: bundle.length,
		download_size: bundle.length,
		published: '2026-11-30T09:00:00Z',
		built: '2026-11-30T09:00:00Z',
		first_service_day: '2026-01-01',
		last_service_day: '2026-12-31',
		bounds: { min_lat: 47.4, min_lon: -122.5, max_lat: 47.9, max_lon: -122.1 },
		center: { lat: 47.6, lon: -122.3 },
		feeds: [{ key: 'kcm', name: 'Metro Transit', static_urls: [] }],
		...overrides
	};
}

type Feeds = Partial<Record<'trip-updates' | 'vehicle-positions' | 'alerts', Uint8Array>>;

export interface TestBucket {
	regions: ReturnType<typeof publishedRegion>[];
	/** What the agency's feeds answer with. One left out answers 404. */
	feeds: Feeds;
	fetch: ReturnType<typeof vi.fn<typeof fetch>>;
	/** How many times an address that starts like this was fetched. */
	count(prefix: string): number;
}

export function testBucket(regions = [publishedRegion()], feeds: Feeds = {}): TestBucket {
	const bucket: TestBucket = {
		regions,
		feeds,
		count: (prefix) =>
			bucket.fetch.mock.calls.filter(([url]) => String(url).startsWith(prefix)).length,
		fetch: vi.fn<typeof fetch>(async (input) => {
			const url = String(input);
			if (url === `${BUCKET}manifest.json`) {
				return new Response(
					JSON.stringify({
						schema: 1,
						generated: '2026-11-30T09:00:00Z',
						regions: bucket.regions
					})
				);
			}
			if (url.startsWith(`${BUCKET}bundles/`)) return new Response(bundle as BodyInit);
			const feed = bucket.feeds[url.slice(FEEDS.length) as keyof Feeds];
			return feed ? new Response(feed as BodyInit) : new Response(null, { status: 404 });
		})
	};
	return bucket;
}

export function testPocket(bucket = testBucket(), maxBundleBytes?: number): Pocket {
	return new Pocket({
		bucketUrl: BUCKET,
		relayUrl: 'https://relay.example',
		compiled,
		fetch: bucket.fetch,
		maxBundleBytes
	});
}

const { transit_realtime: realtime } = GtfsRealtimeBindings;

/** A GTFS-Realtime feed holding `entities`. */
export function feed(...entities: Record<string, unknown>[]): Uint8Array {
	const message = realtime.FeedMessage.fromObject({
		header: { gtfsRealtimeVersion: '2.0', timestamp: NOW },
		entity: entities.map((entity, i) => ({ id: String(i), ...entity }))
	});
	return new Uint8Array(realtime.FeedMessage.encode(message).finish());
}

/** Trip 7-1 running 2 minutes late on bus 4326, now near its second stop. */
export function lateBus(): Feeds {
	return {
		'trip-updates': feed({
			tripUpdate: {
				trip: { tripId: '7-1' },
				vehicle: { id: '4326' },
				stopTimeUpdate: [{ stopSequence: 1, stopId: '2000', departure: { delay: 120 } }]
			}
		}),
		'vehicle-positions': feed({
			vehicle: {
				trip: { tripId: '7-1' },
				vehicle: { id: '4326', label: '4326' },
				position: { latitude: 47.67, longitude: -122.349, bearing: 180 },
				currentStopSequence: 2,
				timestamp: NOW,
				occupancyStatus: 'FEW_SEATS_AVAILABLE'
			}
		})
	};
}
