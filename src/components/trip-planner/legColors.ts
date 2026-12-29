import { colorsForRoute } from '$lib/activeRoutes';
import type { ItineraryLeg } from '$lib/types';

/** The colors of the route a leg is on, for its line on the map and its badge. */
export function legColors(leg: ItineraryLeg, dark: boolean) {
	return colorsForRoute({ id: 'leg', color: leg.routeColor }, { dark });
}
