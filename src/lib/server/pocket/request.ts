import { error } from '@sveltejs/kit';
import { isRegionId } from '$lib/pocket/ids';
import { getPocket } from './index';
import type { Pocket } from './service';

/** What a request for something of one region (`?region=`) is about, or the HTTP error for it. */
export async function regionRequest(url: URL): Promise<{ pocket: Pocket; regionId: string }> {
	const pocket = await getPocket();
	if (!pocket) error(404, 'Not in Pocket mode.');
	const regionId = url.searchParams.get('region') ?? '';
	if (!isRegionId(regionId)) error(400, 'Invalid region ID.');
	return { pocket, regionId };
}
