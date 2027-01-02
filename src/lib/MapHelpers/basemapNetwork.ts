import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { isFadedStyle } from '$lib/network/style';
import type { NetworkDot, NetworkLineStyle } from '$lib/network/types';

export interface NetworkLines extends NetworkLineStyle {
	id: string;
	/** Each line as [longitude, latitude] pairs. */
	lines: [number, number][][];
}

const LINES_SOURCE = 'oba-network';
const FRONT_SOURCE = 'oba-network-front';
const DOTS_SOURCE = 'oba-network-vehicles';
const LINES_LAYER = 'oba-network-lines';
const FRONT_LAYER = 'oba-network-front';
const DOTS_LAYER = 'oba-network-vehicles';

/** How far from a line, in pixels, a click still counts as on it. */
const PICK_TOLERANCE = 6;

/** A style given since the lines were drawn, or else the one they were drawn with. */
const styled = (name: keyof NetworkLineStyle) => [
	'coalesce',
	['feature-state', name],
	['get', name]
];

const LINE_PAINT = {
	'line-color': styled('color'),
	'line-width': styled('weight'),
	'line-opacity': styled('opacity')
};

const lineData = (routes: NetworkLines[]): GeoJSON.FeatureCollection => ({
	type: 'FeatureCollection',
	features: routes.map(({ id, lines, color, weight, opacity }) => ({
		type: 'Feature',
		properties: { id, color, weight, opacity },
		geometry: { type: 'MultiLineString', coordinates: lines }
	}))
});

/**
 * Every route of a region and its vehicles, drawn by MapLibre as part of the streets.
 *
 * Hundreds of routes are too many for Leaflet to draw itself: it redraws them all after
 * every zoom, and in the meantime they come apart from the streets under them. As layers
 * of the basemap, they are in the same picture as the streets and cannot.
 *
 * A change of theme replaces the basemap. What is drawn is kept here, and goes onto
 * whichever basemap is attached.
 */
export class BasemapNetwork {
	#map: MapLibreMap | null = null;
	/** Nothing can be added to a basemap until its style has arrived. */
	#isReady = false;
	#routes: NetworkLines[] = [];
	#front: string | null = null;
	#dots: NetworkDot[] = [];

	/** The basemap to draw on from now on, which has yet to be given its style, or null. */
	attach(map: MapLibreMap | null) {
		this.#map?.off('style.load', this.#onStyleLoad);
		this.#map = map;
		this.#isReady = false;
		map?.on('style.load', this.#onStyleLoad);
	}

	#onStyleLoad = () => {
		this.#isReady = true;
		this.#draw();
	};

