/**
 * The region the rider is looking at: its name, timezone and place on the map.
 *
 * With one OneBusAway server it is the region the environment describes and
 * never changes. In Pocket mode it starts as the one the server picked for the
 * page and then follows the map.
 *
 * Module state on the server would be shared between visitors, so there the
 * region only ever comes from the request's own page data. The browser seeds
 * `region` below from that same data, so both render the same page.
 *
 * Each tab has its own current region, and says which in every request that
 * has no ID to say it ({@link withRegion}). The cookie is not that: it is the
 * region the rider last chose, for the server to open the next page in.
 */
import { get } from 'svelte/store';
import { browser } from '$app/environment';
import { page } from '$app/stores';
import { env } from '$env/dynamic/public';
import { calcDistanceBetweenTwoPoints } from '$lib/mathUtils';
import { splitId } from './ids';
import { pocketModeEnabled, serverSetting } from './mode';
import {
	POCKET_REGION_COOKIE,
	type PocketBounds,
	type PocketCredit,
	type PocketPageData,
	type PocketRegion,
	type RegionSource
} from './types';

interface Point {
	lat: number;
	lng: number;
}

export interface CurrentRegion {
	readonly pocketMode: boolean;
	/** Null with one OneBusAway server, whose region has no ID. */
	readonly id: string | null;
	readonly name: string;
	/** IANA timezone, or undefined to use the browser's own. */
	readonly timezone: string | undefined;
	readonly center: Point;
	/** Where to open the map: the visitor's surroundings when known, else `center`. */
	readonly start: Point;
	readonly bounds: PocketBounds | null;
	/** Whose data must be credited where it is shown. */
	readonly credits: readonly PocketCredit[];
}

const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

// Browser only; see above.
let region = $state.raw<PocketRegion | null>(null);
let source = $state<RegionSource | null>(null);
/** The page data `region` was last taken from. */
let adopted: PocketPageData | null = null;

// The map moves on its own schedule, and a route, trip or page can finish loading
// long after it was asked for. None of them may undo the region a rider picked
// from the list, even while that is still loading, so each is cancelled separately.
let followRequest: AbortController | null = null;
let switchRequest: AbortController | null = null;
let pickRequest: AbortController | null = null;
let lastFollowed: string | null = null;

function describe(
	currentRegion: () => PocketRegion | null,
	pageData: () => PocketPageData | null
): CurrentRegion {
	const center = () =>
		currentRegion()?.center ?? {
			lat: Number(serverSetting('PUBLIC_OBA_REGION_CENTER_LAT')),
			lng: Number(serverSetting('PUBLIC_OBA_REGION_CENTER_LNG'))
		};
	return {
		get pocketMode() {
			return pocketModeEnabled();
		},
		get id() {
			return currentRegion()?.id ?? null;
		},
		get name() {
			return currentRegion()?.name ?? serverSetting('PUBLIC_OBA_REGION_NAME') ?? '';
		},
		get timezone() {
			return currentRegion()?.timezone ?? (env.PUBLIC_OBA_TIMEZONE || undefined);
		},
		get center() {
			return center();
		},
		get start() {
			const data = pageData();
			const isPageRegion = data?.region.id === currentRegion()?.id;
			return (isPageRegion && data?.start) || center();
		},
		get bounds() {
			return currentRegion()?.bounds ?? null;
		},
		get credits() {
			return currentRegion()?.credits ?? [];
		}
	};
}

const browserRegion = describe(
	() => region,
	() => adopted
);

function pocketPageData(): PocketPageData | null {
	return (get(page)?.data?.pocket as PocketPageData | null | undefined) ?? null;
}

/**
 * The current region, for components. Call it while the component initializes
 * (on the server it reads the request's page data from context); the values it
 * returns are reactive.
 */
export function useCurrentRegion(): CurrentRegion {
	if (!pocketModeEnabled()) return browserRegion;
	if (!browser) {
		const data = pocketPageData();
		return describe(
			() => data?.region ?? null,
			() => data
		);
	}
	if (!region) adoptPageData(pocketPageData());
	return browserRegion;
}

/**
 * Takes the region from newly loaded page data. After the first page only an
 * address that names a region (a stop's page, `?region=`) moves the rider:
 * anything else is the server repeating the cookie, or its own guess.
 */
