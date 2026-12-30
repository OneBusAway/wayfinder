import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
	groupRegions,
	loadRegions,
	nameInGroup,
	resetRegionListForTesting,
	searchRegions
} from '$lib/pocket/regionList';
import type { PocketRegionSummary } from '$lib/pocket/types';
import { AMERICAN, EVERETT, SEATTLE, TAMPA, WORLDWIDE } from './fixtures';

const regions = [EVERETT, SEATTLE, TAMPA];
const options = { locale: 'en', elsewhere: 'Elsewhere' };

/** Each country's groups, as `Country/State: names`. */
function outline(list: PocketRegionSummary[], locale = 'en') {
	return groupRegions(list, { ...options, locale }).flatMap((country) =>
		country.groups.map(
			(group) =>
				`${country.name}/${group.name}: ${group.regions.map((r) => nameInGroup(r, group)).join(', ')}`
		)
	);
}

function search(list: PocketRegionSummary[], query: string) {
	return searchRegions(groupRegions(list, options), query).map(
		({ group, regions }) => `${group.name}: ${regions.map(({ id }) => id).join(' ')}`
	);
}

describe('groupRegions', () => {
	test('lists states by name, and a region under every state it covers', () => {
		expect(outline(AMERICAN)).toEqual([
			'United States/Oregon: Bend, Portland',
			'United States/Washington: Portland, OR, Seattle, Yakima'
		]);
		expect(groupRegions(AMERICAN, options)[0].count).toBe(4);
	});

	test('lists countries by their names in the language of the page', () => {
		const names = (locale: string) =>
			groupRegions(WORLDWIDE, { ...options, locale }).map(({ name }) => name);
		expect(names('en')).toEqual(['Canada', 'New Zealand', 'United States']);
		expect(names('es')).toEqual(['Canadá', 'Estados Unidos', 'Nueva Zelanda']);
	});

	test('a country without states is one list', () => {
		expect(outline(WORLDWIDE)[1]).toBe('New Zealand/: Auckland, Wellington');
	});

	test('regions that do not say where they are come last', () => {
		const stateless = { ...EVERETT, place: { country: 'US', states: [] } };
		expect(outline([TAMPA, stateless, ...AMERICAN]).slice(-2)).toEqual([
			'United States/Elsewhere: Everett, WA',
			'Elsewhere/: Tampa Bay'
		]);
		expect(outline(regions)).toEqual(['Elsewhere/: Everett, WA, Seattle, Tampa Bay']);
	});
});

describe('searchRegions', () => {
	test.each([
		['  TAMPA ', [': fl-tampa']],
		['sound transit', [': wa-seattle']],
		['linea azul', [': wa-everett']],
		['Tampá', [': fl-tampa']],
		['transit everett', [': wa-everett']],
		['else', []],
		['nowhere', []]
	])('without places, "%s"', (query, found) => {
		expect(search(regions, query)).toEqual(found);
	});

	test.each([
		// Under the state it is named for alone, unless another is asked for.
		['portland', ['Oregon: or-portland']],
		['portland washington', ['Washington: or-portland']],
		['portland wash', ['Washington: or-portland']],
		['Portland, WA', ['Washington: or-portland']],
		['Ontario, Canada', ['Ontario: ca-toronto']],
		[' , ', []],
		['united states', ['Oregon: or-bend or-portland', 'Washington: wa-seattle wa-yakima']],
		['wash', ['Washington: or-portland wa-seattle wa-yakima']],
		['shington', []],
		['king county', ['Washington: wa-seattle']],
		['auckland', [': nz-auckland']],
		['new zealand', [': nz-auckland nz-wellington']],
		['toronto canada', ['Ontario: ca-toronto']]
	])('with places, "%s"', (query, found) => {
		expect(search(WORLDWIDE, query)).toEqual(found);
	});

	test('a state is found by its abbreviation, as by its name', () => {
		const kansasCity: PocketRegionSummary = {
			...SEATTLE,
			id: 'mo-kansas-city',
			name: 'Kansas City, MO',
			agencies: ['RideKC'],
			place: {
				country: 'US',
				states: [
					{ code: 'US-MO', name: 'Missouri' },
					{ code: 'US-KS', name: 'Kansas' }
				]
			}
		};
		expect(search([kansasCity], 'ks')).toEqual(['Kansas: mo-kansas-city']);
		expect(search([kansasCity], 'Kansas City, KS')).toContain('Kansas: mo-kansas-city');
		expect(search([kansasCity], 'mo')).toEqual(['Missouri: mo-kansas-city']);
		// Even when an agency's name happens to hold its letters.
		const portland = { ...AMERICAN[1], agencies: ['Swan Island Shuttle'] };
		expect(search([portland], 'Portland, WA')[0]).toBe('Washington: or-portland');
	});

	test('a state is found by a word after a hyphen', () => {
		const cologne: PocketRegionSummary = {
			...SEATTLE,
			id: 'de-cologne',
			name: 'Cologne',
			agencies: ['KVB'],
			place: { country: 'DE', states: [{ code: 'DE-NW', name: 'North Rhine-Westphalia' }] }
		};
		expect(search([cologne], 'westphalia')).toEqual(['North Rhine-Westphalia: de-cologne']);
		expect(search([cologne], 'rhine-westphalia')).toEqual(['North Rhine-Westphalia: de-cologne']);
	});

	test('the only country there is finds nothing by its name', () => {
		expect(search(AMERICAN, 'united')).toEqual([]);
	});

	test('names come before agencies, in a state and among them', () => {
		const served = { ...EVERETT, agencies: ['Tampa Express'] };
		expect(search([served, TAMPA], 'tampa')).toEqual([': fl-tampa wa-everett']);
		const bend = { ...AMERICAN[0], agencies: ['Yakima Express'] };
		expect(search([bend, AMERICAN[3]], 'yakima')).toEqual([
			'Washington: wa-yakima',
			'Oregon: or-bend'
		]);
	});
});

describe('loadRegions', () => {
	const fetchMock = vi.fn();
	beforeEach(() => {
		resetRegionListForTesting();
		fetchMock.mockReset();
		vi.stubGlobal('fetch', fetchMock);
	});
	afterEach(() => vi.unstubAllGlobals());

	test('fetches once, and again only after a failure', async () => {
		fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
		await expect(loadRegions()).rejects.toThrow('500');
		fetchMock.mockResolvedValue({ ok: true, json: async () => ({ regions }) });
		expect(await loadRegions()).toEqual(regions);
		await loadRegions();
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});
});
