import { error, json } from '@sveltejs/kit';
import { getPocket } from '$lib/server/pocket';
import type { RequestHandler } from './$types';

/** Every published region, by name. */
export const GET: RequestHandler = async () => {
	const pocket = await getPocket();
	if (!pocket) {
		throw error(404, 'Not in Pocket mode.');
	}
	const regions = await pocket.regions();
	return json(
		{ regions: [...regions].sort((a, b) => a.name.localeCompare(b.name)) },
		{ headers: { 'Cache-Control': 'public, max-age=300' } }
	);
};
