/* eslint-disable no-restricted-syntax */
// @ts-check
import { json } from '@sveltejs/kit';
import { fetchAutocompleteResults } from '$lib/geocoder';
import { getBoundsCache } from '$lib/serverCache.js';

import * as privateEnv from '$env/static/private';

import { env } from '$env/dynamic/private';
import { findsOnlyStops, obaSuggestPlaces, usesObaGeocoder } from '$lib/server/obaGeocoder';
import { isPocketMode } from '$lib/server/pocket/config';

const geocoderProvider = privateEnv.PRIVATE_OBA_GEOCODER_PROVIDER;
let geocoderApiKey = env.PRIVATE_OBA_GEOCODER_API_KEY;

/** @param {import('@sveltejs/kit').RequestEvent} event */
export async function GET({ url }) {
	const searchInput = url.searchParams.get('query')?.trim() ?? '';
	if (usesObaGeocoder && !findsOnlyStops()) {
		return json({ suggestions: await obaSuggestPlaces(searchInput) });
	}

	let bounds = getBoundsCache();
	if (isPocketMode()) {
		const { contextBounds, suggestStops } = await import('$lib/server/pocket/places');
		if (usesObaGeocoder || !geocoderProvider || !geocoderApiKey) {
			return json({ suggestions: await suggestStops(searchInput) });
		}
		bounds = await contextBounds();
	}

	const suggestions = await fetchAutocompleteResults(
		geocoderProvider,
		searchInput,
		geocoderApiKey,
		bounds
	);

	/** @type {import('$lib/types').PlaceSuggestionsResponse} */
	const body = { suggestions };
	return json(body);
}
