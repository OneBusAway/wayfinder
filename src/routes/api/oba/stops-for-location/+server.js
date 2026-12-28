/* eslint-disable no-restricted-syntax */
import { json } from '@sveltejs/kit';
import oba, { callOBA } from '$lib/obaSdk';
import { getAgencyFilter, filterStops, filterStopReferences } from '$lib/agencyFilter.js';
import { parseLocationQuery } from '$lib/onDemand/params.js';

/** @type {import('./$types').RequestHandler} */
export async function GET({ url }) {
	const parsed = parseLocationQuery(url.searchParams, {
		lonParam: 'lng',
		lonSpanParam: 'lngSpan',
		supportsGeometryDetail: false
	});
	if ('error' in parsed) {
		return json({ error: parsed.error }, { status: 400 });
	}

	const response = await callOBA(
		() => oba.stopsForLocation.list(parsed.params),
		'stops-for-location'
	);

	const agencyFilter = getAgencyFilter();
	if (agencyFilter && response?.data) {
		if (response.data.list) {
			response.data.list = filterStops(response.data.list, agencyFilter);
		}
		if (response.data.references) {
			response.data.references = filterStopReferences(response.data.references, agencyFilter);
		}
	}

	return json(response);
}
