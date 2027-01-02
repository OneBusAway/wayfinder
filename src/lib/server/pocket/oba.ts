/**
 * The OneBusAway SDK's surface, answered from OneBusAway Pocket regions:
 * the methods Wayfinder calls, with the SDK's arguments and the REST API's
 * responses. `$lib/obaSdk` hands its callers this in Pocket mode, so API
 * routes and page loads don't know the difference.
 *
 * IDs say which region they are in. A search has no ID: it is made in the
 * region the rider is looking at (`contextRegionId`), and finds nothing when
 * no region is known.
 *
 * Whatever goes wrong is thrown as the HTTP error to answer with (`./errors`).
 */
import type { PocketBounds } from '$lib/pocket/types';
import { scopeId, splitId } from '$lib/pocket/ids';
import { SituationList, agencyWideAlerts, obaSituation } from './alerts';
import { contextRegionId } from './context';
import { notFound, throwHttpError } from './errors';
import { requirePocket } from './index';
import {
	ReferenceList,
	agencyOf,
	blockTripSequences,
	envelope,
	obaAgency,
	obaArrival,
	obaFrequency,
	obaRoute,
	obaRouteSchedule,
	obaShape,
	obaStop,
	obaStopSchedule,
	obaStopsForRoute,
	obaTrip,
	obaTripSchedule,
	placeOfTripStop,
	splitTripKey,
	statusOfTrip,
	tripKey,
	tripLine,
	tripOfShape,
	vehicleKey,
	type ObaRoute,
	type ObaStop,
	type RegionIndex
} from './obaShapes';
import type {
	AlertItem,
	ArrivalItem,
	RegionAlert,
	RouteDetails,
	RouteList,
	RouteSchedule,
	StopArrivals,
	StopList,
	StopSchedule,
	StopSummary,
	TripDetails,
	TripPage,
	VehicleItem
} from './records';
import { contextRegionIndex, regionIndex, routeCalls } from './regionIndex';
import {
	addDays,
	serviceDateAt,
	serviceDateFromIso,
	serviceDateFromMs,
	serviceDateToMs,
	toIsoDate
} from './time';

/** Regions looked in for one area of the map: more only overlap at its edges. */
const MAX_REGIONS = 4;
/** Stops one region answers with for one area, spread over it. */
const MAX_STOPS = 250;
const MAX_SEARCH_RESULTS = 100;
/** Degrees. A wider area would open bundles across a state to show unreadable dots. */
const MAX_SPAN = 1.5;
const DEFAULT_RADIUS_METERS = 500;
const METERS_PER_DEGREE = 111_320;
/** The API's own defaults. */
const DEFAULT_MINUTES_BEFORE = 5;
const DEFAULT_MINUTES_AFTER = 35;
/** How long an alert's details may hold up the arrivals it is shown with. */
const ALERT_DETAILS_TIMEOUT_MS = 1000;
/** A route's vehicles are asked for every 30 seconds by each rider looking at it. */
const ROUTE_TRIPS_FRESH_MS = 15_000;
const MAX_ROUTE_TRIPS = 200;

const nowSeconds = () => Math.floor(Date.now() / 1000);

type Flag = boolean | string | undefined;
const wanted = (flag: Flag) => String(flag ?? true) !== 'false';

interface LocationParams {
	lat?: number | string;
	lon?: number | string;
	latSpan?: number;
	lonSpan?: number;
	radius?: number;
	query?: string;
}

/** The region and bundle ID of an ID from the browser; answers 404 to any other. */
async function locate(scoped: string): Promise<{ index: RegionIndex; id: string }> {
	const split = splitId(scoped);
	const index = split && (await regionIndex(split.regionId));
	if (!split || !index) notFound();
	return { index, id: split.id };
}

// Stops and routes.

