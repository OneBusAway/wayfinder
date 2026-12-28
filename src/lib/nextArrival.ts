import type { ArrivalAndDepartureListResponse } from 'onebusaway-sdk/resources/arrival-and-departure';
import { visibleArrivals } from '$lib/arrivalFiltering';
import { getArrivalTimes, minutesUntil } from '$lib/arrivalTimes';

type Arrival = ArrivalAndDepartureListResponse['data']['entry']['arrivalsAndDepartures'][number];

/** Whether a trip finishes at the stop, so there's no getting on it there. */
export function endsAtStop(arrival: Pick<Arrival, 'stopSequence' | 'totalStopsInTrip'>): boolean {
	return (
		(arrival.totalStopsInTrip ?? 0) > 1 && arrival.stopSequence === arrival.totalStopsInTrip! - 1
	);
}

export interface NextArrival {
	routeName: string;
	minutes: number;
	isPredicted: boolean;
	/** Whole minutes behind schedule; negative means early. */
	delay: number;
	/** It runs every so often, so it can't be early or late. */
	isHeadway: boolean;
}

/** The first trip a rider can board at a stop, or null if none is coming. */
export function nextArrivalFrom(
	response: ArrivalAndDepartureListResponse | null | undefined,
	now: number
): NextArrival | null {
	const arrivals: Arrival[] = visibleArrivals(
		response?.data?.entry?.arrivalsAndDepartures ?? [],
		now
	);
	const [next] = arrivals
		.filter((arrival) => arrival.tripStatus?.status !== 'CANCELED' && !endsAtStop(arrival))
		.map((arrival) => ({ arrival, times: getArrivalTimes(arrival) }))
		.filter(({ times }) => times.displayTime > 0)
		.sort((a, b) => a.times.displayTime - b.times.displayTime);
	if (!next) return null;
	return {
		routeName: next.arrival.routeShortName?.trim() ?? '',
		minutes: minutesUntil(next.times.displayTime, now),
		isPredicted: next.times.isPredicted,
		delay: next.times.delay,
		isHeadway: Boolean(next.arrival.frequency)
	};
}
