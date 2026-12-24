/**
 * The trip planner in Pocket mode: `/api/otp/plan` answered from a region's
 * schedule, in the shape OpenTripPlanner's answers are given to the browser
 * (`mapGraphQLResponse` in `$lib/otp`).
 */
import { error } from '@sveltejs/kit';
import { formatDateForOTP, formatTimeForOTP, convertToISO8601 } from '$lib/dateTimeFormat';
import { OTP_DEFAULTS } from '$lib/otp';
import { scopeId } from '$lib/pocket/ids';
import { isPocketError, refuse, throwHttpError } from './errors';
import { requirePocket } from './index';
import { otpMode } from './obaShapes';
import { encodePolyline, lineLength } from './polyline';
import type {
	Coordinate,
	ItineraryPlace,
	ItineraryRide,
	ItineraryStop,
	ItineraryWalk,
	TripItinerary,
	TripPlanRequest
} from './records';
import type { Pocket } from './service';

const WALK_SPEED_METERS_PER_SECOND = 1.34;
/** Far more than anyone walks, and what the module's integers hold. */
const MAX_WALK_METERS = 100_000;

export const DIFFERENT_REGIONS = "These two places aren't in the same transit region.";

function parsePlace(params: URLSearchParams, name: string): Coordinate {
	const value = params.get(name);
	if (!value) error(400, 'Missing required parameters: fromPlace and toPlace');
	const [lat, lon, ...rest] = value.split(',').map((part) => Number(part.trim() || NaN));
	const valid = rest.length === 0 && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
	if (!valid) error(400, `Invalid ${name} coordinate format: "${value}". Expected "lat,lon".`);
	return { lat, lon };
}

/** The request for the module. Its date and time are the region's, whatever the server's zone. */
export function tripPlanRequest(
	params: URLSearchParams,
	from: Coordinate,
	to: Coordinate,
	timeZone: string
): TripPlanRequest {
	const now = new Date();
	const date = params.get('date') || formatDateForOTP(now, timeZone);
	const time = params.get('time') || formatTimeForOTP(now, timeZone);
	const when = convertToISO8601(date, time, timeZone);
	if (!when) {
		error(
			400,
			`Invalid date/time format: date="${date}", time="${time}". Expected date as MM-DD-YYYY and time as h:mm AM/PM.`
		);
	}
	const at = { time: Math.floor(new Date(when).getTime() / 1000) };
	const maxWalk = Number(params.get('maxWalkDistance')) || OTP_DEFAULTS.maxWalkDistance;
	return {
		from,
		to,
		when: params.get('arriveBy') === 'true' ? { ArriveBy: at } : { DepartAt: at },
		wheelchair: params.get('wheelchair') === 'true',
		optimize: Number(params.get('transferPenalty')) > 0 ? 'FewestTransfers' : 'Fastest',
		max_walk_metres: Math.min(MAX_WALK_METERS, Math.max(1, Math.round(maxWalk))),
		walk_speed_mps: WALK_SPEED_METERS_PER_SECOND
	};
}

function walkLeg(walk: ItineraryWalk) {
	const place = (place: ItineraryPlace, fallback: string) => ({
		name: place.name || fallback,
		lat: place.coordinate.lat,
		lon: place.coordinate.lon
	});
	return {
		mode: 'WALK',
		startTime: walk.start_time * 1000,
		endTime: walk.end_time * 1000,
		duration: walk.seconds,
		distance: walk.metres,
		headsign: null,
		// OpenTripPlanner's own names for a trip's two ends.
		from: place(walk.from, 'Origin'),
		to: place(walk.to, 'Destination'),
		legGeometry: { points: encodePolyline(walk.line) },
		steps: [],
		interlineWithPreviousLeg: false
	};
}

function rideLeg(regionId: string, ride: ItineraryRide) {
	const place = (stop: ItineraryStop) => ({
		name: stop.name,
		lat: stop.coordinate.lat,
		lon: stop.coordinate.lon,
		stopId: scopeId(regionId, stop.place_id)
	});
	return {
		mode: otpMode(ride.route_type),
		startTime: ride.depart_time * 1000,
		endTime: ride.arrive_time * 1000,
		duration: ride.arrive_time - ride.depart_time,
		distance: lineLength(ride.line),
		headsign: ride.headsign || null,
		from: place(ride.board),
		to: place(ride.alight),
		legGeometry: { points: encodePolyline(ride.line) },
		steps: [],
		interlineWithPreviousLeg: false,
		// When the bus calls at each isn't in the answer.
		intermediateStops: ride.intermediate_stops.map(place),
		agencyName: ride.agency_name,
		routeId: scopeId(regionId, ride.route_id),
		routeShortName: ride.route_short_name || null,
		routeLongName: ride.route_long_name || null,
		...(ride.color && { routeColor: ride.color }),
		...(ride.text_color && { routeTextColor: ride.text_color }),
		tripId: scopeId(regionId, ride.trip_id)
	};
}

export function otpPlan(regionId: string, itineraries: TripItinerary[]) {
	return {
		plan: {
			itineraries: itineraries.map((itinerary) => ({
				startTime: itinerary.start_time * 1000,
				endTime: itinerary.end_time * 1000,
				duration: itinerary.duration_secs,
				transfers: itinerary.transfers,
				walkDistance: itinerary.walk_metres,
				legs: itinerary.legs.map((leg) =>
					'Walk' in leg ? walkLeg(leg.Walk.walk) : rideLeg(regionId, leg.Ride.ride)
				)
			}))
		}
	};
}

async function plan(pocket: Pocket, regionId: string, request: TripPlanRequest) {
	const ask = async () => {
		const walk = await pocket.walk(regionId);
		return pocket.call<TripItinerary[]>(regionId, 'plan_trip', {
			request,
			...(walk !== null && { walk })
		});
	};
	try {
		return await ask();
	} catch (cause) {
		// The module started again, or the region's files were replaced, between
		// the two calls: the walk file has a new handle now.
		if (isPocketError(cause) && cause.kind === 'UnknownHandle') return ask();
		throw cause;
	}
}

/** Plans the trip `params` ask for, in the region both places are in. */
export async function planPocketTrip(params: URLSearchParams) {
	const from = parsePlace(params, 'fromPlace');
	const to = parsePlace(params, 'toPlace');
	try {
		const pocket = await requirePocket();
		const [near, far] = await Promise.all([
			pocket.regionsAt(from.lat, from.lon),
			pocket.regionsAt(to.lat, to.lon)
		]);
		const shared = near.find((region) => far.some(({ id }) => id === region.id));
		const region = shared && (await pocket.region(shared.id));
		if (!region) refuse(DIFFERENT_REGIONS);
		const request = tripPlanRequest(params, from, to, region.timezone);
		return otpPlan(region.id, await plan(pocket, region.id, request));
	} catch (cause) {
		throwHttpError(cause);
	}
}
