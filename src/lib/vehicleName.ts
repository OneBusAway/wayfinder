import { removeAgencyPrefix } from '$lib/routeUtils';
import { RouteType } from '$config/routeConfig';

type Translate = (key: string, options?: { values: Record<string, string> }) => string;

/** Longer ids are the feed's own, not the number painted on the vehicle. */
const MAX_NUMBER_LENGTH = 6;

function kindOf(routeType?: number): 'bus' | 'train' | 'ferry' | null {
	switch (routeType) {
		case RouteType.LIGHT_RAIL:
		case RouteType.SUBWAY:
		case RouteType.RAIL:
			return 'train';
		case RouteType.FERRY:
			return 'ferry';
		case RouteType.CABLE_CAR:
		case RouteType.GONDOLA:
		case RouteType.FUNICULAR:
			return null;
		default:
			return 'bus';
	}
}

/** What to call a vehicle: "Bus 6229", or "Bus" when its number wouldn't help a rider. */
export function vehicleName(
	routeType: number | undefined,
	vehicleId: string | null | undefined,
	translate: Translate
): string {
	const number = removeAgencyPrefix(vehicleId ?? '');
	const hasNumber = Boolean(number) && number.length <= MAX_NUMBER_LENGTH;
	const kind = kindOf(routeType);
	if (!hasNumber) return translate(kind ? `vehicle.${kind}` : 'vehicle.label');
	return kind
		? translate(`vehicle.${kind}_number`, { values: { number } })
		: translate('vehicle.id', { values: { id: number } });
}

export interface VehicleIdentity {
	routeType?: number;
	vehicleId?: string | null;
	routeName?: string | null;
	headsign?: string | null;
}

/** What a map provider is told about a vehicle, as the names above want it. */
export function vehicleIdentity(
	vehicle: { vehicleId?: string | null },
	trip: { tripHeadsign?: string | null } | null | undefined,
	routeType: number | undefined,
	routeName: string | null | undefined
): VehicleIdentity {
	return { routeType, vehicleId: vehicle.vehicleId, routeName, headsign: trip?.tripHeadsign };
}

/** Names a vehicle on the map for riders who can't see it there: its route, number and destination. */
export function vehicleMarkerLabel(
	{ routeType, vehicleId, routeName, headsign }: VehicleIdentity,
	translate: Translate
): string {
	const vehicle = vehicleName(routeType, vehicleId, translate);
	const going = headsign ? translate('vehicle.toward', { values: { vehicle, headsign } }) : vehicle;
	return routeName ? `${routeName}, ${going}` : going;
}

/** The short form, for a tooltip beside the pointer. */
export function vehicleTooltip(
	{ routeType, vehicleId, routeName }: VehicleIdentity,
	translate: Translate
): string {
	return [routeName, vehicleName(routeType, vehicleId, translate)].filter(Boolean).join(' · ');
}
