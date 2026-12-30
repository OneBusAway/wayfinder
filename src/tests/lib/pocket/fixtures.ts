import type {
	PocketPageData,
	PocketRegion,
	PocketRegionSummary,
	PocketState
} from '$lib/pocket/types';

export const POCKET_ENV = {
	// Cleared, as docs/pocket.md says to: the one Wayfinder was built with would count.
	PUBLIC_OBA_SERVER_URL: '',
	PUBLIC_POCKET_BUCKET_URL: 'https://bucket.example.com/',
	PUBLIC_POCKET_RELAY_URL: 'https://relay.example.com'
};

export const SEATTLE: PocketRegion = {
	id: 'wa-seattle',
	name: 'Seattle',
	timezone: 'America/Los_Angeles',
	center: { lat: 47.6, lng: -122.33 },
	bounds: { north: 48.3, south: 46.9, east: -121.7, west: -122.9 },
	agencies: ['King County Metro', 'Sound Transit'],
	credits: []
};

export const TAMPA: PocketRegion = {
	id: 'fl-tampa',
	name: 'Tampa Bay',
	timezone: 'America/New_York',
	center: { lat: 27.77, lng: -82.67 },
	bounds: { north: 28.2, south: 27.7, east: -82.2, west: -82.9 },
	agencies: ['Hillsborough Area Regional Transit'],
	credits: []
};

/** Overlaps Seattle, with its center to the north. */
export const EVERETT: PocketRegion = {
	id: 'wa-everett',
	name: 'Everett, WA',
	timezone: 'America/Los_Angeles',
	center: { lat: 47.98, lng: -122.2 },
	bounds: { north: 48.3, south: 47.5, east: -121.7, west: -122.4 },
	agencies: ['Everett Transit', 'Línea Azul'],
	credits: []
};

const WASHINGTON = { code: 'US-WA', name: 'Washington' };
const OREGON = { code: 'US-OR', name: 'Oregon' };

function placed(
	id: string,
	name: string,
	country: string,
	states: PocketState[],
	agencies: string[] = []
): PocketRegionSummary {
	return { ...SEATTLE, id, name, agencies, place: { country, states } };
}

/** Four regions in two states: Portland is in both, and Seattle is where the rider is. */
export const AMERICAN: PocketRegionSummary[] = [
	placed('or-bend', 'Bend, OR', 'US', [OREGON], ['Cascades East Transit']),
	placed('or-portland', 'Portland, OR', 'US', [OREGON, WASHINGTON], ['TriMet']),
	placed('wa-seattle', 'Seattle', 'US', [WASHINGTON], ['King County Metro', 'Sound Transit']),
	placed('wa-yakima', 'Yakima, WA', 'US', [WASHINGTON], ['Yakima Transit'])
];

/** The same with Canada, and New Zealand, which is listed without states. */
export const WORLDWIDE: PocketRegionSummary[] = [
	...AMERICAN,
	placed('ca-toronto', 'Toronto', 'CA', [{ code: 'CA-ON', name: 'Ontario' }], ['TTC']),
	placed('nz-auckland', 'Auckland', 'NZ', [], ['AT Metro']),
	placed('nz-wellington', 'Wellington', 'NZ', [], ['Metlink'])
];

export function pageData(
	region: PocketRegion,
	source: PocketPageData['source'] = 'cookie',
	start: PocketPageData['start'] = null
): PocketPageData {
	return { region, source, start };
}

export function regionResponse(region: PocketRegion | null) {
	return { ok: true, json: async () => ({ region }) } as Response;
}

export function clearRegionCookie() {
	document.cookie = 'wf_region=; path=/; max-age=0';
}
