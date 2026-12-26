/** How long a vehicle's last report counts as live. */
export const STALE_AFTER_MS = 2 * 60 * 1000;

interface VehicleReport {
	predicted?: boolean;
	lastUpdateTime?: number;
}

/**
 * Whether a real-time vehicle has gone quiet, so its position is only where it
 * used to be. Shared by the map marker and its popup so they always agree.
 * A scheduled (unpredicted) vehicle is never stale: it was never live.
 */
export function isStaleVehicle(
	{ predicted, lastUpdateTime }: VehicleReport,
	now: number = Date.now()
): boolean {
	return (
		Boolean(predicted) &&
		Number.isFinite(lastUpdateTime) &&
		now - (lastUpdateTime as number) > STALE_AFTER_MS
	);
}
