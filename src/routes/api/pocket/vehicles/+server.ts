import { json } from '@sveltejs/kit';
import { regionVehicles } from '$lib/server/pocket/network';
import { regionRequest } from '$lib/server/pocket/request';
import type { RequestHandler } from './$types';

/**
 * Where every vehicle in a region (`?region=`) is now, for drawing them all
 * at once. `{ vehicles: null }` for a region with too many routes to draw.
 */
export const GET: RequestHandler = async ({ url }) => {
	const { regionId } = await regionRequest(url);
	return json(
		{ vehicles: await regionVehicles(regionId) },
		{ headers: { 'Cache-Control': 'public, max-age=5' } }
	);
};
