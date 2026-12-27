/* eslint-disable no-restricted-syntax */
import { describe, test, expect } from 'vitest';
import {
	faBus,
	faCableCar,
	faFerry,
	faTrain,
	faTrainSubway
} from '@fortawesome/free-solid-svg-icons';
import { RouteType, prioritizedRouteTypeForDisplay } from '$config/routeConfig';

describe('prioritizedRouteTypeForDisplay', () => {
	test.each([
		[RouteType.FERRY, faFerry],
		[RouteType.LIGHT_RAIL, faTrainSubway],
		[RouteType.SUBWAY, faTrainSubway],
		[RouteType.RAIL, faTrain],
		[RouteType.CABLE_CAR, faCableCar],
		[RouteType.GONDOLA, faCableCar],
		[RouteType.FUNICULAR, faCableCar],
		[RouteType.BUS, faBus],
		[RouteType.UNKNOWN, faBus]
	])('route type %i maps to the Font Awesome icon', (routeType, expected) => {
		expect(prioritizedRouteTypeForDisplay(routeType)).toBe(expected);
	});

	test('falls back to faBus for unrecognized route types', () => {
		expect(prioritizedRouteTypeForDisplay(12345)).toBe(faBus);
	});
});
