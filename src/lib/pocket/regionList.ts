import type { PocketRegionSummary } from './types';

/** Lowercase and without accents, so "san jose" finds "San José". */
function searchable(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
}

/**
 * The regions whose name or agencies hold every word of the query, those found by
 * name alone first: "san" is San Diego before anywhere served by "Thousand Oaks".
 */
export function filterRegions(
	regions: PocketRegionSummary[],
	query: string
): PocketRegionSummary[] {
	const words = searchable(query).split(/\s+/).filter(Boolean);
	if (words.length === 0) return regions;
	const holdsAll = (text: string) => words.every((word) => searchable(text).includes(word));
	const byName = regions.filter((region) => holdsAll(region.name));
	const byAgency = regions.filter(
		(region) => !byName.includes(region) && holdsAll([region.name, ...region.agencies].join('\n'))
	);
	return [...byName, ...byAgency];
}

let loaded: Promise<PocketRegionSummary[]> | null = null;

/** Every region, by name. Fetched once; a failed fetch is tried again next time. */
export function loadRegions(): Promise<PocketRegionSummary[]> {
	loaded ??= fetchRegions().catch((error) => {
		loaded = null;
		throw error;
	});
	return loaded;
}

async function fetchRegions(): Promise<PocketRegionSummary[]> {
	const response = await fetch('/api/pocket/regions');
	if (!response.ok) throw new Error(`Failed to load regions: ${response.status}`);
	const body: { regions: PocketRegionSummary[] } = await response.json();
	return body.regions;
}

export function resetRegionListForTesting(): void {
	loaded = null;
}
