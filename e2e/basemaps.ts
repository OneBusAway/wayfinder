import { createRequire } from 'node:module';
import path from 'node:path';
import type { BrowserContext, Route } from '@playwright/test';
import { APP_URL, DARK_ITEM, LIGHT_ITEM, PORTAL_URL } from './env';

export type Rgb = [number, number, number];

/** Each basemap is one flat color. The campus map is half see-through, so that both show. */
export const ESRI: Record<Theme, Rgb> = { light: [0, 0, 255], dark: [0, 128, 0] };
export const CAMPUS: Record<Theme, Rgb> = { light: [255, 0, 0], dark: [128, 0, 255] };
const CAMPUS_OPACITY = 0.5;

export type Theme = 'light' | 'dark';
export type Host = 'esri' | 'campus';

/** What a pixel looks like with the campus map drawn over `below`. */
export function campusOver(theme: Theme, below: Rgb): Rgb {
	return CAMPUS[theme].map((channel, i) =>
		Math.round(channel * CAMPUS_OPACITY + below[i] * (1 - CAMPUS_OPACITY))
	) as Rgb;
}

const PORTAL_HOST = new URL(PORTAL_URL).host;
const CAMPUS_TILES = `https://${PORTAL_HOST}/server/rest/services/Campus/VectorTileServer`;
const ESRI_TILES =
	'https://basemaps.arcgis.com/arcgis/rest/services/World_Basemap_v2/VectorTileServer';

// The items behind Esri's `dark-gray-vector` basemap: the map, and the labels on top of it.
const ESRI_DARK_BASE = '5e9b3685f4c24d8781073dd928ebda50';
const ESRI_DARK_LABELS = '747cb7a5329c478cbe6981076cc879c5';

const SDK_ASSETS = path.join(
	path.dirname(createRequire(import.meta.url).resolve('@arcgis/core/package.json')),
	'assets'
);

const WORLD = 20037508.342787;
const mercator = { wkid: 102100, latestWkid: 3857 };

function tileService() {
	const resolution = (level: number) => (WORLD * 2) / 512 / 2 ** level;
	return {
		currentVersion: 12.1,
		name: 'Basemap',
		capabilities: 'TilesOnly',
		type: 'indexedVector',
		defaultStyles: 'resources/styles',
		tiles: ['tile/{z}/{y}/{x}.pbf'],
		initialExtent: {
			xmin: -WORLD,
			ymin: -WORLD,
			xmax: WORLD,
			ymax: WORLD,
			spatialReference: mercator
		},
		fullExtent: {
			xmin: -WORLD,
			ymin: -WORLD,
			xmax: WORLD,
			ymax: WORLD,
			spatialReference: mercator
		},
		minScale: 295828763.7957775,
		maxScale: 564.248588,
		minLOD: 0,
		maxLOD: 19,
		tileInfo: {
			rows: 512,
			cols: 512,
			dpi: 96,
			format: 'pbf',
			origin: { x: -WORLD, y: WORLD },
			spatialReference: mercator,
			lods: Array.from({ length: 20 }, (_, level) => ({
				level,
				resolution: resolution(level),
				scale: 295828763.7957775 / 2 ** level
			}))
		}
	};
}

function style(tiles: string, color: Rgb | null, opacity = 1) {
	return {
		version: 8,
		sources: { esri: { type: 'vector', url: tiles } },
		layers: color
			? [
					{
						id: 'background',
						type: 'background',
						paint: { 'background-color': `rgb(${color.join(',')})`, 'background-opacity': opacity }
					}
				]
			: []
	};
}

function esri(url: URL): object | null {
	if (url.host === 'cdn.arcgis.com' && url.pathname.endsWith('/styles/root.json')) {
		if (url.pathname.includes(ESRI_DARK_LABELS)) return style(ESRI_TILES, null);
		const theme = url.pathname.includes(ESRI_DARK_BASE) ? 'dark' : 'light';
		return style(ESRI_TILES, ESRI[theme]);
	}
	if (url.pathname.endsWith('/VectorTileServer')) return tileService();
	if (url.host === 'static.arcgis.com') return { contributors: [] };
	return null;
}

function campus(url: URL): object | null {
	if (url.pathname.endsWith('/portals/self')) {
		return { id: '0123456789ABCDEF', name: 'Campus GIS', isPortal: true, access: 'public' };
	}
	if (url.pathname.endsWith('/styles/root.json')) {
		const theme = url.pathname.includes(DARK_ITEM) ? 'dark' : 'light';
		return style(CAMPUS_TILES, CAMPUS[theme], CAMPUS_OPACITY);
	}
	const item = [LIGHT_ITEM, DARK_ITEM].find((id) => url.pathname.endsWith(`/items/${id}`));
	if (item) {
		return {
			id: item,
			title: 'Campus Map',
			type: 'Vector Tile Service',
			typeKeywords: ['Vector Tile Style Editor'],
			access: 'public',
			url: CAMPUS_TILES
		};
	}
	if (url.pathname.endsWith('/VectorTileServer')) return tileService();
	return null;
}

/**
 * Answers for every other host the page asks, so that the real ArcGIS SDK draws maps
 * without the network. `down` hosts can't be reached.
 *
 * @returns the requests nothing here answers. They fail, and a test should expect none.
 */
export async function serveBasemaps(context: BrowserContext, down: Host[] = []) {
	const unanswered: string[] = [];

	await context.route(
		(url) => url.protocol.startsWith('http') && url.origin !== APP_URL,
		async (route: Route) => {
			const url = new URL(route.request().url());

			// The SDK's fonts, translations and WebAssembly, which npm installed a copy of.
			const asset = /\/@arcgis\/core\/assets\/(.+)$/.exec(url.pathname);
			if (url.host === 'js.arcgis.com' && asset) {
				return route.fulfill({ path: path.join(SDK_ASSETS, asset[1]) });
			}

			const host: Host = url.host === PORTAL_HOST ? 'campus' : 'esri';
			if (down.includes(host)) return route.abort('connectionrefused');
			// No streets are needed: the styles are a background and nothing else.
			if (url.pathname.endsWith('.pbf')) {
				return route.fulfill({ contentType: 'application/x-protobuf', body: '' });
			}
			const body = host === 'campus' ? campus(url) : esri(url);
			if (body) {
				return route.fulfill({ json: body, headers: { 'Access-Control-Allow-Origin': '*' } });
			}
			unanswered.push(url.href);
			return route.abort();
		}
	);

	return unanswered;
}
