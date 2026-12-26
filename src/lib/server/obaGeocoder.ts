/** Client for OneBusAway's geocoder, a service that finds addresses without an API key. */
import { env } from '$env/dynamic/private';
import * as staticEnv from '$env/static/private';
import { createGeocodingResult } from '$lib/geocoder';
import { serverSetting } from '$lib/pocket/mode';
import { getBoundsCache } from '$lib/serverCache.js';
import type { GeoBounds, PlaceSuggestion } from '$lib/types';
import { buildURL } from '$lib/urls';
import { isPocketMode } from './pocket/config';

interface Place {
	name: string;
	location: { lat: number; lng: number };
}

/** Riders wait on this, and a stop search waits with them. */
const TIMEOUT_MS = 4000;

export const usesObaGeocoder =
	(staticEnv as Record<string, string | undefined>).PRIVATE_OBA_GEOCODER_PROVIDER === 'onebusaway';

const geocoderUrl = () => env.PRIVATE_OBA_GEOCODER_URL?.trim();

/** A geocoder is optional in Pocket mode: without its address, riders search for stops. */
export const findsOnlyStops = () => isPocketMode() && !geocoderUrl();

/** What the OneBusAway server covers, or the region the rider is looking at. */
async function searchArea(): Promise<Record<string, string>> {
	let bounds: GeoBounds | null = getBoundsCache();
	let lat = serverSetting('PUBLIC_OBA_REGION_CENTER_LAT');
	let lng = serverSetting('PUBLIC_OBA_REGION_CENTER_LNG');
	if (isPocketMode()) {
		const { contextRegion } = await import('./pocket/places');
		const region = await contextRegion();
		bounds = region?.bounds ?? null;
		lat = region?.center?.lat.toString();
		lng = region?.center?.lng.toString();
	}
	return {
		...(bounds && { bbox: [bounds.west, bounds.south, bounds.east, bounds.north].join(',') }),
		...(lat && lng && { lat, lng })
	};
}

async function ask<T>(path: string, query: string): Promise<T> {
	const baseUrl = geocoderUrl();
	if (!baseUrl) throw new Error('PRIVATE_OBA_GEOCODER_URL is not set');
	const response = await fetch(buildURL(baseUrl, path, { q: query, ...(await searchArea()) }), {
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	if (!response.ok) throw new Error(`The geocoder answered ${response.status}`);
	return response.json();
}

export async function obaSuggestPlaces(query: string): Promise<PlaceSuggestion[]> {
	const { places } = await ask<{ places: Place[] }>('suggest', query);
	return places.map(({ name, location }) => ({ name, displayText: name, location }));
}

export async function obaGeocode(query: string) {
	const { place } = await ask<{ place: Place | null }>('geocode', query);
	if (!place) return null;
	return createGeocodingResult({
		name: place.name,
		formatted_address: place.name,
		geometry: { location: place.location }
	});
}
