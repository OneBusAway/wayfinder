/* eslint-disable no-restricted-syntax */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockEnv = vi.hoisted(() => ({
	PRIVATE_OBA_AGENCY_FILTER: ''
}));

vi.mock('$env/dynamic/private', () => ({
	get env() {
		return mockEnv;
	}
}));

import {
	getAgencyFilter,
	routeBelongsToAgency,
	filterRoutes,
	filterRouteIds,
	filterStops,
	filterStopRouteIds,
	filterStopReferences,
	filterByRouteId,
	alertBelongsToAgency
} from '$lib/agencyFilter.js';

describe('agencyFilter', () => {
	beforeEach(() => {
		mockEnv.PRIVATE_OBA_AGENCY_FILTER = '';
	});

	describe('getAgencyFilter', () => {
		it('returns null when env var is empty string', () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = '';
			expect(getAgencyFilter()).toBeNull();
		});

		it('returns null when env var is undefined', () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = undefined;
			expect(getAgencyFilter()).toBeNull();
		});

		it('returns Set(["19"]) when env var is "19"', () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = '19';
			const result = getAgencyFilter();
			expect(result).toBeInstanceOf(Set);
			expect(result).toEqual(new Set(['19']));
		});

		it('returns Set(["19", "29"]) when env var is "19,29"', () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = '19,29';
			const result = getAgencyFilter();
			expect(result).toEqual(new Set(['19', '29']));
		});

		it('trims whitespace', () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = ' 19 , 29 ';
			const result = getAgencyFilter();
			expect(result).toEqual(new Set(['19', '29']));
		});

		it('returns null for comma-only or whitespace-only values', () => {
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = ',,,';
			expect(getAgencyFilter()).toBeNull();
			mockEnv.PRIVATE_OBA_AGENCY_FILTER = ' , , ';
			expect(getAgencyFilter()).toBeNull();
		});
	});

	describe('routeBelongsToAgency', () => {
		it('"19_100" with Set(["19"]) returns true', () => {
			expect(routeBelongsToAgency('19_100', new Set(['19']))).toBe(true);
		});

		it('"1_100" with Set(["19"]) returns false', () => {
			expect(routeBelongsToAgency('1_100', new Set(['19']))).toBe(false);
		});

		it('"19_100" with Set(["19", "29"]) returns true', () => {
			expect(routeBelongsToAgency('19_100', new Set(['19', '29']))).toBe(true);
		});

		it('null routeId returns false', () => {
			expect(routeBelongsToAgency(null, new Set(['19']))).toBe(false);
		});

		it('null agencyIds returns false', () => {
			expect(routeBelongsToAgency('19_100', null)).toBe(false);
		});

		it('empty string routeId returns false', () => {
			expect(routeBelongsToAgency('', new Set(['19']))).toBe(false);
		});

		it('routeId without underscore matches against the whole string', () => {
			expect(routeBelongsToAgency('19100', new Set(['19100']))).toBe(true);
			expect(routeBelongsToAgency('19100', new Set(['19']))).toBe(false);
		});
	});

	describe('filterRoutes', () => {
		const routes = [
			{ id: 'r1', agencyId: '19', shortName: '1' },
			{ id: 'r2', agencyId: '29', shortName: '2' },
			{ id: 'r3', agencyId: '19', shortName: '3' }
		];

		it('filters by route.agencyId field', () => {
			const result = filterRoutes(routes, new Set(['19']));
			expect(result).toHaveLength(2);
			expect(result.every((r) => r.agencyId === '19')).toBe(true);
		});

		it('returns all routes when agencyIds is null (passthrough)', () => {
			const result = filterRoutes(routes, null);
			expect(result).toEqual(routes);
		});

		it('returns empty array when no routes match', () => {
			const result = filterRoutes(routes, new Set(['99']));
			expect(result).toEqual([]);
		});

		it('filters by route id prefix when agencyId is missing', () => {
			const routesWithIds = [
				{ id: '19_100', shortName: '1' },
				{ id: '29_200', shortName: '2' },
				{ id: '19_300', shortName: '3' }
			];
			const result = filterRoutes(routesWithIds, new Set(['19']));
			expect(result).toHaveLength(2);
			expect(result.map((r) => r.id)).toEqual(['19_100', '19_300']);
		});

		it('handles empty routes array', () => {
			expect(filterRoutes([], new Set(['19']))).toEqual([]);
		});

		it('handles null routes array', () => {
			expect(filterRoutes(null, new Set(['19']))).toEqual([]);
		});
	});

	describe('filterRouteIds', () => {
		const routeIds = ['19_100', '29_200', '19_300'];

		it('filters route IDs by target agency prefix', () => {
			const result = filterRouteIds(routeIds, new Set(['19']));
			expect(result).toEqual(['19_100', '19_300']);
		});

		it('returns all route IDs when agencyIds is null (passthrough)', () => {
			expect(filterRouteIds(routeIds, null)).toEqual(routeIds);
		});

		it('returns empty array when no route IDs match', () => {
			expect(filterRouteIds(routeIds, new Set(['99']))).toEqual([]);
		});

		it('handles empty routeIds array', () => {
			expect(filterRouteIds([], new Set(['19']))).toEqual([]);
		});

		it('handles null routeIds array', () => {
			expect(filterRouteIds(null, new Set(['19']))).toEqual([]);
		});
	});

	describe('filterStops', () => {
		const stops = [
			{ id: 's1', routeIds: ['19_100', '19_200'] },
			{ id: 's2', routeIds: ['29_300'] },
			{ id: 's3', routeIds: ['19_100', '29_300'] },
			{ id: 's4', routeIds: [] }
		];

		it('keeps stops where any routeIds entry prefix-matches target agency and trims excluded routeIds', () => {
			const result = filterStops(stops, new Set(['19']));
			expect(result).toHaveLength(2);
			expect(result.map((s) => s.id)).toEqual(['s1', 's3']);
			expect(result[1].routeIds).toEqual(['19_100']);
			expect(stops[2].routeIds).toEqual(['19_100', '29_300']);
		});

		it('removes stops with no matching routeIds', () => {
			const result = filterStops(stops, new Set(['99']));
			expect(result).toEqual([]);
		});

		it('returns all stops when agencyIds is null (passthrough)', () => {
			const result = filterStops(stops, null);
			expect(result).toEqual(stops);
		});

		it('handles stops with missing routeIds', () => {
			const stopsNoRoutes = [{ id: 's1' }, { id: 's2', routeIds: null }];
			const result = filterStops(stopsNoRoutes, new Set(['19']));
			expect(result).toEqual([]);
		});

		it('keeps a flex-only stop whose on-demand service belongs to a target agency', () => {
			const flexStops = [
				{ id: '1_flex', routeIds: [], onDemandServiceIds: ['1_77652'] },
				{ id: '2_flex', routeIds: [], onDemandServiceIds: ['2_1'] }
			];
			expect(filterStops(flexStops, new Set(['1'])).map((s) => s.id)).toEqual(['1_flex']);
		});

		it('handles empty stops array', () => {
			expect(filterStops([], new Set(['19']))).toEqual([]);
		});

		it('handles null stops array', () => {
			expect(filterStops(null, new Set(['19']))).toEqual([]);
		});

		it('keeps stops matching any of multiple agencies', () => {
			const result = filterStops(stops, new Set(['19', '29']));
			expect(result).toHaveLength(3);
			expect(result.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
		});
	});

	describe('filterByRouteId', () => {
		const arrivals = [
			{ routeId: '19_100', tripId: 't1' },
			{ routeId: '29_200', tripId: 't2' },
			{ routeId: '19_300', tripId: 't3' }
		];

		it('filters by routeId prefix', () => {
			const result = filterByRouteId(arrivals, new Set(['19']));
			expect(result).toHaveLength(2);
			expect(result.every((a) => a.routeId.startsWith('19_'))).toBe(true);
		});

		it('returns all items when agencyIds is null (passthrough)', () => {
			const result = filterByRouteId(arrivals, null);
			expect(result).toEqual(arrivals);
		});

		it('handles empty arrays', () => {
			expect(filterByRouteId([], new Set(['19']))).toEqual([]);
		});

		it('handles null array', () => {
			expect(filterByRouteId(null, new Set(['19']))).toEqual([]);
		});

		it('works for schedule objects with routeId', () => {
			const schedules = [
				{ routeId: '19_100', schedule: {} },
				{ routeId: '29_200', schedule: {} }
			];
			const result = filterByRouteId(schedules, new Set(['19']));
			expect(result).toHaveLength(1);
			expect(result[0].routeId).toBe('19_100');
		});
	});

	describe('alertBelongsToAgency', () => {
		it('returns true when agencyIds is null (passthrough)', () => {
			const alert = { informedEntity: [{ agencyId: '99' }] };
			expect(alertBelongsToAgency(alert, null)).toBe(true);
		});

		it('matches by informedEntity agencyId', () => {
			const alert = { informedEntity: [{ agencyId: '19' }] };
			expect(alertBelongsToAgency(alert, new Set(['19']))).toBe(true);
		});

		it('matches by informedEntity routeId prefix', () => {
			const alert = { informedEntity: [{ routeId: '19_100' }] };
			expect(alertBelongsToAgency(alert, new Set(['19']))).toBe(true);
		});

		it('returns false when no entity matches', () => {
			const alert = { informedEntity: [{ agencyId: '99' }, { routeId: '99_100' }] };
			expect(alertBelongsToAgency(alert, new Set(['19']))).toBe(false);
		});

		it('returns true if any entity matches', () => {
			const alert = { informedEntity: [{ agencyId: '99' }, { agencyId: '19' }] };
			expect(alertBelongsToAgency(alert, new Set(['19']))).toBe(true);
		});

		it('returns false when informedEntity is missing', () => {
			const alert = {};
			expect(alertBelongsToAgency(alert, new Set(['19']))).toBe(false);
		});

		it('returns false when informedEntity is empty', () => {
			const alert = { informedEntity: [] };
			expect(alertBelongsToAgency(alert, new Set(['19']))).toBe(false);
		});

		it('matches by routeId when agencyId does not match', () => {
			const alert = { informedEntity: [{ agencyId: '99', routeId: '19_100' }] };
			expect(alertBelongsToAgency(alert, new Set(['19']))).toBe(true);
		});
	});

	describe('filterStopRouteIds', () => {
		it('trims excluded routeIds without mutating input stop', () => {
			const stop = { id: '1_450', routeIds: ['1_100001', '40_597'] };
			const result = filterStopRouteIds(stop, new Set(['40']));
			expect(result).toEqual({ id: '1_450', routeIds: ['40_597'] });
			expect(stop.routeIds).toEqual(['1_100001', '40_597']);
		});

		it('returns stop untouched when agencyIds is null or routeIds is absent', () => {
			const stop = { id: '1_450', routeIds: ['1_100001', '40_597'] };
			expect(filterStopRouteIds(stop, null)).toBe(stop);
			const noRoutes = { id: '1_flex' };
			expect(filterStopRouteIds(noRoutes, new Set(['40']))).toBe(noRoutes);
			expect(filterStopRouteIds(null, new Set(['40']))).toBeNull();
		});
	});

	describe('filterStopReferences', () => {
		it('filters routes and trims routeIds on referenced stops while keeping other fields', () => {
			const refs = {
				routes: [
					{ id: '1_100001', agencyId: '1', shortName: '1' },
					{ id: '40_597', agencyId: '40', shortName: '597' }
				],
				stops: [
					{ id: '1_450', routeIds: ['1_100001', '40_597'] },
					{ id: '40_C05', routeIds: [] }
				],
				agencies: [{ id: '40', name: 'Sound Transit' }]
			};

			const result = filterStopReferences(refs, new Set(['40']));

			expect(result).toEqual({
				routes: [{ id: '40_597', agencyId: '40', shortName: '597' }],
				stops: [
					{ id: '1_450', routeIds: ['40_597'] },
					{ id: '40_C05', routeIds: [] }
				],
				agencies: [{ id: '40', name: 'Sound Transit' }]
			});
			expect(refs.routes).toHaveLength(2);
			expect(refs.stops[0].routeIds).toHaveLength(2);
		});

		it('returns references untouched when agencyIds is null', () => {
			const refs = { routes: [{ id: '1_100001', agencyId: '1' }], stops: [] };
			expect(filterStopReferences(refs, null)).toBe(refs);
			expect(filterStopReferences(null, new Set(['40']))).toBeNull();
		});
	});
});
