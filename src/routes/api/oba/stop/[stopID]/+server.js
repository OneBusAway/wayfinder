/* eslint-disable no-restricted-syntax */
import { json } from '@sveltejs/kit';
import oba, { callOBA } from '$lib/obaSdk';
import { getAgencyFilter, filterStopRouteIds, filterStopReferences } from '$lib/agencyFilter.js';

/** @type {import('./$types').RequestHandler} */
export async function GET({ params }) {
	const stopID = params.stopID;
	const response = await callOBA(() => oba.stop.retrieve(stopID), 'stop');

	const agencyFilter = getAgencyFilter();
	if (agencyFilter && response?.data) {
		response.data = {
			...response.data,
			...(response.data.entry
				? { entry: filterStopRouteIds(response.data.entry, agencyFilter) }
				: {}),
			...(response.data.references
				? { references: filterStopReferences(response.data.references, agencyFilter) }
				: {})
		};
	}

	return json(response);
}
