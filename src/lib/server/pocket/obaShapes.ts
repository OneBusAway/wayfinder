/**
 * The Pocket module's records in the shapes of the OneBusAway REST API
 * (https://developer.onebusaway.org/api/where), which Wayfinder's pages
 * read. Pure functions: `oba.ts` gathers the records and calls these.
 *
 * Every stop, route, trip, agency and shape ID is region-scoped
 * (`$lib/pocket/ids`). A vehicle's is its feed's key and its own ID
 * (`kcm_6096`), so what riders see after the prefix is the bus's number.
 */
import { toDirection } from '$lib/mathUtils.js';
import { scopeId } from '$lib/pocket/ids';
import { encodePolyline } from './polyline';
import type {
	AgencyItem,
	ArrivalItem,
	Coordinate,
	Occupancy,
	RouteDetails,
	RouteSchedule,
	RouteSummary,
	StopSchedule,
	StopSummary,
	TripDetails,
	TripFrequency,
	TripPage,
	TripStop,
	VehicleItem
} from './records';
import { serviceDateToMs } from './time';

/** What is the same for a whole region while its bundle is open. */
export interface RegionIndex {
	regionId: string;
	timeZone: string;
	/** By bundle ID. */
	routes: Map<string, RouteSummary>;
	agencies: AgencyItem[];
}

export type ObaAgency = ReturnType<typeof obaAgency>;
export type ObaRoute = ReturnType<typeof obaRoute>;
export type ObaStop = ReturnType<typeof obaStop>;
export type ObaTrip = ReturnType<typeof obaTrip>;

// IDs.

const RUN = /@run(\d+)$/;

/**
 * A trip's ID within its bundle. A trip that runs every so many minutes on
 * exact times has one ID for all its runs, which would make its arrivals
 * indistinguishable: its runs are told apart by when they start.
 */
export function tripKey(tripId: string, runStartTime: number | null = null): string {
	return runStartTime === null ? tripId : `${tripId}@run${runStartTime}`;
}

/** The inverse of {@link tripKey}. */
export function splitTripKey(key: string): { tripId: string; runStartTime: number | null } {
	const run = RUN.exec(key);
	return run
		? { tripId: key.slice(0, run.index), runStartTime: Number(run[1]) }
		: { tripId: key, runStartTime: null };
}

const SHAPE_PREFIX = 'shape:';

/** Bundles don't name their shapes: a shape is known by a trip that follows it. */
export function shapeKey(trip: string): string {
	return SHAPE_PREFIX + trip;
}

export function tripOfShape(key: string): string | null {
	return key.startsWith(SHAPE_PREFIX) ? key.slice(SHAPE_PREFIX.length) : null;
}

/** The key of the feed a bundle's ID comes from: `kcm` for `kcm_100`. */
function feedKey(id: string): string {
	const at = id.indexOf('_');
	return at < 0 ? id : id.slice(0, at);
}

/** The ID of the vehicle an arrival names (its feed's key and its own ID: `kcm_6096`), or null. */
export function vehicleKey(arrival: ArrivalItem): string | null {
	return arrival.vehicle_id ? `${feedKey(arrival.trip_id)}_${arrival.vehicle_id}` : null;
}

// Agencies, routes and stops.

export function agencyOf(index: RegionIndex, route: RouteSummary): AgencyItem {
	return (
		index.agencies.find(
			(agency) => agency.name === route.agency_name && agency.feed_keys.includes(route.feed_key)
		) ?? {
			id: `${route.feed_key}_`,
			name: route.agency_name,
			url: null,
			timezone: index.timeZone,
			feed_keys: [route.feed_key],
			route_count: 0,
			phone: null,
			email: null,
			fare_url: null
		}
	);
}

export function obaAgency(index: RegionIndex, agency: AgencyItem) {
	return {
		disclaimer: '',
		email: agency.email ?? '',
		fareUrl: agency.fare_url ?? '',
		id: scopeId(index.regionId, agency.id),
		lang: '',
		name: agency.name,
		phone: agency.phone ?? '',
		privateService: false,
		timezone: agency.timezone,
		url: agency.url ?? ''
	};
}

