import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

/**
 * Detail that competes with stops and routes for attention. Transit lines are the
 * app's to draw, and buildings, footpaths and road shields don't help find a stop.
 */
const HIDDEN_LAYERS = /highway_path|name-path|building|railway|shield|aeroway-taxiway/;

/** Neutral grays, so that every route color reads against them. */
const DARK = {
	background: '#1d2125',
	water: '#14171b',
	park: '#1c2624',
	majorRoad: '#373e45',
	minorRoad: '#2c3238',
	label: '#959da6'
};

function darkColorOf(id: string) {
	if (/casing/.test(id)) return DARK.background;
	if (/water/.test(id)) return DARK.water;
	if (/park|wood/.test(id)) return DARK.park;
	if (/major|motorway/.test(id)) return DARK.majorRoad;
	if (/minor|boundary|runway/.test(id)) return DARK.minorRoad;
	return DARK.background;
}

function darken(layer: LayerSpecification): LayerSpecification {
	const color = darkColorOf(layer.id);
	switch (layer.type) {
		case 'background':
			return { ...layer, paint: { 'background-color': DARK.background } };
		case 'fill':
			return { ...layer, paint: { 'fill-color': color } };
		case 'line':
			return { ...layer, paint: { ...layer.paint, 'line-color': color, 'line-opacity': 1 } };
		case 'symbol':
			return {
				...layer,
				paint: { ...layer.paint, 'text-color': DARK.label, 'text-halo-color': DARK.background }
			};
		default:
			return layer;
	}
}

/** OpenFreeMap's positron style with less on it, in the app's light or dark theme. */
export function quietBasemap(
	style: StyleSpecification,
	{ dark }: { dark: boolean }
): StyleSpecification {
	const layers = style.layers.filter(({ id }) => !HIDDEN_LAYERS.test(id));
	return { ...style, layers: dark ? layers.map(darken) : layers };
}