	/** The basemap, once it can be drawn on. Until then #draw is still to come. */
	get #readyMap() {
		return this.#isReady ? this.#map : null;
	}

	setRoutes(routes: NetworkLines[]) {
		this.#routes = routes;
		this.#front = null;
		this.#draw();
	}

	/**
	 * @param styles - Of the routes whose style has changed
	 * @param front - The route to draw over the others
	 */
	setStyles(styles: Map<string, NetworkLineStyle>, front: string | null) {
		const isFrontChanged = front !== this.#front || (front !== null && styles.has(front));
		this.#routes = this.#routes.map((route) => ({ ...route, ...styles.get(route.id) }));
		this.#front = front;

		const map = this.#readyMap;
		if (!map?.getSource(LINES_SOURCE)) return;
		for (const [id, style] of styles) {
			map.setFeatureState({ source: LINES_SOURCE, id }, { ...style });
		}
		// The one route in a source of its own: a filter on the source of them all would
		// have every tile of it laid out again each time the pointer moved.
		if (isFrontChanged) map.getSource<GeoJSONSource>(FRONT_SOURCE)?.setData(this.#frontData());
	}

	setDots(dots: NetworkDot[]) {
		this.#dots = dots;
		this.#readyMap?.getSource<GeoJSONSource>(DOTS_SOURCE)?.setData(this.#dotData());
	}

	clear() {
		this.#routes = [];
		this.#front = null;
		this.#dots = [];
		if (this.#readyMap) this.#remove(this.#readyMap);
	}

	/** The route drawn at a place on the map: the topmost, of those that aren't faded if any. */
	routeAt(lngLat: { lng: number; lat: number }): string | null {
		const map = this.#readyMap;
		if (!map?.getLayer(LINES_LAYER)) return null;
		const { x, y } = map.project(lngLat);
		const features = map.queryRenderedFeatures(
			[
				[x - PICK_TOLERANCE, y - PICK_TOLERANCE],
				[x + PICK_TOLERANCE, y + PICK_TOLERANCE]
			],
			{ layers: [FRONT_LAYER, LINES_LAYER] }
		);
		if (!features.length) return null;
		const faded = new Set(this.#routes.filter(isFadedStyle).map(({ id }) => id));
		const feature = features.find(({ properties }) => !faded.has(properties.id)) ?? features[0];
		return feature.properties.id;
	}

	#draw() {
		const map = this.#readyMap;
		if (!map) return;
		this.#remove(map);
		if (!this.#routes.length) return;

		map.addSource(LINES_SOURCE, { type: 'geojson', promoteId: 'id', data: lineData(this.#routes) });
		map.addSource(FRONT_SOURCE, { type: 'geojson', data: this.#frontData() });
		map.addSource(DOTS_SOURCE, { type: 'geojson', data: this.#dotData() });

		// Under the names of streets and places, which stay readable.
		const firstLabel = map.getLayersOrder().find((id) => map.getLayer(id)?.type === 'symbol');
		map.addLayer(
			{
				id: LINES_LAYER,
				type: 'line',
				source: LINES_SOURCE,
				// Wider lines are the busier ones, and go over the others. Mitered corners take
				// little over half the triangles of round ones, and at these widths look the same.
				layout: { 'line-join': 'miter', 'line-cap': 'butt', 'line-sort-key': ['get', 'weight'] },
				paint: LINE_PAINT
			} as never,
			firstLabel
		);
		map.addLayer(
			{
				id: FRONT_LAYER,
				type: 'line',
				source: FRONT_SOURCE,
				layout: { 'line-join': 'round', 'line-cap': 'round' },
				paint: {
					'line-color': ['get', 'color'],
					'line-width': ['get', 'weight'],
					'line-opacity': ['get', 'opacity']
				}
			},
			firstLabel
		);
		map.addLayer(
			{
				id: DOTS_LAYER,
				type: 'circle',
				source: DOTS_SOURCE,
				paint: {
					'circle-radius': ['get', 'radius'],
					'circle-color': ['get', 'color'],
					'circle-opacity': ['get', 'opacity'],
					'circle-stroke-color': '#ffffff',
					'circle-stroke-width': 1.5,
					'circle-stroke-opacity': ['get', 'opacity']
				}
			},
			firstLabel
		);
	}

	#remove(map: MapLibreMap) {
		for (const id of [DOTS_LAYER, FRONT_LAYER, LINES_LAYER]) {
			if (map.getLayer(id)) map.removeLayer(id);
		}
		for (const id of [DOTS_SOURCE, FRONT_SOURCE, LINES_SOURCE]) {
			if (map.getSource(id)) map.removeSource(id);
		}
	}

	#frontData(): GeoJSON.FeatureCollection {
		const route = this.#routes.find(({ id }) => id === this.#front);
		return lineData(route ? [route] : []);
	}

	#dotData(): GeoJSON.FeatureCollection {
		return {
			type: 'FeatureCollection',
			features: this.#dots.map(({ lat, lon, color, radius, opacity }) => ({
				type: 'Feature',
				properties: { color, radius, opacity },
				geometry: { type: 'Point', coordinates: [lon, lat] }
			}))
		};
	}
}
