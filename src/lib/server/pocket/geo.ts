/**
 * Where a visitor probably is, from their request: for choosing the region
 * to open for a visitor who hasn't chosen one. Never exact, and never needed: without it the
 * deployment's default is used, and the rider can move the map or share
 * their location.
 *
 * 1. Location headers a CDN or host in front of Wayfinder adds (Cloudflare's
 *    "Add visitor location headers", Vercel, CloudFront). Nothing leaves the
 *    server.
 * 2. Optionally a lookup service (`PRIVATE_POCKET_GEOIP_URL`), which is sent
 *    the visitor's IP address. Off unless configured.
 */
import type { RequestEvent } from '@sveltejs/kit';

export interface GeoPoint {
	lat: number;
	lng: number;
}

const HEADER_PAIRS: [string, string][] = [
	['cf-iplatitude', 'cf-iplongitude'],
	['x-vercel-ip-latitude', 'x-vercel-ip-longitude'],
	['cloudfront-viewer-latitude', 'cloudfront-viewer-longitude']
];

const LOOKUP_TIMEOUT_MS = 1_500;
const LOOKUP_KEEP_MS = 24 * 60 * 60_000;
/**
 * After the service failed to answer, how long before it is asked about that
 * visitor again. A visitor who hasn't chosen a region is located on each page
 * they load, and a service that is down mustn't hold up every one of them.
 */
const LOOKUP_RETRY_MS = 60_000;
const LOOKUP_KEEP_COUNT = 5_000;

const lookups = new Map<string, { until: number; point: GeoPoint | null }>();

function keepLookup(ip: string, point: GeoPoint | null, keepFor: number): void {
	// Again at the end, so that the oldest answer is the first to go.
	lookups.delete(ip);
	if (lookups.size >= LOOKUP_KEEP_COUNT) {
		lookups.delete(lookups.keys().next().value as string);
	}
	lookups.set(ip, { until: Date.now() + keepFor, point });
}

function point(lat: unknown, lng: unknown): GeoPoint | null {
	if (lat === null || lat === undefined || lat === '') return null;
	if (lng === null || lng === undefined || lng === '') return null;
	const latNumber = Number(lat);
	const lngNumber = Number(lng);
	if (!Number.isFinite(latNumber) || !Number.isFinite(lngNumber)) return null;
	if (Math.abs(latNumber) > 90 || Math.abs(lngNumber) > 180) return null;
	// 0,0 is what services answer when they don't know.
	if (latNumber === 0 && lngNumber === 0) return null;
	return { lat: latNumber, lng: lngNumber };
}

/** The location a CDN's headers give, if any. */
export function pointFromHeaders(headers: Headers): GeoPoint | null {
	for (const [latHeader, lngHeader] of HEADER_PAIRS) {
		const found = point(headers.get(latHeader), headers.get(lngHeader));
		if (found) return found;
	}
	return null;
}

/** An address on this machine or a private network: nothing to look up. */
export function isPrivateAddress(ip: string): boolean {
	const address = ip.replace(/^::ffff:/i, '').toLowerCase();
	if (address === '' || address === 'localhost' || address === '::1' || address === '::') {
		return true;
	}
	if (/^(10\.|127\.|169\.254\.|192\.168\.)/.test(address)) return true;
	const second = /^172\.(\d+)\./.exec(address);
	if (second && Number(second[1]) >= 16 && Number(second[1]) <= 31) return true;
	// Carrier-grade NAT, which some hosts' proxies use.
	const shared = /^100\.(\d+)\./.exec(address);
	if (shared && Number(shared[1]) >= 64 && Number(shared[1]) <= 127) return true;
	// Unique local and link-local IPv6.
	return /^(fc|fd|fe8|fe9|fea|feb)/.test(address) && address.includes(':');
}

/** The location in a lookup service's JSON answer, under the usual names. */
export function pointFromLookup(answer: unknown): GeoPoint | null {
	if (!answer || typeof answer !== 'object') return null;
	const record = answer as Record<string, unknown>;
	const nested = (record.location ?? record.loc) as Record<string, unknown> | string | undefined;
	if (typeof nested === 'string') {
		const [lat, lng] = nested.split(',');
		return point(lat, lng);
	}
	return (
		point(record.latitude, record.longitude) ??
		point(record.lat, record.lon) ??
		point(record.lat, record.lng) ??
		(nested
			? point(nested.latitude ?? nested.lat, nested.longitude ?? nested.lng ?? nested.lon)
			: null)
	);
}

async function lookUp(
	template: string,
	ip: string,
	fetchFn: typeof fetch
): Promise<GeoPoint | null> {
	const known = lookups.get(ip);
	if (known && Date.now() < known.until) {
		return known.point;
	}
	try {
		const response = await fetchFn(template.replaceAll('{ip}', encodeURIComponent(ip)), {
			headers: { Accept: 'application/json' },
			signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS)
		});
		if (response.ok) {
			const found = pointFromLookup(await response.json());
			keepLookup(ip, found, LOOKUP_KEEP_MS);
			return found;
		}
	} catch {
		// Slow, unreachable, or not JSON: as an answer that isn't one, below.
	}
	// A slow or failing service only means the default region, for now.
	keepLookup(ip, null, LOOKUP_RETRY_MS);
	return null;
}

/**
 * Where the request's visitor probably is, or null.
 *
 * @param geoIpUrl The lookup service's address with `{ip}` in it, if one is
 *   configured. For a visitor on this machine or a private network (a
 *   developer), `{ip}` is left empty, which such services read as "whoever
 *   is asking": the server itself.
 */
export async function locateVisitor(
	event: Pick<RequestEvent, 'request' | 'getClientAddress'>,
	geoIpUrl: string | null,
	fetchFn: typeof fetch = fetch
): Promise<GeoPoint | null> {
	const fromHeaders = pointFromHeaders(event.request.headers);
	if (fromHeaders || !geoIpUrl) return fromHeaders;

	let ip = '';
	try {
		ip = event.getClientAddress();
	} catch {
		// Prerendering, or an adapter that can't say.
	}
	return lookUp(geoIpUrl, isPrivateAddress(ip) ? '' : ip, fetchFn);
}
