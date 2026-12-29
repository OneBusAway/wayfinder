import { calcDistanceBetweenTwoPoints } from '$lib/mathUtils';

interface Place {
	lat?: number;
	lon?: number;
}

export interface VehicleFrame {
	bounds: { north: number; south: number; east: number; west: number };
	/** Between the stop and the vehicle. */
	meters: number;
	/** A view holding both would show neither well. */
	isFar: boolean;
}

const FAR_METERS = 4000;
/** The least ground to show, so a vehicle at the stop doesn't fill the map with one corner. */
const MIN_SPAN_METERS = 600;
const METERS_PER_DEGREE = 111_320;

/** The closest view that holds a stop and the vehicle coming to it. */
export function frameWithVehicle(
	stop: Place,
	vehicle: Place | null | undefined
): VehicleFrame | null {
	const { lat, lon } = stop;
	if (lat == null || lon == null || vehicle?.lat == null || vehicle.lon == null) return null;
	const kilometers = calcDistanceBetweenTwoPoints(lat, lon, vehicle.lat, vehicle.lon);
	if (kilometers === null) return null;

	const margin = MIN_SPAN_METERS / 2 / METERS_PER_DEGREE;
	const [south, north] = span(lat, vehicle.lat, margin);
	const [west, east] = span(lon, vehicle.lon, margin / Math.cos((lat * Math.PI) / 180));
	const meters = kilometers * 1000;
	return { bounds: { north, south, east, west }, meters, isFar: meters > FAR_METERS };
}

function span(a: number, b: number, margin: number): [number, number] {
	const middle = (a + b) / 2;
	return [Math.min(a, b, middle - margin), Math.max(a, b, middle + margin)];
}
