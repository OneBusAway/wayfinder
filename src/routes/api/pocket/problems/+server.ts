import { json } from '@sveltejs/kit';
import { regionRequest } from '$lib/server/pocket/request';
import type { RequestHandler } from './$types';

/** What is wrong with the feeds of a region (`?region=`), for riders. */
export const GET: RequestHandler = async ({ url }) => {
	const { pocket, regionId } = await regionRequest(url);
	return json({ problems: await pocket.problems(regionId) });
};
