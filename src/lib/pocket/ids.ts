/**
 * IDs in Pocket mode.
 *
 * A region bundle names its stops, routes and trips on its own (`p1040`,
 * `kcm_100`), and the same ID can turn up in two regions. Wayfinder's pages
 * and API routes carry one ID with no other context, so each ID Wayfinder
 * hands out is prefixed with its region: `wa-seattle_p1040`. Region IDs hold
 * only lowercase letters, digits and `-`, so the first `_` ends the region.
 */

const REGION_ID = /^[a-z0-9-]{1,64}$/;

/**
 * What an ID may hold as it is. Agencies put anything in a trip's ID
 * (`Year-Round Service starting 4/20/24 (Weekday)_t_5858480`), and IDs go
 * in the path of addresses, where a `/` or `?` would end them early.
 */
const NEEDS_ESCAPE = /[^A-Za-z0-9_.:@()-]/gu;
const ESCAPED = /(?:~[0-9a-f]{2})+/g;

export interface ScopedId {
	regionId: string;
	/** The ID as the region's bundle knows it. */
	id: string;
}

export function isRegionId(value: string): boolean {
	return REGION_ID.test(value);
}

function escapeId(id: string): string {
	return id.replace(NEEDS_ESCAPE, (character) =>
		[...new TextEncoder().encode(character)]
			.map((byte) => `~${byte.toString(16).padStart(2, '0')}`)
			.join('')
	);
}

function unescapeId(id: string): string {
	return id.replace(ESCAPED, (escaped) => {
		const bytes = escaped.slice(1).split('~');
		return new TextDecoder().decode(Uint8Array.from(bytes, (byte) => parseInt(byte, 16)));
	});
}

/**
 * `p1040` in `wa-seattle` is `wa-seattle_p1040`. Characters that don't fit
 * in the path of an address are written `~2f`; {@link splitId} undoes it.
 */
export function scopeId(regionId: string, id: string): string {
	return `${regionId}_${escapeId(id)}`;
}

/** The region and bundle ID of `wa-seattle_p1040`, or null for anything else. */
export function splitId(scoped: string | null | undefined): ScopedId | null {
	if (!scoped) return null;
	const at = scoped.indexOf('_');
	if (at <= 0 || at === scoped.length - 1) return null;
	const regionId = scoped.slice(0, at);
	if (!isRegionId(regionId)) return null;
	return { regionId, id: unescapeId(scoped.slice(at + 1)) };
}

/** The agency's key in a route's ID, `kcm` of `wa-seattle_kcm_100`, or null for anything else. */
export function feedOf(scopedRouteId: string): string | null {
	return splitId(scopedRouteId)?.id.split('_', 1)[0] ?? null;
}
