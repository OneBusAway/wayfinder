/** Which address a visitor's usage events are counted under. */
import { isIP } from 'node:net';
import type { Cookies } from '@sveltejs/kit';
import { isPrivateAddress } from '$lib/server/pocket/geo';

/** The address a visitor's events were first counted under this month. */
export const ADDRESS_COOKIE = 'wf_address';

function publicAddress(value: string | null | undefined): string | null {
	const address = (value ?? '').trim().replace(/^::ffff:(?=\d+\.)/i, '');
	return isIP(address) && !isPrivateAddress(address) ? address : null;
}

/**
 * The visitor's address, or '' when it isn't known.
 *
 * `getClientAddress` gives the proxy's unless `ADDRESS_HEADER` is set, so an address on a
 * private network is taken for a proxy's, and the headers proxies add are read instead. A
 * visitor can write those too: good enough to count by, and never to trust.
 */
export function visitorAddress(headers: Headers, getClientAddress: () => string): string {
	let connected: string | null = null;
	try {
		connected = publicAddress(getClientAddress());
	} catch {
		// An adapter that can't say, or an ADDRESS_HEADER this request lacks.
	}
	return (
		connected ??
		publicAddress(headers.get('cf-connecting-ip')) ??
		publicAddress(headers.get('x-forwarded-for')?.split(',')[0]) ??
		''
	);
}

/**
 * The address to give Umami for this visitor: the first one seen this month, kept in a
 * cookie. Umami v3.3 and later hash the address into the visitor's ID, so each change of
 * network would count as another visitor. The ID changes each month (UTC) regardless,
 * which is when the cookie ends.
 */
export function steadyAddress(address: string, cookies: Cookies): string {
	const kept = publicAddress(cookies.get(ADDRESS_COOKIE));
	if (kept) return kept;
	if (address) {
		const now = new Date();
		const expires = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
		cookies.set(ADDRESS_COOKIE, address, { path: '/api/events', expires, sameSite: 'lax' });
	}
	return address;
}
