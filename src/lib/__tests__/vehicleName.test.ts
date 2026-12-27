import { describe, it, expect } from 'vitest';
import { vehicleMarkerLabel, vehicleName } from '$lib/vehicleName';
import { RouteType } from '$config/routeConfig';

const translate = (key: string, options?: { values: Record<string, unknown> }) =>
	options ? `${key}(${Object.values(options.values).join('|')})` : key;

describe('vehicleName', () => {
	it.each([
		[RouteType.BUS, 'vehicle.bus_number(6229)'],
		[RouteType.LIGHT_RAIL, 'vehicle.train_number(6229)'],
		[RouteType.RAIL, 'vehicle.train_number(6229)'],
		[RouteType.FERRY, 'vehicle.ferry_number(6229)'],
		[RouteType.GONDOLA, 'vehicle.id(6229)'],
		[undefined, 'vehicle.bus_number(6229)']
	])('names a vehicle on route type %s without its agency prefix', (type, name) => {
		expect(vehicleName(type, '1_6229', translate)).toBe(name);
	});

	it.each([undefined, '', '40_404.084822', '1_vehicle-1234567'])(
		'leaves out the id %s, which is not painted on any bus',
		(id) => {
			expect(vehicleName(RouteType.BUS, id, translate)).toBe('vehicle.bus');
		}
	);
});

describe('vehicleMarkerLabel', () => {
	it('gives the route, the vehicle and where it is going', () => {
		expect(
			vehicleMarkerLabel(
				{ routeType: RouteType.BUS, vehicleId: '1_6229', routeName: 'H Line', headsign: 'Burien' },
				translate
			)
		).toBe('H Line, vehicle.toward(vehicle.bus_number(6229)|Burien)');
	});

	it('leaves out what is unknown', () => {
		expect(vehicleMarkerLabel({ routeType: RouteType.BUS }, translate)).toBe('vehicle.bus');
	});
});
