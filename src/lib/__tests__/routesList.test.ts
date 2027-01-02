import { describe, expect, it } from 'vitest';
import { applyRouteFilter, routeAgencies, routeMode, routeModes } from '$lib/routeFilter';
import { type AgencyRoute, RoutesList } from '$lib/routesList.svelte';

const route = (id: string, type: number, agencyId: string, name: string) =>
	({ id, type, agencyInfo: { id: agencyId, name } }) as AgencyRoute;

const ROUTES = [
	route('wsf_1', 4, 'wsf', 'Washington State Ferries'),
	route('st_1', 0, 'st', 'Sound Transit'),
	route('st_N', 2, 'st', 'Sound Transit'),
	route('st_545', 3, 'st', 'Sound Transit'),
	route('kcm_40', 3, 'kcm', 'Metro Transit')
];

function listOf(routes = ROUTES) {
	const list = new RoutesList();
	list.routes = routes;
	return list;
}

describe('what the routes can be narrowed down to', () => {
	it('offers each agency once, by name', () => {
		expect(routeAgencies(ROUTES).map(({ name }) => name)).toEqual([
			'Metro Transit',
			'Sound Transit',
			'Washington State Ferries'
		]);
		expect(routeAgencies([{ id: 'x', type: 3 } as AgencyRoute])).toEqual([]);
	});

	it('offers only the kinds of service that are there', () => {
		expect(routeModes(ROUTES, null)).toEqual(['light_rail', 'train', 'ferry', 'bus']);
		expect(routeModes(ROUTES, 'st')).toEqual(['light_rail', 'train', 'bus']);
		expect(routeModes(ROUTES, 'wsf')).toEqual(['ferry']);
	});

	it('has a place for kinds it does not know', () => {
		expect(routeMode(route('x', 11, 'a', 'A'))).toBe('bus');
		expect(routeMode(route('x', 6, 'a', 'A'))).toBe('other');
	});

	it('leaves every route without a filter', () => {
		expect(applyRouteFilter(ROUTES, { agencyId: null, mode: null })).toEqual(ROUTES);
	});
});

describe('RoutesList', () => {
	it('says which routes the agency and the kind of service leave', () => {
		const list = listOf();
		expect(list.filteredIds).toBeNull();
		list.filterBy({ agencyId: 'st', mode: null });
		expect([...list.filteredIds!]).toEqual(['st_1', 'st_N', 'st_545']);
		list.filterBy({ agencyId: 'st', mode: 'light_rail' });
		expect([...list.filteredIds!]).toEqual(['st_1']);
		list.filterBy({ agencyId: null, mode: 'bus' });
		expect([...list.filteredIds!]).toEqual(['st_545', 'kcm_40']);
	});

	it('drops a kind of service that the agency picked next does not run', () => {
		const list = listOf();
		list.filterBy({ agencyId: 'st', mode: 'light_rail' });
		list.filterBy({ agencyId: 'wsf', mode: 'light_rail' });
		expect(list.filter).toEqual({ agencyId: 'wsf', mode: null });
		expect([...list.filteredIds!]).toEqual(['wsf_1']);
	});

	it('has no filter once everything is picked again', () => {
		const list = listOf();
		list.filterBy({ agencyId: 'st', mode: null });
		list.filterBy({ agencyId: null, mode: null });
		expect(list.filteredIds).toBeNull();
	});
});
