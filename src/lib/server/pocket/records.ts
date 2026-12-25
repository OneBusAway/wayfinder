/**
 * What the module answers: the Rust records of the Pocket repository's
 * `oba-pocket-ffi` crate as serde writes them (their own field names, `null`
 * for `None`, enums externally tagged). Their doc comments there say what
 * each field means; what follows notes only what is easy to get wrong.
 *
 * Times are unix seconds. Dates are service days as `YYYYMMDD` numbers.
 */

export interface Coordinate {
	lat: number;
	lon: number;
}

/** `StopSummary`: one place (`p1040`), or one agency's stop when asked for by its ID. */
export interface StopSummary {
	id: string;
	code: string | null;
	name: string;
	lat: number;
	lon: number;
	/** `N`, `SW`, … */
	direction: string | null;
	routes: string[];
	agencies: string[];
	/** Each agency's own stop at the place (`kcm_1040`). */
	stop_ids: string[];
	route_ids: string[];
}

export interface StopList {
	stops: StopSummary[];
	limit_exceeded: boolean;
}

export interface RouteSummary {
	id: string;
	/** Empty when the agency gives none, as is `long_name`. */
	short_name: string;
	long_name: string;
	/** The short name, else the long one. */
	name: string;
	description: string | null;
	url: string | null;
	color: string | null;
	text_color: string | null;
	route_type: number;
	agency_name: string;
	feed_key: string;
}

export interface RouteList {
	routes: RouteSummary[];
	limit_exceeded: boolean;
}

export interface AgencyItem {
	id: string;
	name: string;
	url: string | null;
	timezone: string;
	feed_keys: string[];
	route_count: number;
	phone: string | null;
	email: string | null;
	fare_url: string | null;
}

export type ArrivalStatus =
	| { Early: { minutes: number } }
	| { Late: { minutes: number } }
	| { Frequent: { every_minutes: number } }
	| 'OnTime'
	| 'Scheduled'
	| 'Canceled'
	| 'Skipped';

export type Occupancy =
	| 'Empty'
	| 'ManySeatsAvailable'
	| 'FewSeatsAvailable'
	| 'StandingRoomOnly'
	| 'CrushedStandingRoomOnly'
	| 'Full'
	| 'NotAcceptingPassengers'
	| 'NoDataAvailable'
	| 'NotBoardable';

export interface ArrivalItem {
	trip_id: string;
	route_id: string;
	route_name: string;
	route_color: string | null;
	route_text_color: string | null;
	headsign: string;
	scheduled_time: number;
	predicted_time: number | null;
	minutes_until: number;
	status: ArrivalStatus;
	agency_name: string | null;
	stop_id: string | null;
	service_date: number;
	/** GTFS `stop_sequence`, not the position in the trip. */
	stop_sequence: number;
	/** As the feed names it (`4326`), without the feed's key. */
	vehicle_id: string | null;
	stops_away: number | null;
	is_arrival: boolean;
	scheduled_arrival: number;
	scheduled_departure: number;
	predicted_arrival: number | null;
	predicted_departure: number | null;
	occupancy: Occupancy | null;
	route_type: number;
	run_start_time: number | null;
}

export interface AlertItem {
	id: string;
	title: string;
	body: string | null;
	url: string | null;
	route_ids: string[];
}

export type RealtimeStatus = 'NotConfigured' | 'Available' | { Unavailable: { reason: unknown } };

export interface StopArrivals {
	stop_id: string;
	stop_name: string;
	stop_code: string | null;
	direction: string | null;
	arrivals: ArrivalItem[];
	realtime: RealtimeStatus;
	alerts: AlertItem[];
	ran_out_on: number | null;
}

export type AlertSeverity = 'UnknownSeverity' | 'Info' | 'Warning' | 'Severe';

export interface RegionAlert {
	alert: AlertItem;
	feed_key: string;
	agency_names: string[];
	route_ids: string[];
	route_names: string[];
	stop_ids: string[];
	place_ids: string[];
	periods: { start: number | null; end: number | null }[];
	/** GTFS-Realtime's `Cause` in camel case: `TechnicalProblem`. */
	cause: string | null;
	/** GTFS-Realtime's `Effect` in camel case: `StopMoved`. */
	effect: string | null;
	severity: AlertSeverity | null;
	active_now: boolean;
}

export interface RouteDirection {
	id: string;
	headsign: string;
	stops: StopSummary[];
	shape: Coordinate[];
	shapes: Coordinate[][];
}

export interface RouteDetails {
	route: RouteSummary;
	directions: RouteDirection[];
}

export interface ScheduledDeparture {
	time: number;
	trip_id: string;
	service_date: number;
	arrives_only: boolean;
	run_start_time: number | null;
}

export interface StopFrequency {
	trip_id: string;
	start_time: number;
	end_time: number;
	headway_secs: number;
}

