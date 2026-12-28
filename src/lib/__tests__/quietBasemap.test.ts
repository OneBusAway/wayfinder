import type { StyleSpecification } from 'maplibre-gl';
import { expect, test } from 'vitest';
import { quietBasemap } from '$lib/MapHelpers/quietBasemap';

const line = { type: 'line', source: 'tiles', 'source-layer': 'transportation' };
const label = { type: 'symbol', source: 'tiles', 'source-layer': 'place' };
const style = {
	version: 8,
	sources: {},
	layers: [
		{ id: 'background', type: 'background', paint: { 'background-color': '#f2f3f0' } },
		{ id: 'water', type: 'fill', source: 'tiles', paint: { 'fill-color': '#c2c8ca' } },
		{ id: 'building', type: 'fill', source: 'tiles', paint: { 'fill-color': '#eaeae5' } },
		{ ...line, id: 'highway_minor', paint: { 'line-color': '#e0e0e0', 'line-width': 2 } },
		{ ...line, id: 'railway_dashline', paint: { 'line-color': '#fafafa' } },
		{ ...label, id: 'highway-shield-us-interstate' },
		{ ...label, id: 'label_city', paint: { 'text-color': '#000', 'text-halo-width': 1 } }
	]
} as unknown as StyleSpecification;

const layer = (result: StyleSpecification, id: string) =>
	result.layers.find((candidate) => candidate.id === id) as { paint: Record<string, unknown> };

test('leaves out what a rider does not find their way by', () => {
	const ids = quietBasemap(style, { dark: false }).layers.map(({ id }) => id);
	expect(ids).toEqual(['background', 'water', 'highway_minor', 'label_city']);
});

test('keeps the light colors as they are', () => {
	const result = quietBasemap(style, { dark: false });
	expect(layer(result, 'highway_minor').paint).toEqual({
		'line-color': '#e0e0e0',
		'line-width': 2
	});
});

test('recolors for the dark theme, and nothing else', () => {
	const result = quietBasemap(style, { dark: true });
	const background = layer(result, 'background').paint['background-color'];
	expect(background).not.toBe('#f2f3f0');
	expect(layer(result, 'water').paint['fill-color']).not.toBe(background);
	expect(layer(result, 'highway_minor').paint).toMatchObject({
		'line-color': expect.not.stringMatching('#e0e0e0'),
		'line-width': 2
	});
	expect(layer(result, 'label_city').paint).toMatchObject({
		'text-halo-color': background,
		'text-halo-width': 1
	});
	// The style passed in is the map library's own copy.
	expect(layer(style, 'background').paint['background-color']).toBe('#f2f3f0');
});
