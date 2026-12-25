/* eslint-disable no-restricted-syntax */
import { json } from '@sveltejs/kit';
import { isPocketMode } from '$lib/server/pocket/config';
import { getRoutesCache, getCacheState } from '$lib/serverCache.js';

export async function GET() {
	if (isPocketMode()) {
		const { contextRoutes } = await import('$lib/server/pocket/oba');
		return json({ routes: await contextRoutes() });
	}

	const cacheState = getCacheState();
	const cachedRoutes = getRoutesCache();

	if (cachedRoutes) {
		return json({ routes: cachedRoutes });
	} else if (cacheState === 'loading') {
		return json({ error: 'Routes data is loading, please retry' }, { status: 503 });
	} else {
		return json({ error: 'Routes data not available' }, { status: 500 });
	}
}
