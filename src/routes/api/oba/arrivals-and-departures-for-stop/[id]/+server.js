/* eslint-disable no-restricted-syntax */
import { json } from '@sveltejs/kit';
import oba, { callOBA } from '$lib/obaSdk.js';
import { getAgencyFilter, filterByRouteId, filterStopReferences } from '$lib/agencyFilter.js';

/** @type {import('./$types').RequestHandler} */
export async function GET({ params, url }) {
	const stopID = params.id;

	// Optional time-window controls. `minutesAfter` lets the client request a
	// wider window ("load more arrivals"); both fall back to the OBA defaults
	// when absent or invalid.
	const query = {};
	const minutesAfter = Number(url.searchParams.get('minutesAfter'));
	const minutesBefore = Number(url.searchParams.get('minutesBefore'));
	if (Number.isInteger(minutesAfter) && minutesAfter > 0) {
		query.minutesAfter = minutesAfter;
	}
	if (Number.isInteger(minutesBefore) && minutesBefore > 0) {
		query.minutesBefore = minutesBefore;
	}

	const response = await callOBA(
		() => oba.arrivalAndDeparture.list(stopID, query),
		'arrivals-and-departures-for-stop'
	);

	const agencyFilter = getAgencyFilter();
	if (agencyFilter && response?.data) {
		if (response.data.entry?.arrivalsAndDepartures) {
			response.data.entry.arrivalsAndDepartures = filterByRouteId(
				response.data.entry.arrivalsAndDepartures,
				agencyFilter
			);
		}
		if (response.data.references) {
			response.data.references = filterStopReferences(response.data.references, agencyFilter);
		}
	}

	return json(response);
}
