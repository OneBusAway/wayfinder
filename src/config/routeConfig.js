/* eslint-disable no-restricted-syntax */
import {
	faBus,
	faFerry,
	faTrainSubway,
	faTrain,
	faCableCar
} from '@fortawesome/free-solid-svg-icons';

const RouteType = {
	LIGHT_RAIL: 0,
	SUBWAY: 1,
	RAIL: 2,
	BUS: 3,
	FERRY: 4,
	CABLE_CAR: 5,
	GONDOLA: 6,
	FUNICULAR: 7,
	TROLLEYBUS: 11,
	UNKNOWN: 999
};

// Stop markers show their route-name labels at this map zoom level and closer.
const SHOW_ROUTE_LABELS_AT_ZOOM = 17;

const routePriorities = [
	RouteType.FERRY,
	RouteType.LIGHT_RAIL,
	RouteType.SUBWAY,
	RouteType.RAIL,
	RouteType.BUS,
	RouteType.CABLE_CAR,
	RouteType.GONDOLA,
	RouteType.FUNICULAR,
	RouteType.UNKNOWN
];

/**
 * Font Awesome icon for a GTFS route type (stop markers, search results, favorites).
 * Transit modes use filled FA glyphs rather than Lucide outlines because they
 * stay legible at map-marker size. See #643.
 * @param {number} routeType
 * @returns {import('@fortawesome/fontawesome-svg-core').IconDefinition}
 */
const prioritizedRouteTypeForDisplay = (routeType) => {
	switch (routeType) {
		case RouteType.FERRY:
			return faFerry;
		case RouteType.LIGHT_RAIL:
		case RouteType.SUBWAY:
			return faTrainSubway;
		case RouteType.RAIL:
			return faTrain;
		case RouteType.CABLE_CAR:
		case RouteType.GONDOLA:
		case RouteType.FUNICULAR:
			return faCableCar;
		default:
			return faBus;
	}
};

export { RouteType, routePriorities, prioritizedRouteTypeForDisplay, SHOW_ROUTE_LABELS_AT_ZOOM };
