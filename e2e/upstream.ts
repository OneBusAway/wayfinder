/**
 * Stands in for the OneBusAway and OpenTripPlanner servers, with the same answers
 * at any hour. The app's own server-side routes run for real against it.
 */
import { createServer } from 'node:http';
import PolylineUtil from 'polyline-encoded';
import { CENTER, UPSTREAM_PORT } from './env.ts';

const MINUTE = 60_000;
const at = (north: number, east: number) => ({ lat: CENTER.lat + north, lon: CENTER.lon + east });

const agency = {
	id: '1',
	name: 'Test Transit',
	timezone: 'America/Los_Angeles',
	url: 'https://transit.example.test',
	lang: 'en',
	phone: '',
	disclaimer: '',
	email: '',
	fareUrl: '',
	privateService: false
};

const route = {
	id: '1_10',
	agencyId: '1',
	shortName: '10',
	nullSafeShortName: '10',
	longName: 'Campus Loop',
	description: '',
	color: 'FF00FF',
	textColor: '000000',
	type: 3,
	url: ''
};

const stop = (code: string, name: string, direction: string, position: object) => ({
	id: `1_${code}`,
	code,
	name,
	direction,
	...position,
	locationType: 0,
	parent: '',
	routeIds: [route.id],
	staticRouteIds: [route.id],
	wheelchairBoarding: 'ACCESSIBLE'
});
// The first is on the route's line, which is in sight when the stop is open.
const stops = [
	stop('100', 'Library Walk', 'N', at(0.006, 0.002)),
	stop('200', 'Medical Center', 'S', at(-0.004, 0.012))
];

// A square around the middle of the map, so that whatever is at its center is clear of its line.
const loop = [at(0.006, -0.006), at(0.006, 0.014), at(-0.006, 0.014), at(-0.006, -0.006)];
const polyline = {
	points: PolylineUtil.encode([...loop, loop[0]].map(({ lat, lon }) => [lat, lon])),
	length: 5,
	levels: ''
};
const busPosition = at(0, 0.004);

const trip = {
	id: '1_trip',
	routeId: route.id,
	tripHeadsign: 'Downtown',
	directionId: '0',
	blockId: '1_block',
	serviceId: '1_weekday',
	shapeId: '1_shape'
};

function references() {
	return {
		agencies: [agency],
		routes: [route],
		situations: [],
		stopTimes: [],
		stops,
		trips: [trip]
	};
}

function serviceDate() {
	return new Date().setHours(0, 0, 0, 0);
}

function tripStatus() {
	const updated = Date.now() - 10_000;
	return {
		activeTripId: trip.id,
		vehicleId: '1_4242',
		predicted: true,
		status: 'SCHEDULED',
		phase: 'in_progress',
		scheduleDeviation: 120,
		position: busPosition,
		lastKnownLocation: busPosition,
		orientation: 90,
		lastKnownOrientation: 90,
		lastUpdateTime: updated,
		lastLocationUpdateTime: updated,
		nextStop: '1_100',
		nextStopTimeOffset: 90,
		closestStop: '1_100',
		closestStopTimeOffset: 90,
		occupancyStatus: '',
		serviceDate: serviceDate(),
		situationIds: []
	};
}

function arrival(stopId: string) {
	const time = Date.now() + 60 * MINUTE;
	return {
		arrivalEnabled: true,
		departureEnabled: true,
		blockTripSequence: 0,
		numberOfStopsAway: 3,
		distanceFromStop: 2000,
		predicted: false,
		predictedArrivalTime: 0,
		predictedDepartureTime: 0,
		scheduledArrivalTime: time,
		scheduledDepartureTime: time,
		routeId: route.id,
		routeShortName: route.shortName,
		routeLongName: route.longName,
		tripId: trip.id,
		tripHeadsign: trip.tripHeadsign,
		serviceDate: serviceDate(),
		stopId,
		stopSequence: 0,
		totalStopsInTrip: 2,
		lastUpdateTime: 0,
		situationIds: [],
		status: 'default',
		tripStatus: null
	};
}

const entry = (value: object) => ({ entry: value, references: references() });
const list = (value: object[]) => ({
	list: value,
	limitExceeded: false,
	outOfRange: false,
	references: references()
});

