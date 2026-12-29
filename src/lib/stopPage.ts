const ROUTE_PARAM = 'route';

/** The address of a stop's arrivals or schedule, for one of its routes or all of them. */
export function stopPagePath(
	stopId: string,
	{ page, routeId }: { page?: 'schedule'; routeId?: string | null } = {}
): string {
	const path = `/stops/${encodeURIComponent(stopId)}${page ? `/${page}` : ''}`;
	return routeId ? `${path}?${ROUTE_PARAM}=${encodeURIComponent(routeId)}` : path;
}

/** The route a stop page's address asks for, or null for all of them. */
export function pickedRouteId(url: URL, stopRouteIds: string[] = []): string | null {
	const routeId = url.searchParams.get(ROUTE_PARAM);
	// An old link can name a route that no longer stops here.
	return routeId && stopRouteIds.includes(routeId) ? routeId : null;
}

/** What a stop page needs of a route from OneBusAway's references. */
export interface StopPageRoute {
	id: string;
	shortName?: string;
	longName?: string;
	description?: string;
	color?: string;
	textColor?: string;
	type?: number;
}
