import { json } from '@sveltejs/kit';
import { networkTag, regionNetwork } from '$lib/server/pocket/network';
import { regionRequest } from '$lib/server/pocket/request';
import type { RequestHandler } from './$types';

/** Whether `If-None-Match` names the tag. Proxies that compress an answer mark its tag weak. */
const isNamed = (etag: string, header: string | null) =>
	(header ?? '').split(',').some((tag) => tag.trim().replace(/^W\//, '') === etag);

/**
 * Every route of a region (`?region=`) with its lines, for drawing them all
 * at once. `{ network: null }` for a region with too many, or with no
 * lines. The answer is the same until the region's bundle changes, which its
 * ETag says.
 */
export const GET: RequestHandler = async ({ url, request }) => {
	const { regionId } = await regionRequest(url);

	// Before the lines are read: whoever has the tag was given them under it.
	const etag = await networkTag(regionId);
	const headers = { ETag: etag ?? '', 'Cache-Control': 'public, max-age=300' };
	const known = request.headers.get('if-none-match');
	const unchanged = () => new Response(null, { status: 304, headers });
	if (etag && isNamed(etag, known)) return unchanged();

	const network = await regionNetwork(regionId);
	if (!network) return json({ network: null }, { headers: { 'Cache-Control': 'no-store' } });
	// Any version will do, but only where there is one.
	if (known?.trim() === '*') return unchanged();
	return json({ network }, { headers });
};