/** Light rail's extended GTFS type (`903`), where riders' pages know only the basic ones. */
const LIGHT_RAIL = 903;

/** GTFS's extended route types (https://developers.google.com/transit/gtfs/reference/extended-route-types) as its basic ones. */
export function basicRouteType(type: number): number {
	if (type < 100) return type;
	if (type < 200) return 2; // Railway
	if (type < 300) return 3; // Coach
	if (type === 405) return 12; // Monorail
	if (type < 700) return 1; // Urban railway, metro
	if (type === 800) return 11; // Trolleybus
	if (type < 900) return 3; // Bus
	if (type < 1000) return 0; // Tram, light rail
	if (type < 1100 || (type >= 1200 && type < 1300)) return 4; // Water, ferry
	if (type >= 1300 && type < 1400) return 6; // Aerial lift
	if (type >= 1400 && type < 1500) return 7; // Funicular
	return 3;
}

/** OpenTripPlanner's name for a route type. */
export function otpMode(type: number): string {
	if (type === LIGHT_RAIL) return 'LIGHT_RAIL';
	const names: Record<number, string> = {
		0: 'TRAM',
		1: 'SUBWAY',
		2: 'RAIL',
		3: 'BUS',
		4: 'FERRY',
		5: 'CABLE_CAR',
		6: 'GONDOLA',
		7: 'FUNICULAR',
		11: 'TROLLEYBUS',
		12: 'MONORAIL'
	};
	return names[basicRouteType(type)] ?? 'BUS';
}

export function obaRoute(index: RegionIndex, route: RouteSummary) {
	return {
		agencyId: scopeId(index.regionId, agencyOf(index, route).id),
		color: route.color ?? '',
		description: route.description ?? '',
		id: scopeId(index.regionId, route.id),
		longName: route.long_name,
		nullSafeShortName: route.name,
		shortName: route.short_name,
		textColor: route.text_color ?? '',
		type: basicRouteType(route.route_type),
		url: route.url ?? ''
	};
}

export function obaStop(index: RegionIndex, stop: StopSummary) {
	const routeIds = stop.route_ids.map((id) => scopeId(index.regionId, id));
	return {
		code: stop.code ?? '',
		direction: stop.direction ?? '',
		id: scopeId(index.regionId, stop.id),
		lat: stop.lat,
		locationType: 0,
		lon: stop.lon,
		name: stop.name,
		parent: '',
		routeIds,
		staticRouteIds: routeIds,
		wheelchairBoarding: 'UNKNOWN'
	};
}

/** A trip's stop as the map's, when the place itself can't be looked up. */
export function placeOfTripStop(stop: TripStop, routeId: string): StopSummary {
	return {
		id: stop.place_id,
		code: stop.code,
		name: stop.name,
		lat: stop.lat,
		lon: stop.lon,
		direction: null,
		routes: [],
		agencies: [],
		stop_ids: [stop.stop_id],
		route_ids: [routeId]
	};
}

export function obaTrip(
	index: RegionIndex,
	trip: { key: string; route: RouteSummary; headsign: string }
) {
	return {
		// The bundle doesn't say which block, direction or calendar a trip is in.
		blockId: '',
		directionId: '',
		id: scopeId(index.regionId, trip.key),
		peakOffpeak: 0,
		routeId: scopeId(index.regionId, trip.route.id),
		routeShortName: trip.route.name,
		serviceId: '',
		shapeId: scopeId(index.regionId, shapeKey(trip.key)),
		timeZone: '',
		tripHeadsign: trip.headsign,
		tripShortName: ''
	};
}

// References.

/**
 * A response's `references`: each record once, however often it is named.
 * Adding a stop adds its routes, and adding a route its agency.
 */
export class ReferenceList {
	#agencies = new Map<string, ObaAgency>();
	#routes = new Map<string, ObaRoute>();
	#stops = new Map<string, ObaStop>();
	#trips = new Map<string, ObaTrip>();
	#situations = new Map<string, { id: string }>();

