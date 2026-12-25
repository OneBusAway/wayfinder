/* eslint-disable no-restricted-syntax */
import oba from '$lib/obaSdk.js';
import { bingGeocode, googleGeocode } from '$lib/geocoder';
import { getBoundsCache } from '$lib/serverCache.js';
import { getAgencyFilter, filterRoutes, filterStops } from '$lib/agencyFilter.js';

import { isHttpError } from '@sveltejs/kit';
import { serverSetting } from '$lib/pocket/mode';
import { isPocketMode } from '$lib/server/pocket/config';

import * as privateEnv from '$env/static/private';

import { env } from '$env/dynamic/private';

const geocoderProvider = privateEnv.PRIVATE_OBA_GEOCODER_PROVIDER;

let geocoderApiKey = env.PRIVATE_OBA_GEOCODER_API_KEY;

async function routeSearch(query) {
	const params = {
		lat: serverSetting('PUBLIC_OBA_REGION_CENTER_LAT'),
		lon: serverSetting('PUBLIC_OBA_REGION_CENTER_LNG'),
		query
	};
	return oba.routesForLocation.list(params);
}

async function stopSearch(query) {
	const params = {
		lat: serverSetting('PUBLIC_OBA_REGION_CENTER_LAT'),
		lon: serverSetting('PUBLIC_OBA_REGION_CENTER_LNG'),
		query
	};
	return oba.stopsForLocation.list(params);
}

/** Where a place may be: what the OneBusAway server covers, or the region being looked at. */
async function searchBounds() {
	if (!isPocketMode()) return getBoundsCache();
	const { contextBounds } = await import('$lib/server/pocket/places');
	return contextBounds();
}

async function locationSearch(query, bounds) {
	// A geocoder is optional in Pocket mode: the stops found say where they are.
	if (isPocketMode() && !geocoderApiKey) return null;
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
		const bounds = await searchBounds();

		const [routeResponse, stopResponse, locationResponse] = await Promise.all([
			routeSearch(searchInput),
			stopSearch(searchInput),
			locationSearch(searchInput, bounds)
		]);

		const agencyFilter = getAgencyFilter();
		const routes = filterRoutes(routeResponse?.data?.list, agencyFilter);
		const stops = filterStops(stopResponse?.data?.list, agencyFilter);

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
		if (isHttpError(error)) throw error;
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
