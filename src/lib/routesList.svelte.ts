import type { RoutesForAgencyListResponse } from 'onebusaway-sdk/resources/routes-for-agency';
import type { References } from 'onebusaway-sdk/resources/shared';
import { applyRouteFilter, NO_FILTER, type RouteFilter, routeModes } from '$lib/routeFilter';

// The server cache attaches each route's agency from the response references.
export type AgencyRoute = RoutesForAgencyListResponse.Data.List & {
	agencyInfo?: References.Agency;
};

/** The list of all routes as the rider left it, for coming back to from one of them. */
export class RoutesList {
	/** What the routes are for, once they have loaded. Without regions, its id is null. */
	loadedFor: { regionId: string | null } | null = null;
	routes = $state.raw<AgencyRoute[]>([]);
	query = $state('');
	scrollTop = $state(0);
	#filter = $state.raw<RouteFilter>(NO_FILTER);
	#filteredIds = $state.raw<ReadonlySet<string> | null>(null);

	get filter(): RouteFilter {
		return this.#filter;
	}

	/** The routes the filter leaves, or null without one. A new set each time the rider picks. */
	get filteredIds(): ReadonlySet<string> | null {
		return this.#filteredIds;
	}

	filterBy({ agencyId, mode: picked }: RouteFilter) {
		this.scrollTop = 0;
		// The agency may not run the kind of service that was picked with the last one.
		const mode = routeModes(this.routes, agencyId).find((offered) => offered === picked) ?? null;
		if (agencyId === null && mode === null) return this.clearFilter();
		this.#filter = { agencyId, mode };
		// replaced whole, never changed
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		this.#filteredIds = new Set(applyRouteFilter(this.routes, this.#filter).map(({ id }) => id));
	}

	clearFilter() {
		this.#filter = NO_FILTER;
		this.#filteredIds = null;
	}
}
