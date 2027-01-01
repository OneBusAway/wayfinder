/**
 * Every route of a region with its lines, and every vehicle now running in
 * it, for the map behind the list of all routes.
 */
import { RouteType } from '$config/routeConfig';
import { scopeId } from '$lib/pocket/ids';
import type { NetworkRoute, NetworkVehicle, RegionNetwork } from '$lib/network/types';
import { answering } from './errors';
import { requirePocket } from './index';
import { basicRouteType } from './obaShapes';
import { encodePolyline } from './polyline';
import type { Coordinate, VehicleItem } from './records';
import { regionIndex } from './regionIndex';
import type { LoadedRegion } from './service';

/**
 * Past this many routes a region's lines are too much to read and send in one
 * piece (Sydney's ten thousand take the module 8 seconds and come to 6 MB).
 */
export const MAX_NETWORK_ROUTES = 2000;

/** Routes read between letting other riders' requests in. */
const ROUTES_PER_TURN = 25;

/** Buses and trolleybuses. */
const BUS_TYPES = [RouteType.BUS, RouteType.TROLLEYBUS];

/** By the open bundle, so a new bundle of the region starts afresh. */
const networks = new WeakMap<LoadedRegion, Promise<RegionNetwork | null>>();

async function readNetwork(region: LoadedRegion): Promise<RegionNetwork | null> {
	const pocket = await requirePocket();
	const index = await regionIndex(region.id);
	if (!index || index.routes.size > MAX_NETWORK_ROUTES) return null;

	const routes: NetworkRoute[] = [];
	let read = 0;
	for (const route of index.routes.values()) {
		const shapes = await pocket.call<Coordinate[][]>(region.id, 'route_shapes', {
			route_id: route.id
		});
		const lines = shapes.filter((line) => line.length > 1).map(encodePolyline);
		if (lines.length > 0) {
			routes.push({
				id: scopeId(region.id, route.id),
				color: route.color,
				isBus: BUS_TYPES.includes(basicRouteType(route.route_type)),
				lines
			});
		}
		if (++read % ROUTES_PER_TURN === 0) {
			await new Promise((resolve) => setImmediate(resolve));
		}
	}
	// Each call reads the bundle open by then, so a new one opened on the way would leave
	// lines of both.
	const open = await pocket.region(region.id);
	if (open?.sha256 !== region.sha256) return open && networkOf(open);
	// Without lines there is nothing to draw in place of the stops.
	return routes.length > 0 ? { routes } : null;
}

function networkOf(region: LoadedRegion): Promise<RegionNetwork | null> {
	let network = networks.get(region);
	if (!network) {
		network = readNetwork(region);
		networks.set(region, network);
		network.catch(() => networks.delete(region));
	}
	return network;
}

/**
 * The region's routes and their lines. Null when no such region is published,
 * it has more routes than {@link MAX_NETWORK_ROUTES}, or none of them has a line.
 */
export const regionNetwork = answering(async (regionId: string): Promise<RegionNetwork | null> => {
	const pocket = await requirePocket();
	const region = await pocket.region(regionId);
	return region && networkOf(region);
});

/** To be raised when {@link RegionNetwork} changes, or browsers would keep the old one. */
const NETWORK_FORMAT = 1;

/** Names what {@link regionNetwork} gives, for an ETag. Null when no such region is published. */
export const networkTag = answering(async (regionId: string): Promise<string | null> => {
	const pocket = await requirePocket();
	const region = await pocket.region(regionId);
	return region && `"${NETWORK_FORMAT}-${region.sha256}"`;
});

/** How long one reading of a region's vehicles answers everyone who asks. */
const VEHICLES_FRESH_MS = 5000;

const vehicleReads = new Map<string, { at: number; vehicles: Promise<NetworkVehicle[] | null> }>();

/** To a meter or so: a feed's floats spell out far more than they know. */
const roundDegrees = (degrees: number) => Math.round(degrees * 1e5) / 1e5;

async function readVehicles(regionId: string): Promise<NetworkVehicle[] | null> {
	const pocket = await requirePocket();
	const index = await regionIndex(regionId);
	if (!index || index.routes.size > MAX_NETWORK_ROUTES) return null;
	const vehicles = await pocket.callLive<VehicleItem[]>(regionId, 'vehicles_for_routes', {
		route_ids: [...index.routes.keys()],
		now: Math.floor(Date.now() / 1000)
	});
	return vehicles.map((vehicle) => ({
		routeId: scopeId(regionId, vehicle.route_id),
		lat: roundDegrees(vehicle.lat),
		lon: roundDegrees(vehicle.lon)
	}));
}

/**
 * Where every vehicle on a scheduled trip in the region is now. Null when no
 * such region is published, or it has more routes than {@link MAX_NETWORK_ROUTES}.
 */
export const regionVehicles = answering(
	async (regionId: string): Promise<NetworkVehicle[] | null> => {
		const kept = vehicleReads.get(regionId);
		if (kept && Date.now() - kept.at < VEHICLES_FRESH_MS) return kept.vehicles;
		for (const [key, { at }] of vehicleReads) {
			if (Date.now() - at >= VEHICLES_FRESH_MS) vehicleReads.delete(key);
		}
		const vehicles = readVehicles(regionId);
		vehicleReads.set(regionId, { at: Date.now(), vehicles });
		vehicles.catch(() => {
			if (vehicleReads.get(regionId)?.vehicles === vehicles) vehicleReads.delete(regionId);
		});
		return vehicles;
	}
);
