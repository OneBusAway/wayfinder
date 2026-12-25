/**
 * What this deployment runs Pocket mode with, when it is on: the rule for
 * that is `pocketModeEnabled` in `$lib/pocket/mode`.
 */
import { env } from '$env/dynamic/public';
import { env as privateEnv } from '$env/dynamic/private';
import { pocketModeEnabled, pocketUrls } from '$lib/pocket/mode';

export interface PocketConfig {
	bucketUrl: string;
	relayUrl: string;
	/** Bytes of bundles kept open at once, when set. */
	maxBundleBytes?: number;
	/** Where the map opens when nothing says where the rider is. */
	defaultCenter: { lat: number; lng: number } | null;
	/** The region to open in when nothing says where the rider is. */
	defaultRegionId: string | null;
	/** A lookup service for a visitor's location, with `{ip}` in it (optional). */
	geoIpUrl: string | null;
}

let warnedAboutBoth = false;

export function pocketConfig(): PocketConfig | null {
	const urls = pocketUrls();
	if (!urls) return null;

	if (!pocketModeEnabled()) {
		if (!warnedAboutBoth) {
			warnedAboutBoth = true;
			console.warn(
				'PUBLIC_OBA_SERVER_URL is set, so the OneBusAway server is used and PUBLIC_POCKET_BUCKET_URL / PUBLIC_POCKET_RELAY_URL are ignored. Clear PUBLIC_OBA_SERVER_URL to run in Pocket mode.'
			);
		}
		return null;
	}

	const lat = Number(env.PUBLIC_OBA_REGION_CENTER_LAT);
	const lng = Number(env.PUBLIC_OBA_REGION_CENTER_LNG);
	const hasCenter =
		!!env.PUBLIC_OBA_REGION_CENTER_LAT?.trim() &&
		!!env.PUBLIC_OBA_REGION_CENTER_LNG?.trim() &&
		Number.isFinite(lat) &&
		Number.isFinite(lng);
	const megabytes = Number(privateEnv.PRIVATE_POCKET_MAX_BUNDLE_MB);

	return {
		...urls,
		maxBundleBytes: megabytes > 0 ? megabytes * 1024 * 1024 : undefined,
		defaultCenter: hasCenter ? { lat, lng } : null,
		defaultRegionId: env.PUBLIC_POCKET_DEFAULT_REGION?.trim() || null,
		geoIpUrl: privateEnv.PRIVATE_POCKET_GEOIP_URL?.trim() || null
	};
}

export function isPocketMode(): boolean {
	return pocketConfig() !== null;
}
