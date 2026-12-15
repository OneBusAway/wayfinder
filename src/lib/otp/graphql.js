/* eslint-disable no-restricted-syntax */
import { error } from '@sveltejs/kit';
import { convertToISO8601 } from '$lib/dateTimeFormat';

const GRAPHQL_QUERY = `
query planTrip(
  $origin: PlanLabeledLocationInput!,
  $destination: PlanLabeledLocationInput!,
  $dateTime: PlanDateTimeInput!,
  $modes: PlanModesInput,
  $wheelchair: Boolean
) {
  planConnection(
    origin: $origin,
    destination: $destination,
    dateTime: $dateTime,
    modes: $modes,
    preferences: { accessibility: { wheelchair: { enabled: $wheelchair } } }
  ) {
    edges {
      node {
        start
        end
        legs {
          mode
          duration
          distance
          headsign
          interlineWithPreviousLeg
          from {
            name
            lat
            lon
            departure { scheduledTime estimated { time } }
          }
          to {
            name
            lat
            lon
            arrival { scheduledTime estimated { time } }
          }
          intermediatePlaces {
            name
            lat
            lon
            arrival { scheduledTime estimated { time } }
            departure { scheduledTime estimated { time } }
          }
          route { shortName longName color textColor }
          legGeometry { points }
          steps { relativeDirection streetName bogusName distance absoluteDirection }
        }
      }
    }
  }
}`;

/**
 * @typedef {Object} GraphQLPlanPlace
 * @property {string|null} [name]
 * @property {number|null} [lat]
 * @property {number|null} [lon]
 * @property {{ scheduledTime?: string|null, estimated?: { time?: string|null }|null }|null} [departure]
 * @property {{ scheduledTime?: string|null, estimated?: { time?: string|null }|null }|null} [arrival]
 */

/**
 * @typedef {Object} GraphQLPlanLeg
 * @property {string} mode
 * @property {number|{total?: number|null}|null} [duration]
 * @property {number} distance
 * @property {string|null} [headsign]
 * @property {boolean|null} [interlineWithPreviousLeg]
 * @property {GraphQLPlanPlace|null} [from]
 * @property {GraphQLPlanPlace|null} [to]
 * @property {(GraphQLPlanPlace|null)[]|null} [intermediatePlaces] - Null for non-transit legs
 * @property {{ shortName?: string|null, longName?: string|null, color?: string|null, textColor?: string|null }|null} [route]
 * @property {{ points?: string|null }|null} [legGeometry]
 * @property {import('$lib/types').ItineraryStep[]|null} [steps]
 */

/**
 * @typedef {Object} GraphQLPlanNode
 * @property {string} start
 * @property {string} end
 * @property {GraphQLPlanLeg[]} legs
 */

/**
 * @typedef {Object} GraphQLPlanResponse
 * @property {{ planConnection?: { edges?: { node: GraphQLPlanNode }[]|null }|null }|null} [data]
 * @property {{ message?: string|null }[]|null} [errors]
 */

/**
 * A LegTime as epoch milliseconds, preferring the real-time estimate.
 *
 * @param {GraphQLPlanPlace['arrival']} legTime
 * @returns {number|undefined}
 */
function legTimeToMs(legTime) {
	const time = legTime?.estimated?.time || legTime?.scheduledTime;
	return time ? new Date(time).getTime() : undefined;
}

// Values of OTP 2.x's `TransitMode` enum
const TRANSIT_MODES = new Set([
	'AIRPLANE',
	'BUS',
	'CABLE_CAR',
	'CARPOOL',
	'COACH',
	'FERRY',
	'FUNICULAR',
	'GONDOLA',
	'MONORAIL',
	'RAIL',
	'SNOW_AND_ICE',
	'SUBWAY',
	'TAXI',
	'TRAM',
	'TROLLEYBUS'
]);

/**
 * Convert comma-separated mode string (e.g. "TRANSIT,WALK") to GraphQL modes input.
 * When "TRANSIT" is present, transit modes are left unset so OTP uses all of them.
 * Individual transit modes can also be specified directly for finer control.
 * With no transit requested at all, only a direct (street) search is done; OTP
 * would otherwise treat unset transit modes as "all of them".
 *
 * @param {string} modeString - Comma-separated transport modes
 * @returns {{ direct: string[], directOnly?: boolean, transit?: { transit: Array<{mode: string}> } }}
 */
function convertModesToGraphQL(modeString) {
	const modes = modeString.split(',').map((m) => m.trim().toUpperCase());

	const hasTransit = modes.includes('TRANSIT');
	const hasWalk = modes.includes('WALK');
	const hasBicycle = modes.includes('BICYCLE');

	const direct = [];
	if (hasWalk) direct.push('WALK');
	if (hasBicycle) direct.push('BICYCLE');

	const result = { direct };

	if (!hasTransit) {
		const transitModes = modes.filter((m) => TRANSIT_MODES.has(m)).map((mode) => ({ mode }));
		if (transitModes.length > 0) {
			result.transit = { transit: transitModes };
		} else if (direct.length > 0) {
			result.directOnly = true;
		}
	}

	return result;
}

