import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { filterRegions, loadRegions, resetRegionListForTesting } from '$lib/pocket/regionList';
import { EVERETT, SEATTLE, TAMPA } from './fixtures';

const regions = [EVERETT, SEATTLE, TAMPA];

describe('filterRegions', () => {
	test.each([
		['', ['wa-everett', 'wa-seattle', 'fl-tampa']],
		['  TAMPA ', ['fl-tampa']],
		['sound transit', ['wa-seattle']],
		['linea azul', ['wa-everett']],
		['Tampá', ['fl-tampa']],
		['transit everett', ['wa-everett']],
		['nowhere', []]
	])('"%s"', (query, ids) => {
		expect(filterRegions(regions, query).map((region) => region.id)).toEqual(ids);
	});
});

test('names come before agencies', () => {
	const served = { ...EVERETT, agencies: ['Tampa Express'] };
	expect(filterRegions([served, TAMPA], 'tampa')).toEqual([TAMPA, served]);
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
