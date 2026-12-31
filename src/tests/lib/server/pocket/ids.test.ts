import { expect, it } from 'vitest';
import { feedOf, isRegionId, scopeId, splitId } from '$lib/pocket/ids';

it('scopes IDs to a region and splits them again', () => {
	expect(scopeId('wa-seattle', 'p1040')).toBe('wa-seattle_p1040');
	for (const id of [
		'p1040',
		'kcm_1_100',
		'mt_Year-Round Service 4/20/24 (Weekday)_t_5#?%&~2f',
		'té_北'
	]) {
		const scoped = scopeId('wa-seattle', id);
		expect(scoped).toMatch(/^[A-Za-z0-9_.:@()~-]+$/);
		expect(splitId(scoped)).toEqual({ regionId: 'wa-seattle', id });
	}
});

it("doesn't split what has no region", () => {
	for (const id of [null, undefined, '', '_1', 'wa-seattle_', 'nothing', 'WA_1', 'a.b_1']) {
		expect(splitId(id)).toBeNull();
	}
	expect(isRegionId('../x')).toBe(false);
});

it("reads the agency's key in a route's ID", () => {
	expect(feedOf('wa-seattle_kcm_100')).toBe('kcm');
	expect(feedOf('au-melbourne_au-vic-trams_a_b')).toBe('au-vic-trams');
	expect(feedOf('1')).toBeNull();
});
