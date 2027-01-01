/**
 * OneBusAway Pocket regions, as the browser and the server both see them.
 *
 * In Pocket mode Wayfinder has no OneBusAway server and no single region: it
 * reads prebuilt region bundles (schedules for hundreds of regions) and each
 * agency's own real-time feeds. See docs/pocket.md.
 */

export interface PocketBounds {
	north: number;
	south: number;
	east: number;
	west: number;
}

/** A state, province or territory. */
export interface PocketState {
	/** ISO 3166-2, e.g. `US-WA`. */
	code: string;
	name: string;
}

/** Someone whose data a region has, to name where it is shown. */
export interface PocketCredit {
	id: string;
	/** The words their terms ask for, not to be translated. */
	text: string;
	url: string | null;
	/** Only for the streets that walks are planned on. */
	streets: boolean;
}

/** A region the manifest lists: enough to name it and put it on a map. */
export interface PocketRegionSummary {
	/** Stable ID, e.g. `wa-seattle`. */
	id: string;
	/** Name for people, e.g. `Seattle`. */
	name: string;
	/** Where its pin goes: a stop in its densest group of stops. */
	center: { lat: number; lng: number };
	bounds: PocketBounds;
	/** The agencies it covers, by name. */
	agencies: string[];
	/** Where it is, when the manifest says. */
	place?: {
		/** ISO 3166-1, e.g. `US`. */
		country: string;
		/** The one it is named for first. None in a country listed without them. */
		states: PocketState[];
	};
}

/** A region whose bundle is loaded, so its timezone is known. */
export interface PocketRegion extends PocketRegionSummary {
	/** IANA timezone its times are shown in, e.g. `America/Los_Angeles`. */
	timezone: string;
	/** Whose data must be credited. */
	credits: PocketCredit[];
}

/** How the region a page starts in was chosen. */
export type PocketRegionSource = 'url' | 'cookie' | 'ip' | 'default';

/**
 * How the region a tab is in now was chosen: as its page started, or since then by
 * the rider picking it from the list, opening something in it, moving the map, or
 * sharing their location.
 */
export type RegionSource = PocketRegionSource | 'picked' | 'opened' | 'map' | 'located';

/** What the root layout hands every page in Pocket mode. */
export interface PocketPageData {
	region: PocketRegion;
	source: PocketRegionSource;
	/** Where to open the map, when it is more exact than the region's center. */
	start: { lat: number; lng: number } | null;
}

/**
 * The cookie that remembers the region a rider last chose, to open the next
 * page in. Never a guess at where they are, and not what a tab is looking at now.
 */
export const POCKET_REGION_COOKIE = 'wf_region';