function boundsOf(params: LocationParams): PocketBounds | null {
	const lat = Number(params.lat);
	const lon = Number(params.lon);
	if (params.lat === undefined || params.lon === undefined || !isFinite(lat) || !isFinite(lon)) {
		return null;
	}
	let halfLat = Number(params.latSpan) / 2;
	let halfLon = Number(params.lonSpan) / 2;
	if (!(halfLat > 0 && halfLon > 0)) {
		const radius = Number(params.radius) || DEFAULT_RADIUS_METERS;
		halfLat = radius / METERS_PER_DEGREE;
		halfLon = halfLat / Math.max(0.01, Math.cos((lat * Math.PI) / 180));
	}
	return { north: lat + halfLat, south: lat - halfLat, east: lon + halfLon, west: lon - halfLon };
}

/**
 * Asks each region that `bounds` touches, nearest first. One that fails
 * leaves out only its own answer; if all do, that is an error.
 */
async function inRegionsAt<T>(
	bounds: PocketBounds,
	ask: (index: RegionIndex) => Promise<T>
): Promise<{ index: RegionIndex; answer: T }[]> {
	const pocket = await requirePocket();
	const regions = (await pocket.regionsIn(bounds)).slice(0, MAX_REGIONS);
	const answers = await Promise.allSettled(
		regions.map(async ({ id }) => {
			const index = await regionIndex(id);
			return index && { index, answer: await ask(index) };
		})
	);
	const failed = answers.filter((answer) => answer.status === 'rejected');
	if (failed.length > 0 && failed.length === answers.length) throw failed[0].reason;
	for (const { reason } of failed) console.error('[pocket] a region was left out:', reason);
	return answers.flatMap((answer) =>
		answer.status === 'fulfilled' && answer.value ? [answer.value] : []
	);
}

async function stopsForLocation(params: LocationParams = {}) {
	const references = new ReferenceList();
	const list: ObaStop[] = [];
	let limitExceeded = false;

	if (params.query) {
		const index = await contextRegionIndex();
		if (index) {
			const pocket = await requirePocket();
			const found = await pocket.call<StopList>(index.regionId, 'search_stops', {
				query: params.query,
				limit: MAX_SEARCH_RESULTS
			});
			limitExceeded = found.limit_exceeded;
			for (const stop of found.stops) {
				list.push(obaStop(index, stop));
				for (const routeId of stop.route_ids) references.routeId(index, routeId);
			}
		}
		return envelope({ limitExceeded, list, outOfRange: false }, references);
	}

	const bounds = boundsOf(params);
	if (!bounds) return envelope({ limitExceeded, list, outOfRange: false }, references);
	if (bounds.north - bounds.south > MAX_SPAN || bounds.east - bounds.west > MAX_SPAN) {
		return envelope({ limitExceeded: true, list, outOfRange: false }, references);
	}

	const pocket = await requirePocket();
	const answers = await inRegionsAt(bounds, (index) =>
		pocket.call<StopList>(index.regionId, 'stops_in_bounds', {
			min_lat: bounds.south,
			max_lat: bounds.north,
			min_lon: bounds.west,
			max_lon: bounds.east,
			max_count: MAX_STOPS
		})
	);
	// Regions can share an agency, whose stops have the same IDs in each. A
	// place they are both in can hold other agencies' stops too in one of them.
	const seen = new Set<string>();
	for (const { index, answer } of answers) {
		limitExceeded ||= answer.limit_exceeded;
		const fresh = answer.stops.filter((stop) => !stop.stop_ids.some((id) => seen.has(id)));
		for (const stop of fresh) {
			for (const id of stop.stop_ids) seen.add(id);
			list.push(obaStop(index, stop));
			for (const routeId of stop.route_ids) references.routeId(index, routeId);
		}
	}
	return envelope({ limitExceeded, list, outOfRange: answers.length === 0 }, references);
}