export function adoptPageData(data: PocketPageData | null | undefined): void {
	if (!browser || !data || data === adopted || !pocketModeEnabled()) return;
	if (region && data.source !== 'url') return;
	adopted = data;
	setCurrentRegion(data.region, data.source);
}

/**
 * Keeps `id` as the region the rider chose, for the server to open the next
 * page in (`start.ts`) and to answer a request that names no region.
 */
function rememberRegion(id: string): void {
	document.cookie = `${POCKET_REGION_COOKIE}=${id}; path=/; max-age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`;
}

/**
 * Makes `next` the current region of this tab. Components refetch when it
 * changes. A region being picked from the list still replaces it on arrival.
 *
 * @param chosenBy How it was chosen. One the rider chose is where the next visit
 *   opens. A guess at where they are is only shown, and what they chose before
 *   stays remembered.
 */
export function setCurrentRegion(next: PocketRegion, chosenBy: RegionSource = 'picked'): void {
	if (!browser) return;
	stopFollowing();
	cancelSwitch();
	if (chosenBy !== 'ip' && chosenBy !== 'default') rememberRegion(next.id);
	region = next;
	source = chosenBy;
}

/**
 * The region a usage event is about, and how the rider came to be in it: the one
 * `scopedId` names, for something opened in a region this tab is still switching
 * to, else the tab's own. Empty with one OneBusAway server.
 */
export function regionProps(scopedId?: string): { region?: string; region_source?: RegionSource } {
	if (!browser || !pocketModeEnabled()) return {};
	const named = splitId(scopedId)?.regionId;
	if (named && named !== region?.id) return { region: named, region_source: 'opened' };
	return region && source ? { region: region.id, region_source: source } : {};
}

/**
 * `url` with this tab's region added to its query (`?region=wa-seattle`), for
 * a request to an API route whose address has no ID to say which region it is
 * about: a search, the list of routes, the region's alert, places for the
 * trip planner. Another tab may be looking at another region, so the cookie
 * can't say. Unchanged with one OneBusAway server.
 */
export function withRegion(url: string): string {
	const id = browser && pocketModeEnabled() ? region?.id : null;
	if (!id) return url;
	return `${url}${url.includes('?') ? '&' : '?'}region=${encodeURIComponent(id)}`;
}

async function fetchRegion(
	params: Record<string, string>,
	signal: AbortSignal
): Promise<PocketRegion | null> {
	const response = await fetch(`/api/pocket/region?${new URLSearchParams(params)}`, { signal });
	if (!response.ok) throw new Error(`Failed to load the region: ${response.status}`);
	const body: { region: PocketRegion | null } = await response.json();
	return body.region;
}

function wrapLongitude(lng: number): number {
	return (((lng % 360) + 540) % 360) - 180;
}

/** The parameters `/api/pocket/region` takes for a point: about 100 m is exact enough. */
function pointParams({ lat, lng }: Point): Record<string, string> {
	return { lat: lat.toFixed(3), lng: wrapLongitude(lng).toFixed(3) };
}

function distanceTo(point: Point, target: Point): number {
	return (
		calcDistanceBetweenTwoPoints(point.lat, wrapLongitude(point.lng), target.lat, target.lng) ??
		Infinity
	);
}

function isInside(point: Point, { bounds }: PocketRegion): boolean {
	const { north, south, east, west } = bounds;
	const lng = wrapLongitude(point.lng);
	return point.lat <= north && point.lat >= south && lng <= east && lng >= west;
}

/**
 * Regions overlap, so near an edge a point is in several. Stay in the current
 * one while the point is in it and nearer its center than the other's; a region
 * a rider picks would otherwise be swapped for its neighbor as the map arrives.
 */
function belongsToCurrent(point: Point, other: PocketRegion): boolean {
	if (!region) return false;
	return (
		isInside(point, region) && distanceTo(point, region.center) <= distanceTo(point, other.center)
	);
}

function moveTo(point: Point, found: PocketRegion | null, chosenBy: RegionSource): void {
	// No region there (open country, the sea): keep the one we have.
	if (!found || found.id === region?.id || belongsToCurrent(point, found)) return;
	setCurrentRegion(found, chosenBy);
}

/**
 * Takes the rider's own location as showing that they are in the region the page opened
 * in by default. Following the map wouldn't: the region doesn't change.
 */
