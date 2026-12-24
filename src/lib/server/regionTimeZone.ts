import { env } from '$env/dynamic/public';
import { splitId } from '$lib/pocket/ids';
import { isPocketMode } from '$lib/server/pocket/config';

/**
 * The timezone a stop's schedule is in: in Pocket mode its region's, else the
 * one the deployment names. Undefined when that isn't set, or for a stop in
 * no published region (looking it up then answers 404).
 */
export async function timeZoneForStop(stopId: string): Promise<string | undefined> {
	if (!isPocketMode()) return env.PUBLIC_OBA_TIMEZONE;
	const { regionIndex } = await import('$lib/server/pocket/regionIndex');
	const { throwHttpError } = await import('$lib/server/pocket/errors');
	const split = splitId(stopId);
	try {
		return (split && (await regionIndex(split.regionId)))?.timeZone;
	} catch (error) {
		throwHttpError(error);
	}
}