async function routesForLocation(params: LocationParams = {}) {
	const references = new ReferenceList();
	const list: ObaRoute[] = [];
	const pocket = await requirePocket();
	const seen = new Set<string>();
	const add = (index: RegionIndex, found: RouteList) => {
		for (const route of found.routes) {
			if (seen.has(route.id)) continue;
			seen.add(route.id);
			list.push(obaRoute(index, route));
			references.agency(index, agencyOf(index, route));
		}
		return found.limit_exceeded;
	};

	let limitExceeded = false;
	const bounds = boundsOf(params);
	if (params.query) {
		const index = await contextRegionIndex();
		if (index) {
			limitExceeded = add(
				index,
				await pocket.call<RouteList>(index.regionId, 'search_routes', {
					query: params.query,
					limit: MAX_SEARCH_RESULTS
				})
			);
		}
	} else if (bounds) {
		const answers = await inRegionsAt(bounds, (index) =>
			pocket.call<RouteList>(index.regionId, 'routes_near', {
				lat: Number(params.lat),
				lon: Number(params.lon),
				radius_m: Number(params.radius) || DEFAULT_RADIUS_METERS,
				max_count: MAX_SEARCH_RESULTS
			})
		);
		for (const { index, answer } of answers) limitExceeded = add(index, answer) || limitExceeded;
	}
	return envelope({ limitExceeded, list, outOfRange: false }, references);
}

async function agenciesWithCoverage() {
	const references = new ReferenceList();
	const pocket = await requirePocket();
	const regionId = contextRegionId();
	const index = regionId && (await regionIndex(regionId));
	const region = regionId && (await pocket.summary(regionId));
	if (!index || !region) return envelope({ limitExceeded: false, list: [] }, references);
	const { bounds, center } = region;
	const list = index.agencies.map((agency) => {
		references.agency(index, agency);
		// Only the whole region's area is known.
		return {
			agencyId: scopeId(index.regionId, agency.id),
			lat: center.lat,
			latSpan: bounds.north - bounds.south,
			lon: center.lng,
			lonSpan: bounds.east - bounds.west
		};
	});
	return envelope({ limitExceeded: false, list }, references);
}

async function routesForAgency(agencyId: string) {
	const { index, id } = await locate(agencyId);
	const agency = index.agencies.find((agency) => agency.id === id);
	if (!agency) notFound();
	const list = [...index.routes.values()]
		.filter((route) => agencyOf(index, route).id === id)
		.map((route) => obaRoute(index, route));
	return envelope({ limitExceeded: false, list }, new ReferenceList().agency(index, agency));
}

async function stopRecord(index: RegionIndex, id: string): Promise<StopSummary> {
	const pocket = await requirePocket();
	const stop = await pocket.call<StopSummary | null>(index.regionId, 'stop', { stop_id: id });
	return stop ?? notFound();
}

async function stop(stopId: string) {
	const { index, id } = await locate(stopId);
	const record = await stopRecord(index, id);
	const references = new ReferenceList();
	for (const routeId of record.route_ids) references.routeId(index, routeId);
	return envelope({ entry: obaStop(index, record) }, references);
}

async function stopsForRoute(routeId: string) {
	const { index, id } = await locate(routeId);
	const pocket = await requirePocket();
	const details = await pocket.call<RouteDetails | null>(index.regionId, 'route_details', {
		route_id: id
	});
	if (!details) notFound();
	const references = new ReferenceList().route(index, details.route);
	for (const { stops } of details.directions) {
		for (const stop of stops) references.stop(index, stop);
	}
	return envelope({ entry: obaStopsForRoute(index, details) }, references);
}

// Schedules.

function dateOf(index: RegionIndex, date: string | undefined): number {
	if (date === undefined) return serviceDateAt(nowSeconds(), index.timeZone);
	// A date that isn't one has no service.
	return serviceDateFromIso(date) ?? notFound();
}

async function scheduleForStop(stopId: string, query: { date?: string } = {}) {
	const { index, id } = await locate(stopId);
	const pocket = await requirePocket();
	// Before either read starts: a date that is refused here would leave the
	// other read with no one waiting for it, and its failure unhandled.
	const date = dateOf(index, query.date);
	const [record, schedule] = await Promise.all([
		stopRecord(index, id),
		pocket.call<StopSchedule | null>(index.regionId, 'stop_schedule', { stop_id: id, date })
	]);
	if (!schedule) notFound();
	const references = new ReferenceList().stop(index, record);
	for (const { route } of schedule.routes) references.route(index, route);
	return envelope({ entry: obaStopSchedule(index, schedule) }, references);
}