/**
 * Build GraphQL variables from the collected query parameters.
 *
 * @param {Object} params - Parameter object. Uses: fromPlace, toPlace, date,
 *   time, timeZone, mode, arriveBy, wheelchair (all strings). Remaining
 *   REST-specific params (maxWalkDistance, showIntermediateStops,
 *   transferPenalty) are not mapped to the GraphQL schema and are ignored here.
 * @returns {Object} GraphQL variables matching the planTrip query signature
 * @throws {HttpError} 400 if coordinates or date/time format is invalid
 */
function buildGraphQLVariables(params) {
	const fromParts = params.fromPlace.split(',').map(Number);
	const toParts = params.toPlace.split(',').map(Number);

	if (fromParts.length !== 2 || fromParts.some(isNaN)) {
		throw error(
			400,
			`Invalid fromPlace coordinate format: "${params.fromPlace}". Expected "lat,lon".`
		);
	}
	if (toParts.length !== 2 || toParts.some(isNaN)) {
		throw error(400, `Invalid toPlace coordinate format: "${params.toPlace}". Expected "lat,lon".`);
	}

	const [fromLat, fromLon] = fromParts;
	const [toLat, toLon] = toParts;

	const isoDateTime = convertToISO8601(params.date, params.time, params.timeZone);
	if (!isoDateTime) {
		throw error(
			400,
			`Invalid date/time format: date="${params.date}", time="${params.time}". Expected date as MM-DD-YYYY and time as h:mm AM/PM.`
		);
	}

	const dateTime = {};
	if (params.arriveBy === 'true') {
		dateTime.latestArrival = isoDateTime;
	} else {
		dateTime.earliestDeparture = isoDateTime;
	}

	return {
		origin: {
			location: { coordinate: { latitude: fromLat, longitude: fromLon } }
		},
		destination: {
			location: { coordinate: { latitude: toLat, longitude: toLon } }
		},
		dateTime,
		modes: convertModesToGraphQL(params.mode),
		wheelchair: params.wheelchair === 'true'
	};
}

export function buildGraphQLQueryBody(params) {
	const variables = buildGraphQLVariables(params);
	return { query: GRAPHQL_QUERY, variables };
}

/**
 * Map a GraphQL planConnection response to the REST-style plan shape
 * ({ plan: { itineraries: [...] } }) so downstream components can consume
 * either API version without changes.
 *
 * @param {GraphQLPlanResponse} graphqlData - Raw response from OTP GraphQL.
 * @returns {import('$lib/types').TripPlanResponse}
 */
export function mapGraphQLResponse(graphqlData) {
	// GraphQL can return both data and errors for partial results;
	// only treat as an error when there is no usable data at all.
	if (graphqlData.errors?.length && !graphqlData.data) {
		return {
			error: {
				id: 'GRAPHQL_ERROR',
				msg: graphqlData.errors[0]?.message || 'Unknown GraphQL error'
			}
		};
	}

	// Log partial errors — these might indicate deprecations, rate limits,
	// or incomplete results
	if (graphqlData.errors?.length && graphqlData.data) {
		console.warn(
			'GraphQL returned partial errors alongside data:',
			graphqlData.errors.map((e) => e.message).join('; ')
		);
	}

	if (!graphqlData.data?.planConnection) {
		return {
			error: {
				id: 'GRAPHQL_ERROR',
				msg: 'Unexpected response structure from trip planning server'
			}
		};
	}

	const edges = graphqlData.data.planConnection.edges || [];

	const itineraries = edges.map(({ node }) => {
		const startTime = new Date(node.start).getTime();
		const endTime = new Date(node.end).getTime();
		const duration = (endTime - startTime) / 1000;

		const legs = node.legs.map((leg) => {
			const legDuration =
				typeof leg.duration === 'number' ? leg.duration : (leg.duration?.total ?? 0);

			const fromTime = leg.from?.departure?.estimated?.time || leg.from?.departure?.scheduledTime;
			const toTime = leg.to?.arrival?.estimated?.time || leg.to?.arrival?.scheduledTime;

			const mapped = {
				mode: leg.mode,
				duration: legDuration,
				distance: leg.distance,
				headsign: leg.headsign || null,
				from: {
					name: leg.from?.name,
					lat: leg.from?.lat,
					lon: leg.from?.lon
				},
				to: {
					name: leg.to?.name,
					lat: leg.to?.lat,
					lon: leg.to?.lon
				},
				legGeometry: leg.legGeometry || { points: '' },
				steps: leg.steps || [],
				interlineWithPreviousLeg: leg.interlineWithPreviousLeg || false
			};

			if (fromTime) mapped.startTime = new Date(fromTime).getTime();
			if (toTime) mapped.endTime = new Date(toTime).getTime();
			if (leg.intermediatePlaces?.length) {
				// Same shape as OTP 1.x `intermediateStops` (times in epoch ms)
				mapped.intermediateStops = leg.intermediatePlaces.filter(Boolean).map((place) => ({
					name: place.name,
					lat: place.lat,
					lon: place.lon,
					arrival: legTimeToMs(place.arrival),
					departure: legTimeToMs(place.departure)
				}));
			}
			if (leg.route) {
				mapped.routeShortName = leg.route.shortName;
				mapped.routeLongName = leg.route.longName;
				if (leg.route.color) mapped.routeColor = leg.route.color;
				if (leg.route.textColor) mapped.routeTextColor = leg.route.textColor;
			}

			return mapped;
		});

		return { startTime, endTime, duration, legs };
	});

	return { plan: { itineraries } };
}
