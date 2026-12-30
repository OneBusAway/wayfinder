/**
 * The region a page opens in.
 *
 * In order: the region the address names (`?region=`, a stop's ID, or a map
 * link's `?lat=&lng=`), the one the rider last chose (a cookie the browser
 * writes, see `$lib/pocket/currentRegion.svelte`), the one around where the
 * visitor seems to be (see `geo.ts`), and the deployment's default. The last
 * two are guesses, which the browser shows without keeping.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { isRegionId, splitId } from '$lib/pocket/ids';
import {
	POCKET_REGION_COOKIE,
	type PocketPageData,
	type PocketRegion,
	type PocketRegionSource
} from '$lib/pocket/types';
import { parseCoordinates } from '$lib/urlParams.js';
import type { PocketConfig } from './config';
import { locateVisitor } from './geo';
import type { LoadedRegion, Pocket } from './service';

type StartEvent = Pick<RequestEvent, 'url' | 'cookies' | 'params' | 'request' | 'getClientAddress'>;

/** A loaded region without what only the server uses. */
export function publicRegion(region: LoadedRegion): PocketRegion {
	const { id, name, center, bounds, agencies, timezone, credits } = region;
	return { id, name, center, bounds, agencies, timezone, credits };
}

/** The region with the most agencies: where to open when nothing else says. */
async function largestRegionId(pocket: Pocket): Promise<string | null> {
	const regions = await pocket.regions();
	let best: string | null = null;
	let most = -1;
	for (const region of regions) {
		if (region.agencies.length > most) {
			best = region.id;
			most = region.agencies.length;
		}
	}
	return best;
}

export async function startRegion(
	event: StartEvent,
	pocket: Pocket,
	config: PocketConfig,
	fetchFn: typeof fetch = fetch
): Promise<PocketPageData | null> {
	const open = async (
		regionId: string | null | undefined,
		source: PocketRegionSource,
		start: PocketPageData['start'] = null
	): Promise<PocketPageData | null> => {
		if (!regionId || !isRegionId(regionId)) return null;
		try {
			const region = await pocket.region(regionId);
			return region ? { region: publicRegion(region), source, start } : null;
		} catch (error) {
			// A region that won't load isn't a reason to show nothing: try the next.
			console.error(`[pocket] couldn't open ${regionId}:`, error);
			return null;
		}
	};
	const at = async (point: { lat: number; lng: number }, source: PocketRegionSource) => {
		const [here] = await pocket.regionsAt(point.lat, point.lng);
		return open(here?.id, source, point);
	};

	const named = await open(event.url.searchParams.get('region'), 'url');
	if (named) return named;

	// A stop's page (`/stops/wa-seattle_p1040`) is in its stop's region.
	for (const value of Object.values(event.params ?? {})) {
		const fromId = await open(splitId(value)?.regionId, 'url');
		if (fromId) return fromId;
	}

	// A shared map link (`/?lat=…&lng=…`) opens where it points.
	const point = parseCoordinates(event.url.searchParams);
	const linked = point && (await at(point, 'url'));
	if (linked) return linked;

	const remembered = await open(event.cookies.get(POCKET_REGION_COOKIE), 'cookie');
	if (remembered) return remembered;

	const visitor = await locateVisitor(event, config.geoIpUrl, fetchFn);
	if (visitor) {
		const near = await at(visitor, 'ip');
		if (near) return near;
	}

	if (config.defaultCenter) {
		const configured = await at(config.defaultCenter, 'default');
		if (configured) return configured;
	}
	return (
		(await open(config.defaultRegionId, 'default')) ??
		(await open(await largestRegionId(pocket), 'default'))
	);
}
