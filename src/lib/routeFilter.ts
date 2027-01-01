import { RouteType } from '$config/routeConfig';
import type { AgencyRoute } from '$lib/routesList.svelte';

/** The kinds of service a rider can pick, in the order they are offered. */
export const ROUTE_MODES = ['light_rail', 'subway', 'train', 'ferry', 'bus', 'other'] as const;
export type RouteMode = (typeof ROUTE_MODES)[number];

/** What the list of all routes is narrowed down to. Null leaves them all. */
export interface RouteFilter {
	agencyId: string | null;
	mode: RouteMode | null;
}

export const NO_FILTER: RouteFilter = { agencyId: null, mode: null };

const TROLLEYBUS = 11;

const MODE_OF_TYPE: Record<number, RouteMode> = {
	[RouteType.LIGHT_RAIL]: 'light_rail',
	[RouteType.SUBWAY]: 'subway',
	[RouteType.RAIL]: 'train',
	[RouteType.BUS]: 'bus',
	[TROLLEYBUS]: 'bus',
	[RouteType.FERRY]: 'ferry'
};

export function routeMode(route: AgencyRoute): RouteMode {
	return MODE_OF_TYPE[route.type] ?? 'other';
}

/** The agencies that run any of the routes, by name. */
export function routeAgencies(routes: AgencyRoute[]): { id: string; name: string }[] {
	const names = new Map<string, string>();
	for (const { agencyInfo } of routes) {
		if (agencyInfo?.id && agencyInfo.name) names.set(agencyInfo.id, agencyInfo.name);
	}
	return [...names]
		.map(([id, name]) => ({ id, name }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** The kinds of service an agency runs, or all of them together when it's null. */
export function routeModes(routes: AgencyRoute[], agencyId: string | null): RouteMode[] {
	const present = new Set(applyRouteFilter(routes, { agencyId, mode: null }).map(routeMode));
	return ROUTE_MODES.filter((mode) => present.has(mode));
}

export function applyRouteFilter(routes: AgencyRoute[], filter: RouteFilter): AgencyRoute[] {
	const { agencyId, mode } = filter;
	return routes.filter(
		(route) =>
			(agencyId === null || route.agencyInfo?.id === agencyId) &&
			(mode === null || routeMode(route) === mode)
	);
}
