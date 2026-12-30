import { env } from '$env/dynamic/public';
// The whole module: naming an export it lacks would fail the build of a
// deployment that leaves the variable out, as one in Pocket mode may.
import * as builtWith from '$env/static/public';
import { httpUrlOrNull } from '$lib/urls';

type ServerSetting =
	| 'PUBLIC_OBA_SERVER_URL'
	| 'PUBLIC_OBA_REGION_NAME'
	| 'PUBLIC_OBA_REGION_CENTER_LAT'
	| 'PUBLIC_OBA_REGION_CENTER_LNG';

/**
 * A setting that describes the one OneBusAway server or its region: the value
 * the server runs with, else the one Wayfinder was built with. Before Pocket
 * mode these were read when Wayfinder was built, so a deployment may give
 * them only then.
 */
export function serverSetting(name: ServerSetting): string | undefined {
	const built = builtWith as Record<string, string | undefined>;
	return env[name] ?? (name in built ? built[name] : undefined);
}

/** What to call this Wayfinder as a whole. In Pocket mode a region has its own name. */
export function siteName(): string {
	return serverSetting('PUBLIC_OBA_REGION_NAME') || 'OneBusAway';
}

/** Where Pocket mode's regions and real-time feeds come from, or null unless both are valid. */
export function pocketUrls(): { bucketUrl: string; relayUrl: string } | null {
	const bucketUrl = httpUrlOrNull(env.PUBLIC_POCKET_BUCKET_URL?.trim());
	const relayUrl = httpUrlOrNull(env.PUBLIC_POCKET_RELAY_URL?.trim());
	return bucketUrl && relayUrl ? { bucketUrl, relayUrl } : null;
}

/**
 * Whether this deployment covers many regions (Pocket mode) rather than one
 * OneBusAway server: `PUBLIC_POCKET_BUCKET_URL` and `PUBLIC_POCKET_RELAY_URL`
 * are both http(s) addresses and `PUBLIC_OBA_SERVER_URL` is not set (a
 * deployment that names a OneBusAway server, even only when Wayfinder is
 * built, keeps using it). The one definition of the rule, for the browser and
 * the server.
 */
export function pocketModeEnabled(): boolean {
	return !serverSetting('PUBLIC_OBA_SERVER_URL')?.trim() && pocketUrls() !== null;
}

/**
 * Whether to offer trip planning: an OpenTripPlanner server is configured, or
 * Pocket mode is on, where `/api/otp/plan` needs none.
 */
export function tripPlannerEnabled(): boolean {
	return !!env.PUBLIC_OTP_SERVER_URL || pocketModeEnabled();
}
