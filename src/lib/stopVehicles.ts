import type { ArrivalAndDepartureListResponse } from 'onebusaway-sdk/resources/arrival-and-departure';
import { RouteType } from '$config/routeConfig';
import { getArrivalTimes } from '$lib/arrivalTimes';
import { visibleArrivals } from '$lib/arrivalFiltering.js';
import { isValidCoordinate } from '$lib/mathUtils';

type Arrival = ArrivalAndDepartureListResponse['data']['entry']['arrivalsAndDepartures'][number];
type TripStatus = NonNullable<Arrival['tripStatus']>;

/** The trip a vehicle is making to the stop, as the map providers expect it. */
export interface StopVehicleTrip {
	id: string;
	routeId: string;
	tripHeadsign?: string;
	routeShortName?: string;
	route?: ArrivalAndDepartureListResponse['data']['references']['routes'][number];
	nextStopName?: string;
	/** When the vehicle reaches the stop, in ms. */
	arrivalTime?: number;
	/** When it was due, if `arrivalTime` is live. Otherwise the two can't be compared. */
	scheduledArrivalTime?: number;
}

export interface StopVehicle {
	/** The vehicle's id, or the trip it's on now before a vehicle is assigned. */
	key: string;
	routeId: string;
	routeType: number;
	status: TripStatus;
	trip: StopVehicleTrip;
	/** Every listed trip this vehicle makes to the stop, soonest first. */
	tripIds: string[];
}

/** Matches a listed arrival to its `StopVehicle`. */
export function arrivalVehicleKey(arrival: Arrival): string {
	// Without an id, the trip being run now identifies the bus: several listed
	// arrivals can be later trips of that same bus, all at one position.
	const status = arrival.tripStatus;
	return arrival.vehicleId || status?.vehicleId || status?.activeTripId || arrival.tripId;
}

function hasPosition(status: Arrival['tripStatus']): status is TripStatus {
	const { lat, lon } = status?.position ?? {};
	// (0, 0) is how some feeds report "unknown", not a place a bus can be.
	return isValidCoordinate(lat, lon) && !(lat === 0 && lon === 0);
}

/**
 * Whether the schedule has yet to start this trip. OneBusAway still places it, at
 * its first stop, but no bus is there.
 */
function isWaitingToStart(status: TripStatus): boolean {
	return !status.predicted && status.scheduledDistanceAlongTrip === 0;
}

/**
 * The vehicles behind a stop's arrivals list, and no others: a bus on the same
 * route that is heading the other way, or has already passed, can't pick this
 * rider up.
 *
 * Read from the arrivals response itself, so the map and the list can't disagree.
 *
 * @param response - an /arrivals-and-departures-for-stop response
 * @param options.routeIds - the routes drawn on the map
 * @param options.now - when supplied, ignore arrivals that have already departed
 */
export function stopVehiclesFromArrivals(
	response: ArrivalAndDepartureListResponse | null | undefined,
	{ routeIds, now }: { routeIds: ReadonlySet<string>; now?: number }
): StopVehicle[] {
	const rawArrivals = response?.data?.entry?.arrivalsAndDepartures;
	if (!Array.isArray(rawArrivals)) return [];

	const references = response?.data?.references;
	const trips = new Map(references?.trips?.map((trip) => [trip.id, trip]));
	const routes = new Map(references?.routes?.map((route) => [route.id, route]));
	const stops = new Map(references?.stops?.map((stop) => [stop.id, stop]));

	const vehicles = new Map<string, StopVehicle>();
	for (const arrival of visibleArrivals(rawArrivals, now)) {
		if (!arrival || !routeIds.has(arrival.routeId)) continue;

		const status = arrival.tripStatus;
		if (!hasPosition(status) || status.status === 'CANCELED') continue;
		if (isWaitingToStart(status)) continue;

		const key = arrivalVehicleKey(arrival);
		// A short route can bring the same bus back later in the list.
		const existing = vehicles.get(key);
		if (existing) {
			existing.tripIds.push(arrival.tripId);
			continue;
		}

		const route = routes.get(arrival.routeId);
		// Without `now`: the popup says how far off the vehicle is, so one waiting at the
		// stop must not count down to its departure.
		const { displayTime, scheduled, isPredicted } = getArrivalTimes(arrival);
		vehicles.set(key, {
			key,
			routeId: arrival.routeId,
			routeType: route?.type ?? RouteType.BUS,
			status,
			trip: {
				id: arrival.tripId,
				routeId: arrival.routeId,
				tripHeadsign: trips.get(arrival.tripId)?.tripHeadsign || arrival.tripHeadsign,
				routeShortName: arrival.routeShortName,
				route,
				nextStopName: stops.get(status.nextStop ?? '')?.name,
				arrivalTime: displayTime,
				scheduledArrivalTime: isPredicted ? scheduled : undefined
			},
			tripIds: [arrival.tripId]
		});
	}
	return [...vehicles.values()];
}
