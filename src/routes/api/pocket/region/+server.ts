import { error, json } from '@sveltejs/kit';
import { isRegionId } from '$lib/pocket/ids';
import { getPocket } from '$lib/server/pocket';
import { publicRegion } from '$lib/server/pocket/start';
import { parseCoordinates } from '$lib/urlParams.js';
import type { RequestHandler } from './$types';

/**
 * The region around a point (`?lat=&lng=`: where the map is looking) or by
 * ID (`?id=`), with its timezone. `{ region: null }` where no region is
 * published.
 */
export const GET: RequestHandler = async ({ url }) => {
	const pocket = await getPocket();
	if (!pocket) {
		throw error(404, 'Not in Pocket mode.');
	}

	let regionId = url.searchParams.get('id');
	if (regionId !== null) {
		if (!isRegionId(regionId)) throw error(400, 'Invalid region ID.');
	} else {
		const point = parseCoordinates(url.searchParams);
		if (!point) throw error(400, 'Give lat and lng, or id.');
		const [here] = await pocket.regionsAt(point.lat, point.lng);
		regionId = here?.id ?? null;
	}

	const region = regionId ? await pocket.region(regionId) : null;
	return json({ region: region ? publicRegion(region) : null });
};
