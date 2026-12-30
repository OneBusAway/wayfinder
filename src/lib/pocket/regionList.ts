import type { PocketRegionSummary, PocketState } from './types';

/** A state's regions, or all of a country's when it is listed without states. */
export interface RegionGroup {
	/** Unique among every country's groups. */
	key: string;
	/** ISO 3166-2, or empty for the regions that don't say. */
	state: string;
	/** Empty in a country listed without states. */
	name: string;
	regions: PocketRegionSummary[];
}

export interface RegionCountry {
	/** ISO 3166-1, or empty for the regions that don't say where they are. */
	code: string;
	name: string;
	/** How many regions it has: fewer than its groups do, as some are in several states. */
	count: number;
	/** Whether its groups are states, and not a single list. */
	hasStates: boolean;
	groups: RegionGroup[];
}

/** What a search found in one state. */
export interface FoundGroup {
	country: RegionCountry;
	group: RegionGroup;
	regions: PocketRegionSummary[];
}

/** Lowercase and without accents, so "san jose" finds "San José". */
function searchable(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
}

/** The first of its states, which it is named for, is where a region is listed at first. */
function homeState(region: PocketRegionSummary): string {
	return region.place?.states[0]?.code ?? '';
}

function groupKey(country: string, state: string): string {
	return `${country}/${state}`;
}

/** The group a region is listed in, of all it may be. */
export function homeGroupKey(region: PocketRegionSummary): string {
	return groupKey(region.place?.country ?? '', homeState(region));
}

/**
 * Regions by country and then state, each by name. A region that crosses state lines is
 * in every state it covers. What doesn't say where it is comes last, as `elsewhere`; when
 * that is all there is, it is a single list, as it was before regions said.
 */
export function groupRegions(
	regions: PocketRegionSummary[],
	{ locale, elsewhere }: { locale?: string | null; elsewhere: string }
): RegionCountry[] {
	const { compare } = new Intl.Collator(locale ?? undefined);
	const countryNames = new Intl.DisplayNames(locale ?? undefined, { type: 'region' });
	const countries = new Map<string, RegionCountry>();
	const groups = new Map<string, RegionGroup>();

	for (const region of regions) {
		const code = region.place?.country ?? '';
		let country = countries.get(code);
		if (!country) {
			const name = code ? (countryNames.of(code) ?? code) : elsewhere;
			country = { code, name, count: 0, hasStates: false, groups: [] };
			countries.set(code, country);
		}
		country.count++;
		const states = region.place?.states ?? [];
		for (const state of states.length > 0 ? states : [{ code: '', name: '' }]) {
			const key = groupKey(code, state.code);
			let group = groups.get(key);
			if (!group) {
				group = { key, state: state.code, name: state.name, regions: [] };
				groups.set(key, group);
				country.groups.push(group);
			}
			group.regions.push(region);
		}
	}

	const lastWhenEmpty = (a: string, b: string) => Number(!a) - Number(!b);
	for (const country of countries.values()) {
		for (const group of country.groups) group.regions.sort((a, b) => compare(a.name, b.name));
		country.groups.sort((a, b) => lastWhenEmpty(a.name, b.name) || compare(a.name, b.name));
		country.hasStates = country.groups.some(({ state }) => state);
		// Beside states, those without one need a name too.
		if (country.hasStates) {
			for (const group of country.groups) group.name ||= elsewhere;
		}
	}
	return [...countries.values()].sort(
		(a, b) => lastWhenEmpty(a.code, b.code) || compare(a.name, b.name)
	);
}

/** What a state goes by after a city's name: `WA`, of `US-WA`. */
function abbreviation(state: string): string {
	return state.split('-')[1] ?? '';
}

/** A region's name under a state's heading, which needn't say that state again. */
export function nameInGroup(region: PocketRegionSummary, group: RegionGroup): string {
	const suffix = `, ${abbreviation(group.state)}`;
	return group.state && region.name.endsWith(suffix)
		? region.name.slice(0, -suffix.length)
		: region.name;
}

/**
 * The regions whose name, state, country or agencies hold every word of the query, by
 * state. Those found by name or place come before those only an agency finds: "san" is San
 * Diego before anywhere served by "Thousand Oaks". A region in several states is only
 * under the one it is named for, unless the query names another or finds it only there.
 */
export function searchRegions(countries: RegionCountry[], query: string): FoundGroup[] {
	// Commas too, as in the headings: "Ontario, Canada".
	const words = searchable(query)
		.split(/[\s,]+/)
		.filter(Boolean);
	if (words.length === 0) return [];
	const wanted = ` ${words.join(' ')} `;
	// A place only from the start of its words, or Arkansas would come before Kansas.
	const holdsAll = (place: string, text = '') => {
		const [inPlace, inText] = [` ${searchable(place)}`, searchable(text)];
		return words.every(
			(word) =>
				inPlace.includes(` ${word}`) ||
				// "Westphalia" is a word of "North Rhine-Westphalia".
				inPlace.includes(`-${word}`) ||
				inText.includes(word)
		);
	};

	/** What finds a state: "Kansas" or "KS". */
	const stateName = (state?: PocketState) =>
		state?.code ? `${state.name} ${abbreviation(state.code)}` : '';
	const placeName = (country: RegionCountry, state?: PocketState) =>
		// With one country, its name would only ever find everything.
		`${stateName(state)} ${country.code && countries.length > 1 ? country.name : ''}`;
	const holdsRegion = (place: string, { name, agencies }: PocketRegionSummary) =>
		holdsAll(place, [name, ...agencies].join('\n'));

	const byName: FoundGroup[] = [];
	const byAgency: FoundGroup[] = [];
	for (const country of countries) {
		for (const group of country.groups) {
			const state = { code: group.state, name: group.name };
			const place = placeName(country, state);
			// By the state alone: a country's name would name every one of its states.
			const isNamed =
				group.state &&
				(holdsAll(stateName(state)) ||
					[group.name, abbreviation(group.state)].some(
						(name) => name && wanted.includes(` ${searchable(name)} `)
					));
			const regions = group.regions.filter(
				(region) =>
					isNamed ||
					homeGroupKey(region) === group.key ||
					!holdsRegion(placeName(country, region.place?.states[0]), region)
			);
			const named = regions.filter((region) => holdsAll(place, region.name));
			const served = regions.filter(
				(region) => !named.includes(region) && holdsRegion(place, region)
			);
			if (named.length + served.length === 0) continue;
			const found = { country, group, regions: [...named, ...served] };
			(named.length > 0 ? byName : byAgency).push(found);
		}
	}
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
