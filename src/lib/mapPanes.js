/* eslint-disable no-restricted-syntax */
/**
 * Stacking layers for the stop-selection route overlay.
 *
 * The OSM provider maps these to Leaflet panes (whose z-index it assigns
 * explicitly — createPane does not). The Google provider maps them to Polyline
 * zIndex values. Callers pick a layer by name and stay provider-agnostic.
 *
 * Every casing must render below every colored stroke, or one route's casing
 * paints over its neighbor's line. The promoted layer carries the route whose
 * arrival the rider has expanded.
 */
export const ROUTE_PANE = {
	CASING: 'obaRouteCasing',
	LINE: 'obaRoute',
	PROMOTED: 'obaRoutePromoted'
};

/**
 * Where each line layer's direction arrows go when the provider draws them as
 * shapes of their own (Leaflet). They need a pane above their line: reordering
 * lines within a pane would otherwise lift a line over its own arrows.
 */
export const ROUTE_ARROW_PANE = {
	[ROUTE_PANE.LINE]: 'obaRouteArrows',
	[ROUTE_PANE.PROMOTED]: 'obaRoutePromotedArrows'
};

/** Leaflet pane z-indexes. Below markerPane (600) so markers stay on top. */
export const ROUTE_PANE_Z_INDEX = {
	[ROUTE_PANE.CASING]: 402,
	[ROUTE_PANE.LINE]: 403,
	[ROUTE_ARROW_PANE[ROUTE_PANE.LINE]]: 404,
	[ROUTE_PANE.PROMOTED]: 405,
	[ROUTE_ARROW_PANE[ROUTE_PANE.PROMOTED]]: 406
};

/**
 * Stacking order for the markers above the route lines. Vehicles sit above
 * ordinary stops, but never hide the stop the rider opened; only the vehicle
 * they picked goes over that.
 *
 * Leaflet follows all of it. Google uses it for vehicles, and ArcGIS not at all:
 * both draw stops in a layer of their own above every vehicle.
 *
 * The gaps are wide because Leaflet adds each marker's vertical pixel position
 * to its offset, so markers a screen apart must still not trade places.
 */
export const MARKER_Z_INDEX = {
	STOP: 0,
	VEHICLE: 10_000,
	SELECTED_STOP: 20_000,
	HIGHLIGHTED_VEHICLE: 30_000
};

/** @param {import('$lib/MapHelpers/vehicleIcon').VehicleEmphasis} emphasis */
export function vehicleZIndex(emphasis) {
	return emphasis === 'selected' || emphasis === 'pointed'
		? MARKER_Z_INDEX.HIGHLIGHTED_VEHICLE
		: MARKER_Z_INDEX.VEHICLE;
}

/**
 * On-demand zones sit below every route layer so routes and stops stay legible
 * over a filled zone.
 */
export const ZONE_PANE = 'obaZones';
export const ZONE_PANE_Z_INDEX = 401;

/**
 * The rider's own location, which Leaflet draws as a shape and so would put under
 * the route lines. Above all of those, and below the markers.
 */
export const USER_LOCATION_PANE = 'obaUserLocation';
export const USER_LOCATION_PANE_Z_INDEX = 450;
