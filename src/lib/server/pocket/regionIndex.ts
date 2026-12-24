/**
 * What pages need of a region over and over (its routes and agencies, and
 * where in its trip each call at a stop is), read from its bundle once.
 */
import { contextRegionId } from './context';
import { requirePocket } from './index';
import { RouteCalls, type RegionIndex } from './obaShapes';
import type { AgencyItem, RouteSchedule, RouteSummary } from './records';
import type { LoadedRegion, Pocket } from './service';

/** By the open bundle, so a new bundle of the region starts afresh. */
const indexes = new WeakMap<LoadedRegion, Promise<RegionIndex>>();

async function readIndex(pocket: Pocket, region: LoadedRegion): Promise<RegionIndex> {
	const [routes, agencies] = await Promise.all([
		pocket.call<RouteSummary[]>(region.id, 'routes'),
		pocket.call<AgencyItem[]>(region.id, 'agencies')
	]);
	return {
		regionId: region.id,
		timeZone: region.timezone,
		routes: new Map(routes.map((route) => [route.id, route])),
		agencies
	};
}

/** The region's index, or null when no such region is published. */
export async function regionIndex(regionId: string): Promise<RegionIndex | null> {
	const pocket = await requirePocket();
	const region = await pocket.region(regionId);
	if (!region) return null;
	let index = indexes.get(region);
	if (!index) {
		index = readIndex(pocket, region);
		indexes.set(region, index);
		index.catch(() => indexes.delete(region));
	}
	return index;
}

/** The index of the region the rider is looking at, or null when nothing says which. */
export async function contextRegionIndex(): Promise<RegionIndex | null> {
	const regionId = contextRegionId();
	return regionId ? regionIndex(regionId) : null;
}

/** Routes' days kept: a busy one takes some 100 KB. */
const MAX_ROUTE_DAYS = 300;
const routeDays = new Map<string, { index: RegionIndex; calls: Promise<RouteCalls> }>();

/** The route's trips on `serviceDate`, for finding calls in. */
export async function routeCalls(
	index: RegionIndex,
	routeId: string,
	serviceDate: number
): Promise<RouteCalls> {
	// Before looking, with nothing awaited from there to keeping the read: a
	// stop's arrivals ask for one route's day many times at once, and each
	// would otherwise find nothing kept and read the whole day itself.
	const pocket = await requirePocket();
	const key = JSON.stringify([index.regionId, routeId, serviceDate]);
	const kept = routeDays.get(key);
	routeDays.delete(key);
	if (kept?.index === index) {
		routeDays.set(key, kept);
		return kept.calls;
	}
	const calls = pocket
		.call<RouteSchedule | null>(index.regionId, 'route_schedule', {
			route_id: routeId,
			date: serviceDate
		})
		.then((schedule) => new RouteCalls(schedule));
	calls.catch(() => routeDays.delete(key));
	while (routeDays.size >= MAX_ROUTE_DAYS) {
		routeDays.delete(routeDays.keys().next().value as string);
	}
	routeDays.set(key, { index, calls });
	return calls;
}