async function scheduleForRoute(routeId: string, query: { date?: string } = {}) {
	const { index, id } = await locate(routeId);
	const pocket = await requirePocket();
	const schedule = await pocket.call<RouteSchedule | null>(index.regionId, 'route_schedule', {
		route_id: id,
		date: dateOf(index, query.date)
	});
	if (!schedule) notFound();
	const references = new ReferenceList().route(index, schedule.route);
	for (const direction of schedule.directions) {
		for (const stop of direction.stops) references.stop(index, stop);
		for (const trip of direction.trips) {
			references.trip(index, {
				key: tripKey(trip.trip_id, trip.run_start_time),
				route: schedule.route,
				headsign: direction.headsign
			});
		}
	}
	return envelope({ entry: obaRouteSchedule(index, schedule) }, references);
}

// Real-time.

/**
 * What the region's list of alerts says of them, given a moment to arrive:
 * without it the alerts are shown all the same, saying less.
 */
async function situationsOf(index: RegionIndex, alerts: AlertItem[]): Promise<SituationList> {
	let known: RegionAlert[] = [];
	if (alerts.length > 0) {
		const pocket = await requirePocket();
		let timer: ReturnType<typeof setTimeout> | undefined;
		known = await Promise.race([
			pocket.callLive<RegionAlert[]>(index.regionId, 'alerts', { now: nowSeconds() }),
			new Promise<RegionAlert[]>((resolve) => {
				timer = setTimeout(() => resolve([]), ALERT_DETAILS_TIMEOUT_MS);
			})
		])
			.catch((error) => {
				console.error("[pocket] couldn't read the region's alerts:", error);
				return [];
			})
			.finally(() => clearTimeout(timer));
	}
	return new SituationList(index, alerts, known);
}

async function tripPage(
	index: RegionIndex,
	trip: { tripId: string; runStartTime: number | null },
	serviceDate: number,
	now: number
): Promise<TripPage | null> {
	const pocket = await requirePocket();
	return pocket.callLive<TripPage | null>(index.regionId, 'trip_details', {
		trip_id: trip.tripId,
		service_date: serviceDate,
		now,
		...(trip.runStartTime !== null && { run_start_time: trip.runStartTime })
	});
}

/**
 * The trips that run straight on from one listed at the same stop. Only a
 * vehicle's second trip after one that ends at the stop can be one.
 */
async function continuations(index: RegionIndex, arrivals: ArrivalItem[], now: number) {
	const byVehicle = new Map<string, ArrivalItem[]>();
	for (const arrival of arrivals) {
		const key = vehicleKey(arrival);
		if (!key) continue;
		byVehicle.set(key, [...(byVehicle.get(key) ?? []), arrival]);
	}
	const previousTrips = new Map<ArrivalItem, string | undefined>();
	for (const items of byVehicle.values()) {
		if (items.length < 2 || !items.some((item) => item.is_arrival)) continue;
		for (const item of items) {
			if (item.is_arrival) continue;
			const page = await tripPage(
				index,
				{ tripId: item.trip_id, runStartTime: item.run_start_time },
				item.service_date,
				now
			);
			previousTrips.set(item, page?.details.previous_trip?.trip_id);
		}
	}
	return (first: ArrivalItem, second: ArrivalItem) =>
		first.is_arrival && previousTrips.get(second) === first.trip_id;
}

/**
 * The vehicle making an arrival's trip, or the one named for it that is still
 * on an earlier trip.
 */
function vehicleOf(item: ArrivalItem, vehicles: VehicleItem[]): VehicleItem | null {
	const key = vehicleKey(item);
	// A headway trip runs many times a day, and nothing says which run a bus
	// without an ID is making.
	if (item.vehicle_id === null && item.run_start_time !== null) return null;
	const onTrip = vehicles.find(
		(vehicle) =>
			vehicle.vehicle_id === item.vehicle_id &&
			vehicle.trip_id === item.trip_id &&
			vehicle.service_date === item.service_date
	);
	return onTrip ?? vehicles.find((vehicle) => key !== null && vehicle.id === key) ?? null;
}

