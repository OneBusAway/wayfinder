import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import type { Stop } from '$lib/types';
import { DOT, placeSigns, ROOMY, SIGN_ZOOM, type SignPlacement } from './signPlacement';
import { routesLabelText, stopRouteNames } from './routesLabel';
import { isBusIcon } from './stopSign';

interface StopMarkerHandle {
	props?: { stop: Stop; icon: IconDefinition; placement: SignPlacement };
}

const isSame = (a: SignPlacement, b: SignPlacement) =>
	a.rise === b.rise &&
	a.hasRoutesRoom === b.hasRoutesRoom &&
	a.label?.x === b.label?.x &&
	a.label?.y === b.label?.y;

/**
 * Two layouts to a zoom level, for maps that zoom smoothly: signs would shuffle about
 * all the way otherwise. Rounds down, to the tighter fit. The bit extra is for maps
 * that work out a whole level as a hair less.
 */
const layoutZoom = (zoom: number) => Math.floor(zoom * 2 + 0.1) / 2;

/** Keeps the signs on a map apart as stops are added and the rider zooms. */
export class SignLayout {
	private laidOutZoom: number | null = null;
	private isRequested = false;

	constructor(
		private readonly getMarkers: () => Iterable<StopMarkerHandle>,
		private readonly getZoom: () => number
	) {}

	/** For a new marker, until it's laid out: close to what it will get. */
	get initialPlacement(): SignPlacement {
		return layoutZoom(this.getZoom()) >= SIGN_ZOOM ? ROOMY : DOT;
	}

	/** For when markers were added. However many, it's done once, before they are painted. */
	request() {
		if (this.isRequested) return;
		this.isRequested = true;
		queueMicrotask(() => {
			this.isRequested = false;
			this.run(layoutZoom(this.getZoom()));
		});
	}

	zoomChanged() {
		const zoom = layoutZoom(this.getZoom());
		if (zoom !== this.laidOutZoom) this.run(zoom);
	}

	private run(zoom: number) {
		if (!Number.isFinite(zoom)) return;
		this.laidOutZoom = zoom;
		const markers = [...this.getMarkers()].flatMap(({ props }) => (props ? [props] : []));
		const placements = placeSigns(
			markers.map(({ stop, icon }) => ({
				id: stop.id,
				lat: stop.lat,
				lon: stop.lon,
				name: stop.name,
				direction: stop.direction,
				routeCount: stop.routes?.length ?? 0,
				routesText: routesLabelText(stopRouteNames(stop)),
				isStation: !isBusIcon(icon)
			})),
			zoom
		);
		for (const props of markers) {
			const placement = placements.get(props.stop.id);
			if (placement && !isSame(placement, props.placement)) props.placement = placement;
		}
	}
}
