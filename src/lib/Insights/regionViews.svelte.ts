import { regionProps } from '$lib/pocket/currentRegion.svelte';
import analytics from '$lib/Insights';

/** How long a rider stays in a region before it counts as visited, not passed over. */
export const SETTLE_MS = 5_000;

/**
 * Reports a view of each region the rider moves to after the page loads, which the
 * page's own view is too early for. Call it while the root layout initializes, once it
 * has the region.
 */
export function reportRegionViews(): void {
	// A default says nothing about where the rider is, so leaving it for the same
	// region (by opening a stop there) is as good as arriving.
	const known = $derived.by(() => {
		const { region, region_source: source } = regionProps();
		return region && source !== 'default' ? region : null;
	});
	let reported: string | null | undefined;

	$effect(() => {
		const id = known;
		if (reported === undefined) {
			reported = id;
			return;
		}
		if (!id || id === reported) return;
		const timer = setTimeout(() => {
			analytics.reportRegionView(reported ?? null);
			reported = id;
		}, SETTLE_MS);
		return () => clearTimeout(timer);
	});
}
