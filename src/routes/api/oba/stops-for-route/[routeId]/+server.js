/* eslint-disable no-restricted-syntax */
import { json } from '@sveltejs/kit';
import oba, { callOBA } from '$lib/obaSdk.js';
import { getAgencyFilter, filterStopReferences } from '$lib/agencyFilter.js';

/** @type {import('./$types').RequestHandler} */
export async function GET({ params }) {
	const routeId = params.routeId;
	const response = await callOBA(() => oba.stopsForRoute.list(routeId), 'stops-for-route');

	const agencyFilter = getAgencyFilter();
	if (agencyFilter && response?.data?.references) {
		response.data.references = filterStopReferences(response.data.references, agencyFilter);
	}

	return json(response);
}