async function arrivals(
	stopId: string,
	query: { minutesBefore?: number; minutesAfter?: number } = {}
) {
	const { index, id } = await locate(stopId);
	const { regionId } = index;
	const pocket = await requirePocket();
	const now = nowSeconds();
	const [record, found] = await Promise.all([
		stopRecord(index, id),
		pocket.callLive<StopArrivals>(regionId, 'arrivals', {
			stop_id: id,
			now,
			minutes_before: query.minutesBefore ?? DEFAULT_MINUTES_BEFORE,
			minutes_after: query.minutesAfter ?? DEFAULT_MINUTES_AFTER
		})
	]);
	const items = found.arrivals;
	// Every route, not only those whose arrivals name a vehicle: a feed can place
	// a bus without giving it an ID.
	const routeIds = [...new Set(items.map((item) => item.route_id))];
	const [situations, vehicles, continues, calls] = await Promise.all([
		situationsOf(index, found.alerts),
		routeIds.length > 0
			? pocket.callLive<VehicleItem[]>(regionId, 'vehicles_for_routes', {
					route_ids: routeIds,
					now
				})
			: [],
		continuations(index, items, now),
		Promise.all(
			items.map(async (item) =>
				(await routeCalls(index, item.route_id, item.service_date)).find(item, id)
			)
		)
	]);
	const sequences = blockTripSequences(items, continues);
	const placed = items.map((item) => vehicleOf(item, vehicles));

	const references = new ReferenceList().stop(index, record);
	// The buses' statuses name their next stops, which the map's popups show.
	const nextStops = await Promise.all(
		[...new Set(placed.map((vehicle) => vehicle?.next_place_id))].map((placeId) =>
			placeId ? pocket.call<StopSummary | null>(regionId, 'stop', { stop_id: placeId }) : null
		)
	);
	for (const nextStop of nextStops) {
		if (nextStop) references.stop(index, nextStop);
	}
	for (const situation of situations.situations) references.situation(situation);
	const scopedStopId = scopeId(regionId, id);
	const arrivalsAndDepartures = items.map((item, i) => {
		const route = index.routes.get(item.route_id);
		if (route) {
			const key = tripKey(item.trip_id, item.run_start_time);
			references.trip(index, { key, route, headsign: item.headsign });
		}
		return obaArrival(index, item, {
			stopId: scopedStopId,
			call: calls[i],
			vehicle: placed[i],
			situationIds: situations.forRoute(item.route_id),
			blockTripSequence: sequences.get(item) ?? 0
		});
	});
	return envelope(
		{
			entry: {
				arrivalsAndDepartures,
				limitExceeded: false,
				nearbyStopIds: [],
				situationIds: situations.ids,
				stopId: scopedStopId,
				// Not in the OneBusAway API: the last day of the schedule here, once it has ended.
				scheduleRanOutOn: found.ran_out_on ? toIsoDate(found.ran_out_on) : null
			}
		},
		references
	);
}

/** Whether the trip is under way at `now`. */
function isRunning(details: TripDetails, now: number): boolean {
	const first = details.stops[0];
	const last = details.stops.at(-1);
	return (
		details.vehicle !== null ||
		(first !== undefined &&
			last !== undefined &&
			first.scheduled_departure <= now &&
			now <= (last.predicted_arrival ?? last.scheduled_arrival))
	);
}

/**
 * The trip on a service day, or without one on the day it is under way: a
 * night bus that left at 11:50 PM is still yesterday's.
 */