	agency(index: RegionIndex, agency: AgencyItem): this {
		const record = obaAgency(index, agency);
		this.#agencies.set(record.id, record);
		return this;
	}

	route(index: RegionIndex, route: RouteSummary): this {
		const id = scopeId(index.regionId, route.id);
		if (!this.#routes.has(id)) {
			this.#routes.set(id, obaRoute(index, route));
			this.agency(index, agencyOf(index, route));
		}
		return this;
	}

	routeId(index: RegionIndex, routeId: string): this {
		const route = index.routes.get(routeId);
		return route ? this.route(index, route) : this;
	}

	stop(index: RegionIndex, stop: StopSummary): this {
		const id = scopeId(index.regionId, stop.id);
		if (!this.#stops.has(id)) {
			this.#stops.set(id, obaStop(index, stop));
			for (const routeId of stop.route_ids) this.routeId(index, routeId);
		}
		return this;
	}

	trip(index: RegionIndex, trip: Parameters<typeof obaTrip>[1]): this {
		const record = obaTrip(index, trip);
		this.#trips.set(record.id, record);
		return this.route(index, trip.route);
	}

	situation(situation: { id: string }): this {
		this.#situations.set(situation.id, situation);
		return this;
	}

	toReferences() {
		return {
			agencies: [...this.#agencies.values()],
			routes: [...this.#routes.values()],
			situations: [...this.#situations.values()],
			stopTimes: [],
			stops: [...this.#stops.values()],
			trips: [...this.#trips.values()]
		};
	}
}

/** The REST API's envelope. */
export function envelope<T extends object>(data: T, references: ReferenceList, now = Date.now()) {
	return {
		code: 200,
		currentTime: now,
		data: { ...data, references: references.toReferences() },
		text: 'OK',
		version: 2
	};
}

// Real-time.

/** GTFS-Realtime's names, which OneBusAway passes on. */
export function occupancyStatus(occupancy: Occupancy | null): string {
	return occupancy === null || occupancy === 'NoDataAvailable' ? '' : constantCase(occupancy);
}

/** `ManySeatsAvailable` is `MANY_SEATS_AVAILABLE`. */
export function constantCase(name: string): string {
	return name.replace(/(?<=[a-z])(?=[A-Z])/g, '_').toUpperCase();
}

/** A compass bearing (clockwise from north) as OneBusAway's orientation (counterclockwise from east). */
export function orientationOf(bearing: number | null): number | null {
	return toDirection(bearing);
}

const milliseconds = (seconds: number | null | undefined): number => (seconds ?? 0) * 1000;

/** A trip's status: what isn't given says that nothing live is known. */
export function obaTripStatus(status: {
	activeTripId: string;
	serviceDate: number;
	canceled?: boolean;
	closestStop?: string;
	closestStopTimeOffset?: number;
	frequency?: ReturnType<typeof obaFrequency>;
	nextStop?: string;
	/** Seconds until the next stop, when known. */
	nextStopTimeOffset?: number | null;
	occupancy?: Occupancy | null;
	predicted?: boolean;
	/** Seconds late (negative: early), when known. */
	scheduleDeviation?: number | null;
	situationIds?: string[];
	vehicle?: VehicleItem | null;
	/** When the feed names the vehicle but doesn't place it. */
	vehicleId?: string;
}) {
	const { vehicle = null } = status;
	const position = vehicle ? { lat: vehicle.lat, lon: vehicle.lon } : null;
	const orientation = orientationOf(vehicle?.bearing ?? null);
	const updated = vehicle?.timestamp ? milliseconds(vehicle.timestamp) : vehicle ? null : 0;
	return {
		activeTripId: status.activeTripId,
		blockTripSequence: 0,
		closestStop: status.closestStop ?? '',
		closestStopTimeOffset: status.closestStopTimeOffset ?? 0,
		distanceAlongTrip: 0,
		frequency: status.frequency ?? null,
		lastKnownDistanceAlongTrip: 0,
		lastKnownLocation: position,
		lastKnownOrientation: orientation,
		lastLocationUpdateTime: updated,
		lastUpdateTime: updated,
		nextStop: status.nextStop ?? '',
		nextStopTimeOffset: status.nextStopTimeOffset ?? null,
		occupancyCapacity: -1,
		occupancyCount: -1,
		occupancyStatus: occupancyStatus(status.occupancy ?? vehicle?.occupancy ?? null),
		orientation,
		phase: vehicle ? 'in_progress' : '',
		position,
		predicted: !status.canceled && (status.predicted ?? vehicle !== null),
		scheduleDeviation: status.scheduleDeviation ?? null,
		scheduledDistanceAlongTrip: 0,
		serviceDate: status.serviceDate,
		situationIds: status.situationIds ?? [],
		status: status.canceled ? 'CANCELED' : 'SCHEDULED',
		totalDistanceAlongTrip: 0,
		vehicleFeatures: [],
		vehicleId: vehicle?.id ?? status.vehicleId ?? ''
	};
}

/**
 * A headway, for a trip that comes "about every so many minutes". Runs on
 * exact times are ordinary trips to a rider, with times of their own.
 */
export function obaFrequency(
	index: RegionIndex,
	trip: { tripId: string; serviceDate: number },
	frequency: TripFrequency | null
) {
	if (!frequency || frequency.exact_times) return null;
	return {
		endTime: milliseconds(frequency.end_time),
		exactTimes: 0,
		headway: frequency.headway_secs,
		serviceDate: serviceDateToMs(trip.serviceDate, index.timeZone),
		serviceId: '',
		startTime: milliseconds(frequency.start_time),
		tripId: scopeId(index.regionId, trip.tripId)
	};
}

// Arrivals.

/** Where in its trip a call is: OneBusAway counts stops from 0, GTFS however it likes. */
export interface CallInTrip {
	index: number;
	total: number;
	frequency: TripFrequency | null;
}

/** A route's trips on one day, for finding where in its trip an arrival is. */
export class RouteCalls {
	/** Each direction's columns: the stops at each. */
	#columns: string[][][];
	#trips = new Map<
		string,
		{ columns: string[][]; times: Uint32Array; frequency: TripFrequency | null }
	>();

	constructor(schedule: RouteSchedule | null) {
		this.#columns = (schedule?.directions ?? []).map((direction) =>
			direction.stops.map((stop) => [stop.id, ...stop.stop_ids])
		);
		schedule?.directions.forEach((direction, i) => {
			for (const trip of direction.trips) {
				this.#trips.set(tripKey(trip.trip_id, trip.run_start_time), {
					columns: this.#columns[i],
					times: Uint32Array.from(trip.times, (time) => time ?? 0),
					frequency: trip.frequency
				});
			}
		});
	}

	find(arrival: ArrivalItem, placeId: string): CallInTrip | null {
		const trip = this.#trips.get(tripKey(arrival.trip_id, arrival.run_start_time));
		if (!trip) return null;
		const stopId = arrival.stop_id ?? placeId;
		let index = -1;
		let total = 0;
		let exact = false;
		trip.times.forEach((time, column) => {
			if (time === 0) return;
			if (!exact && trip.columns[column].includes(stopId)) {
				// A loop calls at a stop twice: the time says which call this is.
				exact = time === arrival.scheduled_departure || time === arrival.scheduled_arrival;
				if (exact || index < 0) index = total;
			}
			total++;
		});
		return index < 0 ? null : { index, total, frequency: trip.frequency };
	}
}

export interface ArrivalContext {
	/** The stop as asked, region-scoped. */
	stopId: string;
	call: CallInTrip | null;
	vehicle: VehicleItem | null;
	situationIds: string[];
	blockTripSequence: number;
}

export function obaArrival(index: RegionIndex, arrival: ArrivalItem, context: ArrivalContext) {
	const { regionId, timeZone } = index;
	const route = index.routes.get(arrival.route_id);
	const tripId = scopeId(regionId, tripKey(arrival.trip_id, arrival.run_start_time));
	const serviceDate = serviceDateToMs(arrival.service_date, timeZone);
	// A bus that skips this stop is, to a rider waiting at it, canceled. The
	// API has no word for it, and pages look for the trip's `CANCELED`.
	const canceled = arrival.status === 'Canceled' || arrival.status === 'Skipped';
	const predicted = arrival.predicted_time !== null && !canceled;
	const vehicle = context.vehicle;
	const vehicleId = vehicle?.id ?? vehicleKey(arrival) ?? '';
	const frequency = obaFrequency(
		index,
		{ tripId: arrival.trip_id, serviceDate: arrival.service_date },
		context.call?.frequency ?? null
	);
	const deviation = predicted ? arrival.predicted_time! - arrival.scheduled_time : null;
	const hasStatus = predicted || canceled || vehicleId !== '';

	return {
		actualTrack: '',
		arrivalEnabled: !canceled,
		blockTripSequence: context.blockTripSequence,
		departureEnabled: !canceled && !arrival.is_arrival,
		distanceFromStop: null,
		frequency,
		historicalOccupancy: '',
		lastUpdateTime: milliseconds(vehicle?.timestamp),
		numberOfStopsAway: arrival.stops_away,
		occupancyStatus: occupancyStatus(arrival.occupancy),
		predicted,
		predictedArrivalInterval: null,
		predictedArrivalTime: predicted
			? milliseconds(arrival.predicted_arrival ?? arrival.predicted_time)
			: 0,
		predictedDepartureInterval: null,
		predictedDepartureTime: predicted
			? milliseconds(arrival.predicted_departure ?? arrival.predicted_time)
			: 0,
		predictedOccupancy: '',
		routeId: scopeId(regionId, arrival.route_id),
		routeLongName: route?.long_name ?? '',
		routeShortName: arrival.route_name,
		scheduledArrivalInterval: null,
		scheduledArrivalTime: milliseconds(arrival.scheduled_arrival || arrival.scheduled_time),
		scheduledDepartureInterval: null,
		scheduledDepartureTime: milliseconds(arrival.scheduled_departure || arrival.scheduled_time),
		scheduledTrack: '',
		serviceDate,
		situationIds: context.situationIds,
		status: canceled ? 'CANCELED' : 'default',
		stopId: context.stopId,
		// Position 0 means "the trip starts here": only say so when it is known.
		stopSequence: context.call?.index ?? Math.max(1, arrival.stop_sequence),
		totalStopsInTrip: context.call?.total ?? 0,
		tripHeadsign: arrival.headsign,
		tripId,
		tripStatus: hasStatus
			? obaTripStatus({
					// The vehicle can still be finishing an earlier trip.
					activeTripId:
						vehicle && vehicle.trip_id !== arrival.trip_id
							? scopeId(regionId, vehicle.trip_id)
							: tripId,
					serviceDate,
					canceled,
					nextStop: vehicle?.next_place_id ? scopeId(regionId, vehicle.next_place_id) : '',
					occupancy: arrival.occupancy,
					// A vehicle that is placed is live, even with no prediction for this stop.
					predicted: predicted || vehicle !== null,
					scheduleDeviation: deviation,
					situationIds: context.situationIds,
					vehicle,
					vehicleId
				})
			: null,
		vehicleId
	};
}

/**
 * Numbers each vehicle's trips at a stop so that a trip and the one its
 * vehicle runs next are consecutive, and no others are: `collapseLayovers`
 * (`$lib/arrivalFiltering`) joins the two rows of a bus that ends one trip
 * here and starts the next. The bundle doesn't number trips in a block.
 *
 * @param continues Whether the second arrival's trip is the one after the first's.
 */
export function blockTripSequences(
	arrivals: ArrivalItem[],
	continues: (first: ArrivalItem, second: ArrivalItem) => boolean
): Map<ArrivalItem, number> {
	const sequences = new Map<ArrivalItem, number>();
	const last = new Map<string, ArrivalItem>();
	for (const arrival of [...arrivals].sort((a, b) => a.scheduled_time - b.scheduled_time)) {
		const vehicle = vehicleKey(arrival);
		const previous = vehicle ? last.get(vehicle) : undefined;
		sequences.set(
			arrival,
			previous ? sequences.get(previous)! + (continues(previous, arrival) ? 1 : 2) : 0
		);
		if (vehicle) last.set(vehicle, arrival);
	}
	return sequences;
}

// Trips.

/** The line a trip follows, or straight ones between its stops when the feed has none. */
export function tripLine(details: TripDetails): Coordinate[] {
	return details.shape.length > 1 ? details.shape : details.stops;
}

export function obaShape(line: Coordinate[]) {
	return { length: line.length, levels: '', points: encodePolyline(line) };
}

/** What a trip's real-time data says of it now. */
export function statusOfTrip(
	index: RegionIndex,
	page: TripPage,
	now: number,
	extra: { situationIds?: string[]; vehicleId?: string } = {}
) {
	const { details, position } = page;
	const { stops, vehicle } = details;
	const canceled = details.status === 'Canceled';
	const scoped = (stop: TripStop | undefined) =>
		stop ? scopeId(index.regionId, stop.place_id) : '';

	const at = position.place?.index ?? position.passed;
	const closest = position.place ? stops[at] : undefined;
	const next = stops[position.place?.at_stop ? at + 1 : at] as TripStop | undefined;
	const predictedStop = stops
		.slice(at)
		.find((stop) => stop.predicted_arrival !== null || stop.predicted_departure !== null);
	const predictedTime = predictedStop?.predicted_arrival ?? predictedStop?.predicted_departure;
	const deviation =
		predictedStop && predictedTime
			? predictedTime -
				(predictedStop.predicted_arrival !== null
					? predictedStop.scheduled_arrival
					: predictedStop.scheduled_departure)
			: null;
	const secondsTo = (stop: TripStop | undefined) =>
		stop ? (stop.predicted_arrival ?? stop.scheduled_arrival + (deviation ?? 0)) - now : null;
	const live = !canceled && (vehicle !== null || deviation !== null);

	return obaTripStatus({
		activeTripId: scopeId(index.regionId, tripKey(details.trip_id, details.run_start_time)),
		serviceDate: serviceDateToMs(details.service_date, index.timeZone),
		canceled,
		closestStop: scoped(closest),
		closestStopTimeOffset: (live && secondsTo(closest)) || 0,
		frequency: obaFrequency(
			index,
			{ tripId: details.trip_id, serviceDate: details.service_date },
			details.frequency
		),
		nextStop: live ? scoped(next) : '',
		// Without a prediction there is only the schedule, which says nothing
		// about when this vehicle gets there.
		nextStopTimeOffset: live && deviation !== null && next ? Math.max(0, secondsTo(next)!) : null,
		predicted: live,
		scheduleDeviation: deviation,
		situationIds: extra.situationIds,
		vehicle,
		vehicleId: live ? extra.vehicleId : undefined
	});
}

export function obaTripSchedule(index: RegionIndex, details: TripDetails) {
	const { regionId, timeZone } = index;
	const start = serviceDateToMs(details.service_date, timeZone) / 1000;
	const adjacent = (trip: TripDetails['next_trip']) =>
		trip ? scopeId(regionId, trip.trip_id) : '';
	return {
		frequency: obaFrequency(
			index,
			{ tripId: details.trip_id, serviceDate: details.service_date },
			details.frequency
		),
		nextTripId: adjacent(details.next_trip),
		previousTripId: adjacent(details.previous_trip),
		stopTimes: details.stops.map((stop) => ({
			arrivalTime: stop.scheduled_arrival - start,
			departureTime: stop.scheduled_departure - start,
			distanceAlongTrip: 0,
			historicalOccupancy: '',
			stopHeadsign: '',
			stopId: scopeId(regionId, stop.place_id)
		})),
		timeZone: details.timezone
	};
}

// A route's stops.

export function obaStopsForRoute(index: RegionIndex, details: RouteDetails) {
	const { regionId } = index;
	const linesOf = (direction: RouteDetails['directions'][number]) => {
		const lines = direction.shapes.length > 0 ? direction.shapes : [direction.shape];
		const drawable = lines.filter((line) => line.length > 1);
		// The feed gives no line: straight ones between the stops.
		if (drawable.length === 0 && direction.stops.length > 1) return [obaShape(direction.stops)];
		return drawable.map(obaShape);
	};
	const directions = details.directions.map((direction) => ({
		direction,
		polylines: linesOf(direction),
		stopIds: direction.stops.map((stop) => scopeId(regionId, stop.id))
	}));
	const polylines = new Map(
		directions.flatMap(({ polylines }) => polylines.map((line) => [line.points, line]))
	);
	return {
		polylines: [...polylines.values()],
		routeId: scopeId(regionId, details.route.id),
		stopGroupings: [
			{
				ordered: true,
				stopGroups: directions.map(({ direction, polylines, stopIds }) => ({
					id: direction.id,
					name: { name: direction.headsign, names: [direction.headsign], type: 'destination' },
					polylines,
					stopIds
				})),
				type: 'direction'
			}
		],
		stopIds: [...new Set(directions.flatMap(({ stopIds }) => stopIds))]
	};
}

// Schedules.

export function obaStopSchedule(index: RegionIndex, schedule: StopSchedule) {
	const { regionId, timeZone } = index;
	const serviceDate = serviceDateToMs(schedule.date, timeZone);
	return {
		date: serviceDate,
		stopId: scopeId(regionId, schedule.stop_id),
		stopRouteSchedules: schedule.routes.map(({ route, headsigns }) => ({
			routeId: scopeId(regionId, route.id),
			stopRouteDirectionSchedules: headsigns.map((group) => ({
				scheduleFrequencies: group.frequencies.map((frequency) => ({
					endTime: milliseconds(frequency.end_time),
					headway: frequency.headway_secs,
					serviceDate,
					serviceId: '',
					startTime: milliseconds(frequency.start_time),
					tripId: scopeId(regionId, frequency.trip_id)
				})),
				scheduleStopTimes: group.departures.map((departure) => ({
					arrivalEnabled: true,
					arrivalTime: milliseconds(departure.time),
					departureEnabled: !departure.arrives_only,
					departureTime: milliseconds(departure.time),
					serviceId: '',
					stopHeadsign: '',
					// Its own, so `getScheduleForStop` needn't look trips up.
					tripHeadsign: group.headsign,
					tripId: scopeId(regionId, tripKey(departure.trip_id, departure.run_start_time))
				})),
				tripHeadsign: group.headsign
			}))
		}))
	};
}

export function obaRouteSchedule(index: RegionIndex, schedule: RouteSchedule) {
	const { regionId, timeZone } = index;
	const start = serviceDateToMs(schedule.date, timeZone) / 1000;
	return {
		routeId: scopeId(regionId, schedule.route.id),
		scheduleDate: start * 1000,
		serviceIds: [],
		stopTripGroupings: schedule.directions.map((direction) => ({
			directionId: direction.id,
			stopIds: [...new Set(direction.stops.map((stop) => scopeId(regionId, stop.id)))],
			tripHeadsigns: [direction.headsign],
			tripIds: direction.trips.map((trip) =>
				scopeId(regionId, tripKey(trip.trip_id, trip.run_start_time))
			),
			tripsWithStopTimes: direction.trips.map((trip) => ({
				stopTimes: trip.times.flatMap((time, i) =>
					time === null
						? []
						: [
								{
									arrivalEnabled: true,
									arrivalTime: time - start,
									departureEnabled: true,
									departureTime: time - start,
									serviceId: '',
									stopHeadsign: '',
									stopId: scopeId(regionId, direction.stops[i].id),
									tripId: scopeId(regionId, tripKey(trip.trip_id, trip.run_start_time))
								}
							]
				),
				tripId: scopeId(regionId, tripKey(trip.trip_id, trip.run_start_time))
			}))
		}))
	};
}
