import { describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { networkLineStyle } from '$lib/network/style';
import { BasemapNetwork, type NetworkLines } from '../basemapNetwork';

const ROUTES: NetworkLines[] = [
	{
		id: 'r1',
		color: '#ff0000',
		weight: 3,
		opacity: 1,
		lines: [
			[
				[-122.3, 47.6],
				[-122.2, 47.7]
			]
		]
	}
];

/** As much of a MapLibre map as the network touches. */
function fakeMap() {
	const layers = new Map<string, { id: string; type: string; filter?: unknown }>();
	const sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
	const listeners = new Map<string, () => void>();
	const map = {
		layers,
		sources,
		before: [] as (string | undefined)[],
		load() {
			listeners.get('style.load')?.();
		},
		on: vi.fn((event: string, listener: () => void) => listeners.set(event, listener)),
		off: vi.fn((event: string) => listeners.delete(event)),
		getLayer: (id: string) => layers.get(id),
		getSource: (id: string) => sources.get(id),
		getLayersOrder: () => ['water', 'street-names'],
		addSource: vi.fn((id: string) => sources.set(id, { setData: vi.fn() })),
		removeSource: vi.fn((id: string) => sources.delete(id)),
		addLayer: vi.fn((layer: { id: string; type: string; filter?: unknown }, before?: string) => {
			layers.set(layer.id, layer);
			map.before.push(before);
		}),
		removeLayer: vi.fn((id: string) => layers.delete(id)),
		setFeatureState: vi.fn(),
		project: () => ({ x: 100, y: 100 }),
		queryRenderedFeatures: vi.fn(() => [{ properties: { id: 'r1' } }])
	};
	layers.set('water', { id: 'water', type: 'fill' });
	layers.set('street-names', { id: 'street-names', type: 'symbol' });
	return map;
}

function attach(network: BasemapNetwork, map: ReturnType<typeof fakeMap>, { loaded = true } = {}) {
	network.attach(map as unknown as MapLibreMap);
	if (loaded) map.load();
}

describe('BasemapNetwork', () => {
	it('draws the routes and vehicles under the names on the basemap', () => {
		const map = fakeMap();
		const network = new BasemapNetwork();
		attach(network, map);
		network.setRoutes(ROUTES);

		expect(map.addSource).toHaveBeenCalledWith(
			'oba-network',
			expect.objectContaining({
				promoteId: 'id',
				data: expect.objectContaining({
					features: [
						expect.objectContaining({
							properties: { id: 'r1', color: '#ff0000', weight: 3, opacity: 1 },
							geometry: { type: 'MultiLineString', coordinates: ROUTES[0].lines }
						})
					]
				})
			})
		);
		expect([...map.layers.keys()]).toEqual(
			expect.arrayContaining(['oba-network-lines', 'oba-network-front', 'oba-network-vehicles'])
		);
		expect(map.before).toEqual(['street-names', 'street-names', 'street-names']);
	});

	it('waits for a basemap whose style has not arrived', () => {
		const map = fakeMap();
		const network = new BasemapNetwork();
		attach(network, map, { loaded: false });
		network.setRoutes(ROUTES);
		expect(map.addSource).not.toHaveBeenCalled();

		map.load();
		expect(map.layers.has('oba-network-lines')).toBe(true);
	});

	it('draws again on the basemap that replaces the first', () => {
		const network = new BasemapNetwork();
		attach(network, fakeMap());
		network.setRoutes(ROUTES);
		network.setStyles(new Map([['r1', { color: '#00ff00', weight: 5, opacity: 1 }]]), 'r1');

		const next = fakeMap();
		attach(network, next);
		expect(next.layers.has('oba-network-lines')).toBe(true);
		for (const source of ['oba-network', 'oba-network-front']) {
			expect(next.addSource).toHaveBeenCalledWith(
				source,
				expect.objectContaining({
					data: expect.objectContaining({
						features: [
							expect.objectContaining({
								properties: { id: 'r1', color: '#00ff00', weight: 5, opacity: 1 }
							})
						]
					})
				})
			);
		}
	});

	it('restyles routes and brings one to the front without sending the lines again', () => {
		const map = fakeMap();
		const network = new BasemapNetwork();
		attach(network, map);
		network.setRoutes(ROUTES);
		network.setStyles(new Map([['r1', { color: '#00ff00', weight: 5, opacity: 0.2 }]]), 'r1');

		expect(map.addSource).toHaveBeenCalledTimes(3);
		expect(map.sources.get('oba-network')?.setData).not.toHaveBeenCalled();
		expect(map.setFeatureState).toHaveBeenCalledWith(
			{ source: 'oba-network', id: 'r1' },
			{ color: '#00ff00', weight: 5, opacity: 0.2 }
		);
		expect(map.sources.get('oba-network-front')?.setData).toHaveBeenLastCalledWith(
			expect.objectContaining({
				features: [expect.objectContaining({ properties: expect.objectContaining({ id: 'r1' }) })]
			})
		);
	});

	it('replaces the vehicles', () => {
		const map = fakeMap();
		const network = new BasemapNetwork();
		attach(network, map);
		network.setRoutes(ROUTES);
		network.setDots([{ lat: 47.6, lon: -122.3, color: '#ff0000', radius: 4, opacity: 1 }]);

		expect(map.sources.get('oba-network-vehicles')?.setData).toHaveBeenCalledWith(
			expect.objectContaining({
				features: [
					expect.objectContaining({ geometry: { type: 'Point', coordinates: [-122.3, 47.6] } })
				]
			})
		);
	});

	it('finds the route searched for under a faded one', () => {
		const map = fakeMap();
		const network = new BasemapNetwork();
		attach(network, map);
		network.setRoutes([ROUTES[0], { ...ROUTES[0], id: 'r2' }]);
		const { color, weight } = ROUTES[0];
		const faded = networkLineStyle(
			{ id: 'r1', color, isBus: false },
			{ matched: new Set(['r2']), pointed: null },
			false
		);
		network.setStyles(new Map([['r1', { ...faded, weight }]]), null);
		map.queryRenderedFeatures.mockReturnValue([
			{ properties: { id: 'r1' } },
			{ properties: { id: 'r2' } }
		]);
		expect(network.routeAt({ lng: -122.3, lat: 47.6 })).toBe('r2');

		map.queryRenderedFeatures.mockReturnValue([{ properties: { id: 'r1' } }]);
		expect(network.routeAt({ lng: -122.3, lat: 47.6 })).toBe('r1');
	});

	it('finds the route at a place, and none once cleared', () => {
		const map = fakeMap();
		const network = new BasemapNetwork();
		attach(network, map);
		network.setRoutes(ROUTES);
		expect(network.routeAt({ lng: -122.3, lat: 47.6 })).toBe('r1');
		expect(map.queryRenderedFeatures).toHaveBeenCalledWith(
			[
				[94, 94],
				[106, 106]
			],
			{ layers: ['oba-network-front', 'oba-network-lines'] }
		);

		network.clear();
		expect(map.layers.has('oba-network-lines')).toBe(false);
		expect(map.sources.has('oba-network')).toBe(false);
		expect(network.routeAt({ lng: -122.3, lat: 47.6 })).toBeNull();
	});
});