async function findTrip(
	index: RegionIndex,
	key: string,
	serviceDate: number | null,
	now: number
): Promise<TripPage> {
	const trip = splitTripKey(key);
	if (serviceDate !== null) return (await tripPage(index, trip, serviceDate, now)) ?? notFound();
	const today = serviceDateAt(now, index.timeZone);
	let fallback: TripPage | null = null;
	for (const day of [today, addDays(today, -1), addDays(today, 1)]) {
		const page = await tripPage(index, trip, day, now);
		if (page && isRunning(page.details, now)) return page;
		fallback ??= page;
	}
	return fallback ?? notFound();
}

const refOf = (details: TripDetails) => ({
	key: tripKey(details.trip_id, details.run_start_time),
	route: details.route,
	headsign: details.headsign
});

interface TripQuery {
	serviceDate?: number | string;
	vehicleId?: string;
	includeTrip?: Flag;
	includeSchedule?: Flag;
	includeStatus?: Flag;
}

/** One trip's entry, adding what it names to `references`. */
function tripEntry(
	index: RegionIndex,
	page: TripPage,
	now: number,
	query: TripQuery,
	situationIds: string[],
	references: ReferenceList
) {
	const { details } = page;
	const trip = { tripId: details.trip_id, serviceDate: details.service_date };
	if (wanted(query.includeTrip)) references.trip(index, refOf(details));
	else references.route(index, details.route);
	if (wanted(query.includeSchedule)) {
		for (const stop of details.stops) {
			references.stop(index, placeOfTripStop(stop, details.route.id));
		}
		for (const adjacent of [details.previous_trip, details.next_trip]) {
			if (!adjacent || !wanted(query.includeTrip)) continue;
			references.trip(index, {
				key: adjacent.trip_id,
				route: adjacent.route,
				headsign: adjacent.headsign
			});
		}
	}
	return {
		frequency: obaFrequency(index, trip, details.frequency),
		schedule: wanted(query.includeSchedule) ? obaTripSchedule(index, details) : null,
		serviceDate: serviceDateToMs(details.service_date, index.timeZone),
		situationIds,
		status: wanted(query.includeStatus)
			? statusOfTrip(index, page, now, { situationIds, vehicleId: query.vehicleId })
			: null,
		tripId: scopeId(index.regionId, tripKey(details.trip_id, details.run_start_time))
	};
}

async function tripDetails(tripId: string, query: TripQuery = {}) {
	const { index, id } = await locate(tripId);
	const now = nowSeconds();
	const ms = Number(query.serviceDate ?? NaN);
	const serviceDate =
		Number.isFinite(ms) && ms > 0 && ms < 8e15 ? serviceDateFromMs(ms, index.timeZone) : null;
	const page = await findTrip(index, id, serviceDate, now);
	const situations = await situationsOf(index, page.details.alerts);
	const references = new ReferenceList();
	for (const situation of situations.situations) references.situation(situation);
	const entry = tripEntry(index, page, now, query, situations.ids, references);
	return envelope({ entry }, references);
}

async function trip(tripId: string) {
	const { index, id } = await locate(tripId);
	const { details } = await findTrip(index, id, null, nowSeconds());
	const references = new ReferenceList().route(index, details.route);
	return envelope({ entry: obaTrip(index, refOf(details)) }, references);
}

async function shape(shapeId: string) {
	const { index, id } = await locate(shapeId);
	const key = tripOfShape(id);
	if (key === null) notFound();
	const { details } = await findTrip(index, key, null, nowSeconds());
	return envelope({ entry: obaShape(tripLine(details)) }, new ReferenceList());
}

interface RouteTrips {
	index: RegionIndex;
	at: number;
	now: number;
	pages: Promise<TripPage[]>;
}
const routeTrips = new Map<string, RouteTrips>();

/** The trips of a route's vehicles, each with where it is and how late. */
async function readRouteTrips(index: RegionIndex, routeId: string, now: number) {
	const pocket = await requirePocket();
	const vehicles = await pocket.callLive<VehicleItem[]>(index.regionId, 'vehicles_for_routes', {
		route_ids: [routeId],
		now
	});
	const pages: TripPage[] = [];
	for (const vehicle of vehicles) {
		const trip = { tripId: vehicle.trip_id, runStartTime: null };
		const page = await tripPage(index, trip, vehicle.service_date, now);
		// The line is long and nothing reads it here: not kept with the rest.
		if (page) pages.push({ ...page, details: { ...page.details, vehicle, shape: [] } });
		// A busy route has dozens: let other riders' requests in between.
		await new Promise((resolve) => setImmediate(resolve));
	}
	return pages;
}

