import { removeAgencyPrefix } from '$lib/routeUtils';
import { routeLabel } from '$lib/stopNumber';

const MAX_ROUTES_TO_SHOW = 3;

interface LabeledRoute {
	id?: string;
	code?: string | null;
	shortName?: string | null;
	longName?: string | null;
}

/** What the routes at a stop go by, on the map. */
export function stopRouteNames(stop?: { routes?: (LabeledRoute | null)[] | null } | null) {
	return (stop?.routes ?? []).flatMap(
		(route) =>
			routeLabel(route ?? {}) || route?.code || (route?.id ? removeAgencyPrefix(route.id) : [])
	);
}

/** How many routes a closed label leaves out. */
export const hiddenRouteCount = (names: string[]) => Math.max(0, names.length - MAX_ROUTES_TO_SHOW);

/** The first few of them, and how many more there are. */
export function routesLabelText(names: string[], isExpanded = false): string {
	if (isExpanded) return names.join(', ');
	const hidden = hiddenRouteCount(names);
	return names.slice(0, MAX_ROUTES_TO_SHOW).join(', ') + (hidden > 0 ? ` +${hidden}` : '');
}
