/* eslint-disable no-restricted-syntax */
import oba from '$lib/obaSdk.js';
import { bingGeocode, googleGeocode } from '$lib/geocoder';
import { getBoundsCache } from '$lib/serverCache.js';
import { getAgencyFilter, filterRoutes, filterStops } from '$lib/agencyFilter.js';

import {
	PUBLIC_OBA_REGION_CENTER_LAT as centerLat,
	PUBLIC_OBA_REGION_CENTER_LNG as centerLng
} from '$env/static/public';

import { PRIVATE_OBA_GEOCODER_PROVIDER as geocoderProvider } from '$env/static/private';

import { env } from '$env/dynamic/private';

let geocoderApiKey = env.PRIVATE_OBA_GEOCODER_API_KEY;

async function routeSearch(query) {
	const params = {
		lat: centerLat,
		lon: centerLng,
		query
	};
	return oba.routesForLocation.list(params);
}

// stops-for-location matches the query against stop codes only.
async function stopCodeSearch(query) {
	const params = {
		lat: centerLat,
		lon: centerLng,
		query
	};
	return oba.stopsForLocation.list(params);
}

async function stopNameSearch(query) {
	try {
		return await oba.searchForStop.list({ input: query });
	} catch (error) {
		// The Java server answers 404 when no stop name matches.
		if (error?.status === 404) return null;
		throw error;
	}
}

function mergeStops(codeMatches, nameMatches) {
	const stops = new Map();
	for (const stop of [...(codeMatches ?? []), ...(nameMatches ?? [])]) {
		if (!stops.has(stop.id)) stops.set(stop.id, stop);
	}
	return [...stops.values()];
}

async function locationSearch(query, bounds) {
	if (geocoderProvider === 'google') {
		return googleGeocode({ apiKey: geocoderApiKey, query, bounds });
	} else if (geocoderProvider === 'bing') {
		return bingGeocode({ apiKey: geocoderApiKey, query, bounds });
	}
}

export async function GET({ url }) {
	const searchInput = url.searchParams.get('query')?.trim() ?? '';

	if (!searchInput) {
		return new Response(
			JSON.stringify({
				routes: [],
				stops: [],
				location: null,
				query: ''
			}),
			{ headers: { 'Content-Type': 'application/json' } }
		);
	}

	try {
		const bounds = getBoundsCache();

		const [routeResponse, codeResponse, nameResponse, locationResponse] = await Promise.all([
			routeSearch(searchInput),
			stopCodeSearch(searchInput),
			stopNameSearch(searchInput),
			locationSearch(searchInput, bounds)
		]);

		const agencyFilter = getAgencyFilter();
		const routes = filterRoutes(routeResponse?.data?.list, agencyFilter);
		const stops = filterStops(
			mergeStops(codeResponse?.data?.list, nameResponse?.data?.list),
			agencyFilter
		);

		return new Response(
			JSON.stringify({
				routes,
				stops,
				location: locationResponse,
				query: searchInput
			}),
			{ headers: { 'Content-Type': 'application/json' } }
		);
	} catch (error) {
		console.error('Search endpoint failure:', error);
		return new Response(
			JSON.stringify({
				error: 'Search failed',
				message: error instanceof Error ? error.message : String(error)
			}),
			{
				headers: { 'Content-Type': 'application/json' },
				status: 500
			}
		);
	}
}
