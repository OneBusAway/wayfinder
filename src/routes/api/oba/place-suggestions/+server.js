/* eslint-disable no-restricted-syntax */
// @ts-check
import { isHttpError, json } from '@sveltejs/kit';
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

	if (!searchInput) {
		/** @type {import('$lib/types').PlaceSuggestionsResponse} */
		const empty = { suggestions: [] };
		return json(empty);
	}

	try {
		if (usesObaGeocoder && !findsOnlyStops()) {
			let suggestions = await obaSuggestPlaces(searchInput);
			// It doesn't cover every country that has a region.
			if (suggestions.length === 0 && isPocketMode()) {
				const { suggestStops } = await import('$lib/server/pocket/places');
				suggestions = await suggestStops(searchInput);
			}
			return json({ suggestions });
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
	} catch (error) {
		if (isHttpError(error)) throw error;
		console.error('Place suggestions endpoint failure:', error);
		return json(
			{
				error: 'Failed to fetch place suggestions',
				message: error instanceof Error ? error.message : String(error)
			},
			{ status: 500 }
		);
	}
}
