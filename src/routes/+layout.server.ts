import { error } from '@sveltejs/kit';
import type { PocketPageData } from '$lib/pocket/types';
import { getPocket, pocketConfig } from '$lib/server/pocket';
import { startRegion } from '$lib/server/pocket/start';
import type { LayoutServerLoad } from './$types';

/**
 * In Pocket mode, the region this page opens in (see `$lib/server/pocket/start`).
 * `pocket` is null when Wayfinder is set up for one OneBusAway server.
 */
export const load: LayoutServerLoad = async (event): Promise<{ pocket: PocketPageData | null }> => {
	const config = pocketConfig();
	const pocket = await getPocket();
	if (!config || !pocket) {
		return { pocket: null };
	}
	const start = await startRegion(event, pocket, config);
	if (!start) {
		throw error(503, 'No transit regions are available right now.');
	}
	return { pocket: start };
};
