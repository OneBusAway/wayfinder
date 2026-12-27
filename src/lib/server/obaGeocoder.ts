/** Client for OneBusAway's geocoder, a service that finds addresses. */
import { env } from '$env/dynamic/private';
import * as staticEnv from '$env/static/private';
import { createGeocodingResult } from '$lib/geocoder';
import { serverSetting } from '$lib/pocket/mode';
import { getBoundsCache } from '$lib/serverCache.js';
import type { GeoBounds, PlaceSuggestion } from '$lib/types';
import { buildURL, httpUrlOrNull } from '$lib/urls';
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

interface Area {
	bounds?: GeoBounds | null;
	center?: { lat: number | string; lng: number | string } | null;
}

/** The region the rider is looking at, or what the OneBusAway server covers. */
async function searchArea(): Promise<Area | null> {
	if (isPocketMode()) return (await import('./pocket/places')).contextRegion();
	const lat = serverSetting('PUBLIC_OBA_REGION_CENTER_LAT');
	const lng = serverSetting('PUBLIC_OBA_REGION_CENTER_LNG');
	return { bounds: getBoundsCache(), center: lat && lng ? { lat, lng } : null };
}

/** Checked before it is used: fetch's error for a bad URL has the search in it, and any password. */
function checkedGeocoderUrl(): string {
	const baseUrl = geocoderUrl();
	if (!baseUrl) throw new Error('PRIVATE_OBA_GEOCODER_URL is not set');
	const url = httpUrlOrNull(baseUrl) && new URL(baseUrl);
	if (!url || url.username || url.password) {
		throw new Error(
			'PRIVATE_OBA_GEOCODER_URL must be like http://localhost:8080, without a user or password'
		);
	}
	return baseUrl;
}

/** One that needs no key ignores it, and one that does answers 401 without it. */
function authorization(): Record<string, string> {
	const key = env.PRIVATE_OBA_GEOCODER_API_KEY?.trim();
	if (!key) return {};
	// Checked before it is used: fetch's error for a bad header has the key in it.
	if (!/^[\x21-\x7e]+$/.test(key)) {
		throw new Error('PRIVATE_OBA_GEOCODER_API_KEY has characters that a key cannot have');
	}
	return { Authorization: `Bearer ${key}` };
}

async function ask<T>(path: string, query: string): Promise<T> {
	const baseUrl = checkedGeocoderUrl();
	const { bounds, center } = (await searchArea()) ?? {};
	const url = buildURL(baseUrl, path, {
		q: query,
		...(bounds && { bbox: [bounds.west, bounds.south, bounds.east, bounds.north].join(',') }),
		...(center && { lat: String(center.lat), lng: String(center.lng) })
	});
	const response = await fetch(url, {
		headers: authorization(),
		signal: AbortSignal.timeout(TIMEOUT_MS),
		// The error for a redirect to a bad URL has the search in it, which must stay out of the log.
		redirect: 'manual'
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
