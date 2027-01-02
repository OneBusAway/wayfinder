import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GoogleMapProvider from '../GoogleMapProvider.svelte.js';

class FakeShape {
	listeners: Record<string, () => void> = {};
	setMap = vi.fn();
	setOptions = vi.fn();
	setIcon = vi.fn();
	constructor(public options: Record<string, unknown>) {
		drawn.push(this);
	}
	addListener(event: string, listener: () => void) {
		this.listeners[event] = listener;
	}
}
let drawn: FakeShape[] = [];

const style = { color: '#ff0000', weight: 4, opacity: 1 };
const ROUTES = [
	{ id: 'r1', lines: ['a', 'b'], ...style },
	{ id: 'r2', lines: ['c'], ...style }
];
const dot = { lat: 47.6, lon: -122.3, color: '#ff0000', radius: 5, opacity: 1 };

describe('the network on a Google map', () => {
	let provider: GoogleMapProvider;

	beforeEach(() => {
		drawn = [];
		vi.stubGlobal('google', {
			maps: {
				Polyline: FakeShape,
				Marker: FakeShape,
				SymbolPath: { CIRCLE: 0 },
				geometry: { encoding: { decodePath: (encoded: string) => [encoded] } }
			}
		});
		provider = new GoogleMapProvider('test-key', vi.fn());
		provider.map = {} as never;
	});

	afterEach(() => vi.unstubAllGlobals());

	it('draws each line of each route, and opens the route of one that is clicked', () => {
		const onSelect = vi.fn();
		provider.drawNetwork(ROUTES, { onSelect });
		expect(drawn.map(({ options }) => options.path)).toEqual([['a'], ['b'], ['c']]);
		drawn[2].listeners.click();
		expect(onSelect).toHaveBeenCalledWith('r2');
	});

	it('only closes the context menu with a click while that is open', () => {
		const onSelect = vi.fn();
		provider.drawNetwork(ROUTES, { onSelect });
		provider.contextMenuComponent = {} as never;
		const close = vi.spyOn(provider, 'closeContextMenu').mockImplementation(() => {
			provider.contextMenuComponent = null;
		});
		drawn[2].listeners.click();
		expect(close).toHaveBeenCalledTimes(1);
		expect(onSelect).not.toHaveBeenCalled();
		drawn[2].listeners.click();
		expect(onSelect).toHaveBeenCalledWith('r2');
	});

	it('restyles only the routes it is given, and lifts the front one', () => {
		provider.drawNetwork(ROUTES);
		provider.styleNetwork(new Map([['r1', { ...style, weight: 6 }]]), 'r1');
		const [first, second, other] = drawn;
		for (const line of [first, second]) {
			const [options] = line.setOptions.mock.lastCall!;
			expect(options.strokeWeight).toBe(6);
			expect(options.zIndex).toBeGreaterThan(line.options.zIndex as number);
		}
		expect(other.setOptions).not.toHaveBeenCalled();
	});

	it('puts faded routes under the others, which a click is for', () => {
		const faded = { ...style, opacity: 0.14 };
		provider.drawNetwork([ROUTES[0], { ...ROUTES[1], ...faded }]);
		expect(drawn[2].options.zIndex).toBeLessThan(drawn[0].options.zIndex as number);
		provider.styleNetwork(new Map([['r1', faded]]));
		expect(drawn[0].setOptions.mock.lastCall![0].zIndex).toBe(drawn[2].options.zIndex);
	});

	it('lifts the front route when its style is the one it was drawn in', () => {
		provider.drawNetwork(ROUTES);
		provider.styleNetwork(new Map(), 'r2');
		expect(drawn[2].setOptions).toHaveBeenCalledWith({ zIndex: 2 });
		expect(drawn[0].setOptions).not.toHaveBeenCalled();
	});

	it('restyles the vehicles that stay where they are, and redraws them once any moves', () => {
		const other = { ...dot, lat: 47.7 };
		provider.drawNetworkVehicles([dot, other]);
		const [first, second] = drawn;

		provider.drawNetworkVehicles([dot, { ...other, opacity: 0.1 }]);
		expect(drawn).toHaveLength(2);
		expect(first.setIcon).not.toHaveBeenCalled();
		expect(second.setIcon).toHaveBeenCalledWith(expect.objectContaining({ fillOpacity: 0.1 }));

		provider.drawNetworkVehicles([{ ...dot, lat: 47.8 }, other]);
		expect(drawn).toHaveLength(4);
		expect(first.setMap).toHaveBeenCalledWith(null);
		expect(second.setMap).toHaveBeenCalledWith(null);
	});

	it('takes it all away', () => {
		provider.drawNetwork(ROUTES);
		provider.drawNetworkVehicles([dot]);
		provider.clearNetwork();
		for (const shape of drawn) expect(shape.setMap).toHaveBeenCalledWith(null);
	});
});