export function confirmRegionAt(lat: number, lng: number): void {
	if (region && source === 'default' && isInside({ lat, lng }, region)) source = 'located';
}

/** Opening something in the current region is choosing it, if it was only a guess. */
function chooseCurrentRegion(): void {
	if (!region) return;
	rememberRegion(region.id);
	source = 'opened';
}

/** Forgets the map's last position, so its region is asked for again. */
export function stopFollowing(): void {
	followRequest?.abort();
	followRequest = null;
	lastFollowed = null;
}

function cancelSwitch(): void {
	switchRequest?.abort();
	switchRequest = null;
}

function cancelPick(): void {
	pickRequest?.abort();
	pickRequest = null;
}

/** Makes the region around the map's center the current one, if it's another. */
export async function followMap(lat: number, lng: number): Promise<void> {
	if (!browser || !pocketModeEnabled()) return;
	const params = pointParams({ lat, lng });
	const key = `${params.lat},${params.lng}`;
	if (key === lastFollowed) return;

	stopFollowing();
	lastFollowed = key;
	const controller = new AbortController();
	followRequest = controller;
	try {
		const found = await fetchRegion(params, controller.signal);
		if (!controller.signal.aborted) moveTo({ lat, lng }, found, 'map');
	} catch (error) {
		if (controller.signal.aborted) return;
		lastFollowed = null;
		console.error('Error finding the region under the map:', error);
	} finally {
		if (followRequest === controller) followRequest = null;
	}
}

async function switchRegion(
	params: Record<string, string>,
	apply: (found: PocketRegion | null) => void
): Promise<void> {
	stopFollowing();
	cancelSwitch();
	const controller = new AbortController();
	switchRequest = controller;
	try {
		const found = await fetchRegion(params, controller.signal);
		if (!controller.signal.aborted) apply(found);
	} catch (error) {
		if (!controller.signal.aborted) throw error;
	} finally {
		if (switchRequest === controller) switchRequest = null;
	}
}

function available(id: string, found: PocketRegion | null): PocketRegion {
	if (!found) throw new Error(`Region ${id} is not available`);
	return found;
}

/**
 * Makes the region the rider picked from the list current. Rejects when it
 * can't be loaded; null when the rider picked or opened something else meanwhile.
 * Until it arrives the region goes on following the map and what is open, which
 * is where the rider still is if it never does.
 */
export async function switchToRegion(id: string): Promise<PocketRegion | null> {
	cancelPick();
	const controller = new AbortController();
	pickRequest = controller;
	try {
		const found = await fetchRegion({ id }, controller.signal);
		if (controller.signal.aborted) return null;
		const chosen = available(id, found);
		setCurrentRegion(chosen);
		return chosen;
	} catch (error) {
		if (controller.signal.aborted) return null;
		throw error;
	} finally {
		if (pickRequest === controller) pickRequest = null;
	}
}

/**
 * Makes the region a stop's or route's ID names current.
 *
 * @param keepPick For what opens only once it has loaded (a route, a stop's
 *   page): a region picked from the list meanwhile is newer, and still arrives.
 */
export async function switchToRegionOf(scopedId: string, { keepPick = false } = {}): Promise<void> {
	if (!browser || !pocketModeEnabled()) return;
	const id = splitId(scopedId)?.regionId;
	if (!id) return;
	if (!keepPick) cancelPick();
	if (id === region?.id) {
		stopFollowing();
		cancelSwitch();
		chooseCurrentRegion();
		return;
	}
	try {
		await switchRegion({ id }, (found) => setCurrentRegion(available(id, found), 'opened'));
	} catch (error) {
		console.error('Error switching region:', error);
	}
}

/**
 * Makes the region around a point, such as where a trip starts, current. A
 * region being picked from the list still replaces it on arrival.
 */
export async function switchToRegionAt(lat: number, lng: number): Promise<void> {
	if (!browser || !pocketModeEnabled()) return;
	const point = { lat, lng };
	try {
		await switchRegion(pointParams(point), (found) => {
			moveTo(point, found, 'opened');
			if (found && region && isInside(point, region)) chooseCurrentRegion();
		});
	} catch (error) {
		console.error('Error switching region:', error);
	}
}

export function resetCurrentRegionForTesting(): void {
	stopFollowing();
	cancelSwitch();
	cancelPick();
	region = null;
	source = null;
	adopted = null;
}