/** The `data` of a OneBusAway response, or null for a 404. */
function oneBusAway(method: string, id: string, query: URLSearchParams): object | null {
	switch (method) {
		case 'agencies-with-coverage':
			return list([{ agencyId: agency.id, ...CENTER, latSpan: 0.1, lonSpan: 0.1 }]);
		case 'routes-for-agency':
			return list([route]);
		case 'stops-for-location':
			return list(
				query.has('query') ? stops.filter(({ code }) => code === query.get('query')) : stops
			);
		case 'routes-for-location':
			return list(query.get('query') === route.shortName ? [route] : []);
		case 'stop': {
			const found = stops.find((candidate) => candidate.id === id);
			return found ? entry(found) : null;
		}
		case 'arrivals-and-departures-for-stop':
			return entry({
				stopId: id,
				arrivalsAndDepartures: [arrival(id)],
				nearbyStopIds: [],
				situationIds: []
			});
		case 'trip-details':
			return entry({
				tripId: trip.id,
				serviceDate: serviceDate(),
				frequency: null,
				situationIds: [],
				schedule: {
					timeZone: agency.timezone,
					stopTimes: stops.map(({ id: stopId }, index) => ({
						stopId,
						arrivalTime: 36_000 + index * 600,
						departureTime: 36_000 + index * 600,
						distanceAlongTrip: index * 1000
					}))
				}
			});
		case 'trips-for-route':
			return list([{ tripId: trip.id, serviceDate: serviceDate(), status: tripStatus() }]);
		case 'stops-for-route':
			return entry({
				routeId: route.id,
				polylines: [polyline],
				stopIds: stops.map((each) => each.id),
				stopGroupings: [
					{
						ordered: true,
						type: 'direction',
						stopGroups: [
							{
								id: '0',
								name: { name: trip.tripHeadsign, names: [trip.tripHeadsign], type: 'destination' },
								polylines: [polyline],
								stopIds: stops.map((each) => each.id)
							}
						]
					}
				]
			});
		case 'shape':
			return entry(polyline);
		default:
			return null;
	}
}

function tripPlan() {
	const startTime = Date.now() + 10 * MINUTE;
	const endTime = startTime + 12 * MINUTE;
	const [from, to] = stops.map(({ name, lat, lon }) => ({ name, lat, lon }));
	return {
		plan: {
			date: startTime,
			from,
			to,
			itineraries: [
				{
					duration: 720,
					startTime,
					endTime,
					walkTime: 0,
					transitTime: 720,
					waitingTime: 0,
					walkDistance: 0,
					transfers: 0,
					legs: [
						{
							mode: 'BUS',
							transitLeg: true,
							startTime,
							endTime,
							duration: 720,
							distance: 2000,
							from: { ...from, departure: startTime },
							to: { ...to, arrival: endTime },
							route: route.shortName,
							routeId: route.id,
							routeShortName: route.shortName,
							routeLongName: route.longName,
							routeColor: route.color,
							routeTextColor: route.textColor,
							headsign: trip.tripHeadsign,
							agencyName: agency.name,
							legGeometry: polyline,
							intermediateStops: [],
							steps: []
						}
					]
				}
			]
		}
	};
}

createServer((request, response) => {
	const url = new URL(request.url ?? '/', 'http://localhost');
	const answer = (status: number, body: object) => {
		response.writeHead(status, { 'Content-Type': 'application/json' });
		response.end(JSON.stringify(body));
	};

	if (url.pathname === '/health') return answer(200, {});
	if (url.pathname === '/otp') return answer(200, { version: { major: 1 } });
	if (url.pathname === '/otp/routers/default/plan') return answer(200, tripPlan());

	const call = /^\/api\/where\/([^/]+?)(?:\/(.+?))?\.json$/.exec(url.pathname);
	const data = call && oneBusAway(call[1], decodeURIComponent(call[2] ?? ''), url.searchParams);
	const code = data ? 200 : 404;
	answer(code, {
		code,
		currentTime: Date.now(),
		text: data ? 'OK' : 'not found',
		version: 2,
		data
	});
}).listen(UPSTREAM_PORT);