export interface StopHeadsignSchedule {
	headsign: string;
	departures: ScheduledDeparture[];
	frequencies: StopFrequency[];
}

export interface StopRouteSchedule {
	route: RouteSummary;
	headsigns: StopHeadsignSchedule[];
}

export interface StopSchedule {
	stop_id: string;
	date: number;
	routes: StopRouteSchedule[];
}

export interface TripFrequency {
	start_time: number;
	end_time: number;
	headway_secs: number;
	exact_times: boolean;
}

export interface RouteScheduleTrip {
	trip_id: string;
	service_date: number;
	run_start_time: number | null;
	frequency: TripFrequency | null;
	/** In step with the direction's `stops`: null where it doesn't call. */
	times: (number | null)[];
}

export interface RouteScheduleDirection {
	id: string;
	headsign: string;
	stops: StopSummary[];
	trips: RouteScheduleTrip[];
}

export interface RouteSchedule {
	route: RouteSummary;
	date: number;
	directions: RouteScheduleDirection[];
}

export interface VehicleItem {
	/** The feed's key and the vehicle's ID (`kcm_4326`), else its trip's. */
	id: string;
	vehicle_id: string | null;
	label: string | null;
	trip_id: string;
	service_date: number;
	route_id: string;
	route_name: string;
	route_color: string | null;
	route_text_color: string | null;
	route_type: number;
	agency_name: string;
	headsign: string;
	lat: number;
	lon: number;
	/** Clockwise from north. */
	bearing: number | null;
	speed: number | null;
	timestamp: number | null;
	current_stop_sequence: number | null;
	next_stop_id: string | null;
	next_place_id: string | null;
	next_stop_name: string | null;
	stop_status: 'IncomingAt' | 'StoppedAt' | 'InTransitTo' | null;
	occupancy: Occupancy | null;
}

export interface TripStop {
	stop_id: string;
	place_id: string;
	name: string;
	code: string | null;
	lat: number;
	lon: number;
	stop_sequence: number;
	scheduled_arrival: number;
	scheduled_departure: number;
	predicted_arrival: number | null;
	predicted_departure: number | null;
	skipped: boolean;
	no_pickup: boolean;
	no_drop_off: boolean;
}

export interface AdjacentTrip {
	trip_id: string;
	service_date: number;
	route: RouteSummary;
	headsign: string;
}

export interface TripDetails {
	trip_id: string;
	service_date: number;
	route: RouteSummary;
	headsign: string;
	timezone: string;
	stops: TripStop[];
	vehicle: VehicleItem | null;
	status: 'Scheduled' | 'Canceled';
	realtime: RealtimeStatus;
	alerts: AlertItem[];
	shape: Coordinate[];
	previous_trip: AdjacentTrip | null;
	next_trip: AdjacentTrip | null;
	frequency: TripFrequency | null;
	run_start_time: number | null;
}

export interface TripPosition {
	/** The stop (an index into `stops`) the vehicle is at or heading to. */
	place: { index: number; at_stop: boolean } | null;
	/** How many stops, from the first, are behind it. */
	passed: number;
}

/** The answer of `trip_details`. */
export interface TripPage {
	details: TripDetails;
	position: TripPosition;
}

export interface TripPlanRequest {
	from: Coordinate;
	to: Coordinate;
	when: { DepartAt: { time: number } } | { ArriveBy: { time: number } };
	wheelchair: boolean;
	optimize: 'Fastest' | 'FewestTransfers';
	max_walk_metres: number;
	walk_speed_mps: number;
}

export interface ItineraryStop {
	stop_id: string;
	place_id: string;
	name: string;
	code: string;
	coordinate: Coordinate;
}

export interface ItineraryPlace {
	coordinate: Coordinate;
	/** Empty for the trip's origin and destination. */
	name: string;
	stop: ItineraryStop | null;
}

export interface ItineraryWalk {
	from: ItineraryPlace;
	to: ItineraryPlace;
	start_time: number;
	end_time: number;
	metres: number;
	seconds: number;
	line: Coordinate[];
}

export interface ItineraryRide {
	agency_name: string;
	route_id: string;
	route_short_name: string;
	route_long_name: string;
	route_type: number;
	color: string | null;
	text_color: string | null;
	headsign: string;
	trip_id: string;
	service_date: number;
	board: ItineraryStop;
	alight: ItineraryStop;
	depart_time: number;
	arrive_time: number;
	intermediate_stops: ItineraryStop[];
	line: Coordinate[];
}

export type ItineraryLeg = { Walk: { walk: ItineraryWalk } } | { Ride: { ride: ItineraryRide } };

export interface TripItinerary {
	start_time: number;
	end_time: number;
	duration_secs: number;
	transfers: number;
	walk_metres: number;
	legs: ItineraryLeg[];
}
