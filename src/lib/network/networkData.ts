import type { NetworkVehicle, RegionNetwork } from './types';

/** Regions whose routes are kept, for coming back to the list from one of them. */
const MAX_KEPT = 3;
/** Then they are asked for again, as a newer bundle of the region can have other routes. */
const KEPT_FOR_MS = 5 * 60_000;
const kept = new Map<string, { at: number; network: Promise<RegionNetwork | null> }>();

async function fetchNetwork(regionId: string): Promise<RegionNetwork | null> {
	const response = await fetch(`/api/pocket/network?region=${encodeURIComponent(regionId)}`);
	if (!response.ok) throw new Error(`Routes of ${regionId}: ${response.status}`);
	const data: { network?: RegionNetwork | null } = await response.json();
	return data.network ?? null;
}

/** Every route of the region with its lines, or null when it has too many to draw, or none. */
export function loadNetwork(regionId: string): Promise<RegionNetwork | null> {
	const last = kept.get(regionId);
	if (last && Date.now() - last.at < KEPT_FOR_MS) return last.network;
	kept.delete(regionId);
	const network = fetchNetwork(regionId);
	network.catch(() => {
		if (kept.get(regionId)?.network === network) kept.delete(regionId);
	});
	while (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value as string);
	kept.set(regionId, { at: Date.now(), network });
	return network;
}

/** Where the region's vehicles are now, or null when they aren't known. */
export async function loadNetworkVehicles(
	regionId: string,
	signal?: AbortSignal
): Promise<NetworkVehicle[] | null> {
	const response = await fetch(`/api/pocket/vehicles?region=${encodeURIComponent(regionId)}`, {
		signal
	});
	if (!response.ok) throw new Error(`Vehicles of ${regionId}: ${response.status}`);
	const data: { vehicles?: NetworkVehicle[] | null } = await response.json();
	return data.vehicles ?? null;
}
