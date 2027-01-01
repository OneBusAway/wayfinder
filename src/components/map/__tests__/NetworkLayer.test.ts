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

const PADDING = { top: 1, right: 2, bottom: 3, left: 4 };

function viewOf(overrides: Partial<NetworkView> = {}): NetworkView {
	return {
		matched: null,
		pointed: null,
		dark: false,
		shown: null,
		getFitPadding: () => PADDING,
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

	describe('narrowed down to some of the routes', () => {
		const drawnIds = (provider: ReturnType<typeof createMockMapProvider>) =>
			provider.drawNetwork.mock.lastCall?.[0].map((route: { id: string }) => route.id);

		it('draws and counts only those, and moves the map to them', async () => {
			const { provider, view, rerender } = setup();
			await vi.waitFor(() => expect(view?.onVehicleCount).toHaveBeenLastCalledWith(1));
			expect(provider.fitToBounds).not.toHaveBeenCalled();

			const narrowed = viewOf({ shown: new Set(['r_40']) });
			await rerender({ view: narrowed });
			await vi.waitFor(() => expect(drawnIds(provider)).toEqual(['r_40']));
			expect(narrowed.onVehicleCount).toHaveBeenLastCalledWith(0);
			expect(provider.fitToBounds).toHaveBeenCalledTimes(1);
			const [bounds, options] = provider.fitToBounds.mock.calls[0];
			expect(bounds.north).toBeCloseTo(40.7);
			expect(bounds.south).toBeCloseTo(38.5);
			expect(bounds.east).toBeCloseTo(-120.2 + 0, 0);
			expect(options).toEqual({ padding: PADDING });
			// The vehicles of the region are the same ones, already here.
			expect(loadNetworkVehicles).toHaveBeenCalledTimes(1);
		});

		it('leaves the map where it is on coming back, and on showing them all again', async () => {
			const shown = new Set(['r_1']);
			const { provider, rerender } = setup(viewOf({ shown }));
			await vi.waitFor(() => expect(provider.fitToBounds).toHaveBeenCalledTimes(1));
			await rerender({ view: null });
			await vi.waitFor(() => expect(provider.clearNetwork).toHaveBeenCalled());
			expect(provider.drawNetwork).toHaveBeenCalledTimes(1);

			await rerender({ view: viewOf({ shown }) });
			await vi.waitFor(() => expect(provider.drawNetwork).toHaveBeenCalledTimes(2));
			expect(drawnIds(provider)).toEqual(['r_1']);
			await rerender({ view: viewOf() });
			await vi.waitFor(() => expect(drawnIds(provider)).toEqual(['r_1', 'r_40']));
			expect(provider.fitToBounds).toHaveBeenCalledTimes(1);
		});

		it('gives the map back to the stops when none of them has a line', async () => {
			const { provider, onShown, rerender } = setup();
			await vi.waitFor(() => expect(onShown).toHaveBeenLastCalledWith(true));
			await rerender({ view: viewOf({ shown: new Set(['r_unmapped']) }) });
			await vi.waitFor(() => expect(onShown).toHaveBeenLastCalledWith(false));
			expect(provider.fitToBounds).not.toHaveBeenCalled();
		});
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

	it('keeps the newest positions when an older answer comes after them', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		try {
			const slow = Promise.withResolvers<typeof VEHICLES>();
			loadNetworkVehicles.mockReturnValueOnce(slow.promise).mockResolvedValueOnce([VEHICLES[0]]);
			const { provider, view } = setup();
			await vi.waitFor(() => expect(loadNetworkVehicles).toHaveBeenCalledTimes(1));
			vi.advanceTimersByTime(30_000);
			await vi.waitFor(() => expect(view?.onVehicleCount).toHaveBeenLastCalledWith(1));

			slow.resolve([VEHICLES[0], VEHICLES[0]]);
			await new Promise((resolve) => setTimeout(resolve, 50));
			expect(view?.onVehicleCount).toHaveBeenLastCalledWith(1);
			expect(provider.drawNetworkVehicles.mock.lastCall?.[0]).toHaveLength(1);
		} finally {
			vi.useRealTimers();
		}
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
