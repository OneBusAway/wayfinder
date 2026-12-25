/**
 * The region a request is about, and the languages its rider reads, for code that isn't handed the request.
 *
 * Most API routes say which region they mean in an ID (`wa-seattle_p1040`)
 * or a place on the map. A few don't (the list of routes, a search): for
 * them the browser says which region its tab is looking at, as `?region=`
 * (`withRegion` in `$lib/pocket/currentRegion.svelte`), and `hooks.server.js`
 * puts it here for the length of the request.
 *
 * The cookie is the region the rider last chose. It only stands in when a
 * request names none, as a page's own address mostly doesn't: two tabs can
 * be looking at two regions, and share the one cookie.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestEvent } from '@sveltejs/kit';
import { isRegionId } from '$lib/pocket/ids';
import { POCKET_REGION_COOKIE } from '$lib/pocket/types';

interface PocketContext {
	regionId: string | null;
	languages: string[];
}

/** Read last, so an alert with no text in the rider's languages is shown in English if it can be. */
const FALLBACK_LANGUAGE = 'en';
const MAX_LANGUAGES = 10;

const storage = new AsyncLocalStorage<PocketContext>();

/** The region a request names: `?region=`, else the one the rider last chose (the cookie). */
export function requestedRegionId(event: Pick<RequestEvent, 'url' | 'cookies'>): string | null {
	for (const value of [
		event.url.searchParams.get('region'),
		event.cookies.get(POCKET_REGION_COOKIE)
	]) {
		if (value && isRegionId(value)) return value;
	}
	return null;
}

/** The languages an `Accept-Language` header asks for, most wanted first, then English. */
export function requestedLanguages(header: string | null): string[] {
	const wanted = (header ?? '')
		.split(',')
		.map((entry) => {
			const [tag, ...parameters] = entry.split(';').map((part) => part.trim());
			const quality = parameters.find((parameter) => parameter.startsWith('q='));
			return { tag, quality: quality ? Number(quality.slice(2)) : 1 };
		})
		.filter(({ tag, quality }) => /^[a-z]{2,3}(-[a-z0-9]+)*$/i.test(tag) && quality > 0)
		.sort((a, b) => b.quality - a.quality)
		.map(({ tag }) => tag);
	return [...new Set([...wanted.slice(0, MAX_LANGUAGES), FALLBACK_LANGUAGE])];
}

export function runWithRegion<T>(
	regionId: string | null,
	run: () => T,
	languages: string[] = [FALLBACK_LANGUAGE]
): T {
	return storage.run({ regionId, languages }, run);
}

/** The languages the rider of the request being handled reads, most wanted first. */
export function contextLanguages(): string[] {
	return storage.getStore()?.languages ?? [FALLBACK_LANGUAGE];
}

/** The region of the request being handled, if it named one. */
export function contextRegionId(): string | null {
	return storage.getStore()?.regionId ?? null;
}
