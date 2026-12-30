/**
 * Places for the search box and the trip planner in Pocket mode. With a
 * geocoder configured the API routes keep using it, within the region's
 * area ({@link contextBounds}). Without one, or where OneBusAway's has nothing
 * (it doesn't cover every country), the places are the region's stops: a stop is offered as "3rd Ave & Pike St (#431)", and that same text
 * finds it again.
 */
import type { PocketBounds } from '$lib/pocket/types';
import type { PlaceSuggestion } from '$lib/types';
import { contextRegionId } from './context';
import { throwHttpError } from './errors';
import { requirePocket } from './index';
import type { StopList, StopSummary } from './records';

const MAX_SUGGESTIONS = 8;
/** Enough that a stop found by its code is among those the code's digits match. */
const MAX_CANDIDATES = 50;

/** The area of the region the rider is looking at, or null when that isn't known. */
export async function contextBounds(): Promise<PocketBounds | null> {
	return (await contextRegion())?.bounds ?? null;
}

/** The region the rider is looking at, or null when that isn't known. */
export async function contextRegion() {
	const regionId = contextRegionId();
	if (!regionId) return null;
	const pocket = await requirePocket();
	return pocket.summary(regionId);
}

const labelOf = (stop: StopSummary) => (stop.code ? `${stop.name} (#${stop.code})` : stop.name);

async function searchStops(query: string, limit: number): Promise<StopSummary[]> {
	const regionId = contextRegionId();
	if (!regionId || !query) return [];
	try {
		const pocket = await requirePocket();
		if (!(await pocket.summary(regionId))) return [];
		return (await pocket.call<StopList>(regionId, 'search_stops', { query, limit })).stops;
	} catch (error) {
		throwHttpError(error);
	}
}

export async function suggestStops(query: string): Promise<PlaceSuggestion[]> {
	const suggestions = new Map<string, PlaceSuggestion>();
	for (const stop of await searchStops(query, MAX_SUGGESTIONS)) {
		const label = labelOf(stop);
		// Stops of one name without codes can't be told apart by it: offer the first.
		if (suggestions.has(label)) continue;
		const location = { lat: stop.lat, lng: stop.lon };
		suggestions.set(label, { name: label, displayText: label, location });
	}
	return [...suggestions.values()];
}

/** The stop `query` names, as the geocoders answer (`createGeocodingResult`), or null. */
export async function geocodeStop(query: string) {
	const code = /\(#([^()]+)\)$/.exec(query)?.[1];
	const stops = await searchStops(code ?? query, MAX_CANDIDATES);
	const stop = stops.find((stop) => labelOf(stop) === query) ?? stops[0];
	if (!stop) return null;
	const label = labelOf(stop);
	return {
		name: label,
		formatted_address: label,
		geometry: { location: { lat: stop.lat, lng: stop.lon } }
	};
}
