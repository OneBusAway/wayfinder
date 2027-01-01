import { error, json } from '@sveltejs/kit';
import { isPocketMode } from '$lib/server/pocket/config';
import type { RequestHandler } from './$types';

/** A region's (`?region=`) alerts about whole agencies, as OneBusAway situations. */
export const GET: RequestHandler = async () => {
	if (!isPocketMode()) throw error(404, 'Not in Pocket mode.');
	const { contextAgencyAlerts } = await import('$lib/server/pocket/oba');
	return json({ alerts: await contextAgencyAlerts() });
};
