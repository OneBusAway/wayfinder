import { error, json } from '@sveltejs/kit';
import { isRegionId } from '$lib/pocket/ids';
import { getPocket } from '$lib/server/pocket';
import type { RequestHandler } from './$types';

/** What is wrong with the feeds of a region (`?region=`), for riders. */
export const GET: RequestHandler = async ({ url }) => {
	const pocket = await getPocket();
	if (!pocket) {
		throw error(404, 'Not in Pocket mode.');
	}
	const regionId = url.searchParams.get('region') ?? '';
	if (!isRegionId(regionId)) throw error(400, 'Invalid region ID.');
	return json({ problems: await pocket.problems(regionId) });
};
