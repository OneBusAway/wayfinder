/* eslint-disable no-restricted-syntax */
import { bingGeocode, googleGeocode } from '$lib/geocoder';
import { getBoundsCache } from '$lib/serverCache.js';

import * as privateEnv from '$env/static/private';
import { error, json } from '@sveltejs/kit';

import { env } from '$env/dynamic/private';
import { findsOnlyStops, obaGeocode, usesObaGeocoder } from '$lib/server/obaGeocoder';
import { isPocketMode } from '$lib/server/pocket/config';

const geocoderProvider = privateEnv.PRIVATE_OBA_GEOCODER_PROVIDER;
let geocoderApiKey = env.PRIVATE_OBA_GEOCODER_API_KEY;

async function locationSearch(query, bounds) {
	if (geocoderProvider === 'google') {
		return googleGeocode({ apiKey: geocoderApiKey, query, bounds });
	} else {
		return bingGeocode({ apiKey: geocoderApiKey, query, bounds });
	}
}

export async function GET({ url }) {
	const searchInput = url.searchParams.get('query')?.trim();

	if (!searchInput) {
		throw error(400, {
			message: 'Query parameter is required',
			code: 'MISSING_QUERY'
		});
	}

	if (usesObaGeocoder && !findsOnlyStops()) {
		let location = await obaGeocode(searchInput);
		// It doesn't cover every country that has a region.
		if (!location && isPocketMode()) {
			const { geocodeStop } = await import('$lib/server/pocket/places');
			location = await geocodeStop(searchInput);
		}
		return json({ location });
	}

	let bounds = getBoundsCache();
	if (isPocketMode()) {
		const { contextBounds, geocodeStop } = await import('$lib/server/pocket/places');
		if (usesObaGeocoder || !geocoderProvider || !geocoderApiKey) {
			return json({ location: await geocodeStop(searchInput) });
		}
		bounds = await contextBounds();
	} else if (!bounds) {
		throw error(503, {
			message: 'Service initializing, please try again',
			code: 'SERVICE_UNAVAILABLE'
		});
	}

	try {
		const locationResponse = await locationSearch(searchInput, bounds);

		return new Response(JSON.stringify({ location: locationResponse }), {
			headers: { 'Content-Type': 'application/json' }
		});
	} catch (err) {
		if (err.status) throw err;

		throw error(500, {
			message: 'Failed to process geocoding request',
			code: 'GEOCODING_ERROR',
			details: err.message
		});
	}
}
