/**
 * The one {@link Pocket} of this server process, in Pocket mode.
 */
import { PocketModule } from 'onebusaway-pocket-wasm';
import { pocketConfig } from './config';
import { Pocket } from './service';

interface Shared {
	key: string;
	pocket: Promise<Pocket>;
}

// On `globalThis` so a dev server's module reloads keep the open bundles.
const shared = globalThis as typeof globalThis & { __wayfinderPocket?: Shared };

/**
 * The Pocket service, or null outside Pocket mode. The module is compiled
 * the first time; regions' bundles load as they are asked for.
 */
export function getPocket(): Promise<Pocket> | null {
	const config = pocketConfig();
	if (!config) return null;

	const key = JSON.stringify([config.bucketUrl, config.relayUrl, config.maxBundleBytes]);
	if (shared.__wayfinderPocket?.key !== key) {
		const pocket = PocketModule.compile().then(
			(compiled) =>
				new Pocket({
					bucketUrl: config.bucketUrl,
					relayUrl: config.relayUrl,
					maxBundleBytes: config.maxBundleBytes,
					compiled
				})
		);
		// A failure (the package's file missing) isn't kept: the next call tries again.
		pocket.catch(() => {
			if (shared.__wayfinderPocket?.pocket === pocket) delete shared.__wayfinderPocket;
		});
		shared.__wayfinderPocket = { key, pocket };
	}
	return shared.__wayfinderPocket.pocket;
}

/** {@link getPocket} where Pocket mode is known to be on. */
export async function requirePocket(): Promise<Pocket> {
	const pocket = getPocket();
	if (!pocket) {
		throw new Error(
			'Not in Pocket mode: set PUBLIC_POCKET_BUCKET_URL and PUBLIC_POCKET_RELAY_URL.'
		);
	}
	return pocket;
}

export { pocketConfig } from './config';
