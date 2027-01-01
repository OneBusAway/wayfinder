import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { createMockMapProvider } from '../../../tests/mocks/mapProviders.js';
import type { NetworkView, RegionNetwork } from '$lib/network/types';

const { loadNetwork, loadNetworkVehicles } = vi.hoisted(() => ({
	loadNetwork: vi.fn(),
	loadNetworkVehicles: vi.fn()
}));
vi.mock('$lib/network/networkData', () => ({ loadNetwork, loadNetworkVehicles }));

import NetworkLayer from '../NetworkLayer.svelte';

const NETWORK: RegionNetwork = {
	routes: [
		{ id: 'r_1', color: '28813F', isBus: false, lines: ['_p~iF~ps|U_ulLnnqC'] },
		{ id: 'r_40', color: null, isBus: true, lines: ['_p~iF~ps|U_ulLnnqC'] }
	]
};
const VEHICLES = [
	{ routeId: 'r_1', lat: 47.6, lon: -122.3 },
	{ routeId: 'r_gone', lat: 47.7, lon: -122.3 }
];

function viewOf(overrides: Partial<NetworkView> = {}): NetworkView {
	return {
		matched: null,
		pointed: null,
		dark: false,
		onRouteSelect: vi.fn(),
		onVehicleCount: vi.fn(),
		...overrides
	};
}

function setup(view: NetworkView | null = viewOf()) {
	const provider = createMockMapProvider();
	const onShown = vi.fn();
	const rendered = render(NetworkLayer, {
		mapProvider: provider as never,
		regionId: 'test-region',
		view,
		onShown
	});
	return { provider, onShown, view, ...rendered };
}

beforeEach(() => {
	loadNetwork.mockReset().mockResolvedValue(NETWORK);
	loadNetworkVehicles.mockReset().mockResolvedValue(VEHICLES);
});

describe('NetworkLayer', () => {
	it('draws nothing, and asks for nothing, until it has a view', async () => {
		const { provider, onShown } = setup(null);
		await vi.waitFor(() => expect(loadNetwork).not.toHaveBeenCalled());
		expect(provider.drawNetwork).not.toHaveBeenCalled();
		expect(onShown).not.toHaveBeenCalled();
	});

	it('draws every route, then a dot for each vehicle on one of them', async () => {
		const { provider, onShown, view } = setup();
		await vi.waitFor(() => expect(provider.drawNetwork).toHaveBeenCalled());
		const [routes] = provider.drawNetwork.mock.calls[0];
		expect(routes.map((route: { id: string }) => route.id)).toEqual(['r_1', 'r_40']);
		expect(routes[0]).toMatchObject({ color: '#28813f', lines: NETWORK.routes[0].lines });
		expect(onShown).toHaveBeenLastCalledWith(true);

		await vi.waitFor(() => expect(view?.onVehicleCount).toHaveBeenLastCalledWith(1));
		expect(provider.drawNetworkVehicles.mock.lastCall?.[0]).toHaveLength(1);
	});

	it('opens the route of a line that is tapped', async () => {
		const { provider, view } = setup();
		await vi.waitFor(() => expect(provider.drawNetwork).toHaveBeenCalled());
		provider.drawNetwork.mock.calls[0][1].onSelect('r_40');
		expect(view?.onRouteSelect).toHaveBeenCalledWith('r_40');
	});

	it('restyles, without redrawing, as the search and the pointer change', async () => {
		const { provider, rerender } = setup();
		await vi.waitFor(() => expect(provider.drawNetwork).toHaveBeenCalled());
		await rerender({ view: viewOf({ matched: new Set(['r_1']) }) });

		await vi.waitFor(() => {
			const styles = provider.styleNetwork.mock.lastCall?.[0];
			expect(styles.get('r_40').opacity).toBeLessThan(0.2);
			// Only the routes that look different now.
			expect(styles.has('r_1')).toBe(false);
		});
		expect(provider.drawNetwork).toHaveBeenCalledTimes(1);
	});

	it('recolors for a change of theme without redrawing', async () => {
		const { provider, rerender } = setup();
		await vi.waitFor(() => expect(provider.drawNetwork).toHaveBeenCalled());
		await rerender({ view: viewOf({ dark: true }) });
		await vi.waitFor(() => expect(provider.styleNetwork.mock.lastCall?.[0].has('r_40')).toBe(true));
		expect(provider.drawNetwork).toHaveBeenCalledTimes(1);
		expect(provider.clearNetwork).not.toHaveBeenCalled();
	});

	it('takes it all away with the view', async () => {
		const { provider, onShown, rerender } = setup();
		await vi.waitFor(() => expect(provider.drawNetwork).toHaveBeenCalled());
		await rerender({ view: null });
		await vi.waitFor(() => expect(provider.clearNetwork).toHaveBeenCalled());
		expect(onShown).toHaveBeenLastCalledWith(false);
	});

	it('no longer counts the vehicles of routes that are gone', async () => {
		const { view, rerender } = setup();
		await vi.waitFor(() => expect(view?.onVehicleCount).toHaveBeenLastCalledWith(1));
		loadNetwork.mockResolvedValue(null);
		await rerender({ regionId: 'another-region' });
		await vi.waitFor(() => expect(view?.onVehicleCount).toHaveBeenLastCalledWith(null));
	});

	it('leaves the map as it is for a region with too many routes', async () => {
		loadNetwork.mockResolvedValue(null);
		const { provider, onShown } = setup();
		await vi.waitFor(() => expect(loadNetwork).toHaveBeenCalledWith('test-region'));
		expect(provider.drawNetwork).not.toHaveBeenCalled();
		expect(loadNetworkVehicles).not.toHaveBeenCalled();
		expect(onShown).not.toHaveBeenCalled();
	});
});
