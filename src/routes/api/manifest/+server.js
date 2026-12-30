/* eslint-disable no-restricted-syntax */
import { json } from '@sveltejs/kit';
import { env as privateEnv } from '$env/dynamic/private';
import { truncateShortName } from '$lib/manifestUtils.js';
import { siteName } from '$lib/pocket/mode';

/** @type {import('./$types').RequestHandler} */
export async function GET({ url }) {
	const startUrl = url.searchParams.get('start') || '/';
	const name = url.searchParams.get('name') || siteName();

	const shortName = truncateShortName(name);
	const icon192 = privateEnv.PRIVATE_MANIFEST_ICON_192_URL || '/android-chrome-192x192.png';
	const icon512 = privateEnv.PRIVATE_MANIFEST_ICON_512_URL || '/android-chrome-512x512.png';

	const manifest = {
		name,
		short_name: shortName,
		start_url: startUrl,
		display: 'standalone',
		theme_color: '#ffffff',
		background_color: '#ffffff',
		icons: [
			{ src: icon192, sizes: '192x192', type: 'image/png' },
			{ src: icon512, sizes: '512x512', type: 'image/png' }
		]
	};

	return json(manifest, {
		headers: {
			'Content-Type': 'application/manifest+json',
			'Cache-Control': 'public, max-age=3600'
		}
	});
}
