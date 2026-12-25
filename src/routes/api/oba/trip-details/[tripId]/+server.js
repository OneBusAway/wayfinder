/* eslint-disable no-restricted-syntax */
import { isHttpError, json } from '@sveltejs/kit';
import oba, { callOBA } from '$lib/obaSdk.js';

/** @type {import('./$types').RequestHandler} */
export async function GET({ params, url }) {
	const { tripId } = params;

	const serviceDate = url.searchParams.get('serviceDate');
	const vehicleId = url.searchParams.get('vehicleId');
	const includeTrip = url.searchParams.get('includeTrip') || 'true';
	const includeSchedule = url.searchParams.get('includeSchedule') || 'true';
	const includeStatus = url.searchParams.get('includeStatus') || 'true';

	const queryParams = {
		includeTrip,
		includeSchedule,
		includeStatus
	};

	if (serviceDate != null) {
		queryParams.serviceDate = serviceDate;
	}

	const retrieve = (query) =>
		callOBA(() => oba.tripDetails.retrieve(encodeURIComponent(tripId), query), 'trip-details');

	let response;
	try {
		response = await retrieve(vehicleId ? { ...queryParams, vehicleId } : queryParams);
	} catch (err) {
		// Some servers return 404 once the vehicle has left the trip.
		if (!vehicleId || !isHttpError(err, 404)) throw err;
		response = await retrieve(queryParams);
	}

	return json(response);
}
