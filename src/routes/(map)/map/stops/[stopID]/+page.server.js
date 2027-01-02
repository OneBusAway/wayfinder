/* eslint-disable no-restricted-syntax */
import { isHttpError } from '@sveltejs/kit';
import oba, { callOBA } from '$lib/obaSdk.js';
import { getAgencyFilter, filterStopRouteIds, filterStopReferences } from '$lib/agencyFilter.js';
import { attachRoutesToStops } from '$lib/utils';

/**
 * Cold-load / share path for a stop opened on the map. Returns the stop entry in
 * the same shape a map marker provides, so MapExperience can treat marker-tap and
 * direct-link stops identically. Arrivals are still fetched client-side by StopPane.
 *
 * A 400 or 404 still errors, so a bookmarked link to a missing stop stays a
 * not-found page. Transient upstream failures degrade to `{ stopData: null }`
 * so "Back to Map" still shows the map (MapExperience already handles that).
 */
export async function load({ params }) {
	try {
		const response = await callOBA(() => oba.stop.retrieve(params.stopID), 'stop');
		const agencyFilter = getAgencyFilter();
		const entry = filterStopRouteIds(response.data.entry, agencyFilter);
		const references = filterStopReferences(response.data.references, agencyFilter);
		// A marker's stop carries its routes, which pick its icon (bus, train, ferry).
		const [stopData] = attachRoutesToStops([entry], references?.routes);
		return { stopData };
	} catch (err) {
		if (isHttpError(err) && (err.status === 400 || err.status === 404)) {
			throw err;
		}
		console.error(
			`Stop lookup failed for ${params.stopID}; opening the map without a selected stop.`,
			err
		);
		return { stopData: null };
	}
}