async function tripsForRoute(routeId: string, query: TripQuery = {}) {
	const { index, id } = await locate(routeId);
	const route = index.routes.get(id);
	if (!route) notFound();

	let trips = routeTrips.get(routeId);
	if (trips?.index !== index || Date.now() - trips.at > ROUTE_TRIPS_FRESH_MS) {
		const now = nowSeconds();
		trips = { index, at: Date.now(), now, pages: readRouteTrips(index, id, now) };
		trips.pages.catch(() => routeTrips.delete(routeId));
		routeTrips.delete(routeId);
		for (const [key, { at }] of routeTrips) {
			if (Date.now() - at > ROUTE_TRIPS_FRESH_MS) routeTrips.delete(key);
		}
		while (routeTrips.size >= MAX_ROUTE_TRIPS) {
			routeTrips.delete(routeTrips.keys().next().value as string);
		}
		routeTrips.set(routeId, trips);
	}

	const references = new ReferenceList().route(index, route);
	const list = [];
	for (const page of await trips.pages) {
		const { stops } = page.details;
		if (!wanted(query.includeSchedule)) {
			// The status still names stops: the ones it can.
			const at = page.position.place?.index ?? page.position.passed;
			for (const stop of stops.slice(at, at + 2)) {
				references.stop(index, placeOfTripStop(stop, id));
			}
		}
		// `includeTrip` isn't this method's: the trips always come with it.
		list.push(tripEntry(index, page, trips.now, { ...query, includeTrip: true }, [], references));
	}
	return envelope({ limitExceeded: false, list, outOfRange: false }, references);
}

/** `run`, throwing what goes wrong as the HTTP error to answer with. */
function answering<Args extends unknown[], T>(run: (...args: Args) => Promise<T>) {
	return async (...args: Args): Promise<T> => {
		try {
			return await run(...args);
		} catch (error) {
			throwHttpError(error);
		}
	};
}

/** Every route of the region the rider is looking at, each with its agency. */
export const contextRoutes = answering(async () => {
	const index = await contextRegionIndex();
	return [...(index?.routes.values() ?? [])].map((route) => ({
		...obaRoute(index!, route),
		agencyInfo: obaAgency(index!, agencyOf(index!, route))
	}));
});

/** That region's alerts about whole agencies, as situations. */
export const contextAgencyAlerts = answering(async () => {
	const index = await contextRegionIndex();
	if (!index) return [];
	const pocket = await requirePocket();
	const now = nowSeconds();
	const alerts = agencyWideAlerts(
		await pocket.callLive<RegionAlert[]>(index.regionId, 'alerts', { now }),
		now
	);
	return alerts.map((alert) => {
		// Two feeds can use one ID, and pages need each situation's to be its own.
		const id = scopeId(index.regionId, `${alert.feed_key}.${alert.alert.id}`);
		return obaSituation(index, id, alert.alert, alert);
	});
});

export const pocketOba = {
	agenciesWithCoverage: { list: answering(agenciesWithCoverage) },
	arrivalAndDeparture: { list: answering(arrivals) },
	routesForAgency: { list: answering(routesForAgency) },
	routesForLocation: { list: answering(routesForLocation) },
	scheduleForRoute: { retrieve: answering(scheduleForRoute) },
	scheduleForStop: { retrieve: answering(scheduleForStop) },
	shape: { retrieve: answering(shape) },
	stop: { retrieve: answering(stop) },
	stopsForLocation: { list: answering(stopsForLocation) },
	stopsForRoute: { list: answering(stopsForRoute) },
	trip: { retrieve: answering(trip) },
	tripDetails: { retrieve: answering(tripDetails) },
	tripsForRoute: { list: answering(tripsForRoute) }
};
