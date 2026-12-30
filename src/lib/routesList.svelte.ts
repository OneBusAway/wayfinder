import type { RoutesForAgencyListResponse } from 'onebusaway-sdk/resources/routes-for-agency';
import type { References } from 'onebusaway-sdk/resources/shared';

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
}
