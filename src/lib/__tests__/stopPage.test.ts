import { describe, expect, it } from 'vitest';
import { pickedRouteId, stopPagePath } from '$lib/stopPage';

describe('stopPagePath', () => {
	it.each([
		[{}, '/stops/40_1%202'],
		[{ page: 'schedule' as const }, '/stops/40_1%202/schedule'],
		[{ routeId: '40_A&B' }, '/stops/40_1%202?route=40_A%26B'],
		[{ page: 'schedule' as const, routeId: '1_8' }, '/stops/40_1%202/schedule?route=1_8']
	])('writes %o', (options, expected) => {
		expect(stopPagePath('40_1 2', options)).toBe(expected);
	});
});

describe('pickedRouteId', () => {
	const url = new URL('https://example.com/stops/1_2?route=1_8');

	it("reads a route of the stop's", () => {
		expect(pickedRouteId(url, ['1_7', '1_8'])).toBe('1_8');
	});

	it('ignores a route that does not stop here', () => {
		expect(pickedRouteId(url, ['1_7'])).toBeNull();
		expect(pickedRouteId(url)).toBeNull();
	});

	it('is null without one', () => {
		expect(pickedRouteId(new URL('https://example.com/stops/1_2'), ['1_8'])).toBeNull();
	});
});
