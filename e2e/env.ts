import { readFileSync } from 'node:fs';

export const APP_PORT = 4190;
export const UPSTREAM_PORT = 4191;
export const APP_URL = `http://localhost:${APP_PORT}`;
const UPSTREAM_URL = `http://localhost:${UPSTREAM_PORT}`;

/** Never contacted: `basemaps.ts` answers for it. */
export const PORTAL_URL = 'https://gis.example.test/portal';
export const LIGHT_ITEM = 'a'.repeat(32);
export const DARK_ITEM = 'd'.repeat(32);

export const CENTER = { lat: 32.88, lon: -117.236 };

const schema: Record<string, { deprecatedNames?: string[] }> = JSON.parse(
	readFileSync(new URL('../env-schema.json', import.meta.url), 'utf8')
);
const names = Object.entries(schema).flatMap(([name, rule]) => [
	name,
	...(rule.deprecatedNames ?? [])
]);

/**
 * The whole configuration of the app under test. Every known setting is given a
 * value, empty if need be, so that nothing comes from the developer's own `.env`.
 */
export const APP_ENV: Record<string, string> = {
	...Object.fromEntries(names.map((name) => [name, ''])),
	BUILD_DIR: 'build-e2e',
	PORT: String(APP_PORT),
	ORIGIN: APP_URL,
	METRICS_PORT: String(APP_PORT + 2),
	COLOR_BRAND_PRIMARY: '#182b49',
	COLOR_BRAND_PRIMARY_FOREGROUND: '#ffffff',
	COLOR_BRAND_ACCENT: '#00629b',
	COLOR_SURFACE: '#ffffff',
	COLOR_SURFACE_FOREGROUND: '#000000',
	PRIVATE_OBA_API_KEY: 'test',
	PRIVATE_OBA_GEOCODER_PROVIDER: 'google',
	PUBLIC_ANALYTICS_PROVIDER: 'none',
	PUBLIC_ARCGIS_CUSTOM_BASEMAP_URL: `${PORTAL_URL}/home/item.html?id=${LIGHT_ITEM}`,
	PUBLIC_ARCGIS_CUSTOM_BASEMAP_DARK_URL: `${PORTAL_URL}/home/item.html?id=${DARK_ITEM}`,
	PUBLIC_ARCGIS_CUSTOM_BASEMAP_MODE: 'overlay',
	PUBLIC_DISTANCE_UNIT: 'imperial',
	PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'false',
	PUBLIC_NAV_BAR_LINKS: '{}',
	PUBLIC_OBA_LOGO_URL: '/oba-logo.svg',
	PUBLIC_OBA_MAP_PROVIDER: 'arcgis',
	PUBLIC_OBA_REGION_CENTER_LAT: String(CENTER.lat),
	PUBLIC_OBA_REGION_CENTER_LNG: String(CENTER.lon),
	PUBLIC_OBA_REGION_NAME: 'Test Campus',
	PUBLIC_OBA_SERVER_URL: `${UPSTREAM_URL}/`,
	PUBLIC_OBA_TIMEZONE: 'America/Los_Angeles',
	PUBLIC_OTP_SERVER_URL: `${UPSTREAM_URL}/otp`
};
