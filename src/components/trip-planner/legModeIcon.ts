import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import {
	faBicycle,
	faBus,
	faCableCar,
	faFerry,
	faPlane,
	faRoute,
	faTrain,
	faTrainSubway
} from '@fortawesome/free-solid-svg-icons';

/**
 * Icon for an OpenTripPlanner leg mode other than walking: the same Font Awesome
 * glyph as `prioritizedRouteTypeForDisplay` gives the matching GTFS route type.
 *
 * @param mode OTP mode, e.g. "BUS" or "SUBWAY"
 * @returns The icon; a generic route icon for an unknown mode
 */
export function getLegModeIcon(mode: string): IconDefinition {
	switch (mode) {
		case 'BICYCLE':
			return faBicycle;
		case 'BUS':
		case 'TROLLEYBUS':
		case 'COACH':
			return faBus;
		case 'TRAIN':
		case 'RAIL':
			return faTrain;
		case 'FERRY':
			return faFerry;
		case 'LIGHT_RAIL':
		case 'TRAM':
		case 'SUBWAY':
		case 'MONORAIL':
			return faTrainSubway;
		case 'CABLE_CAR':
		case 'GONDOLA':
		case 'FUNICULAR':
			return faCableCar;
		case 'AIRPLANE':
			return faPlane;
		default:
			return faRoute;
	}
}
