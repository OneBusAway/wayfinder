import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The setup file's navigator has no name, which Leaflet reads as it loads.
vi.hoisted(() => {
	Object.assign(navigator, { userAgent: 'test', platform: 'test' });
});

vi.mock('$app/environment', () => ({ browser: true }));

import L from 'leaflet';
import OpenStreetMapProvider from '../OpenStreetMapProvider.svelte.js';

let provider: OpenStreetMapProvider;
let map: L.Map;

beforeEach(() => {
	vi.stubGlobal('L', L);
	map = L.map(document.createElement('div')).setView([47.6, -122.3], 12);
	provider = new OpenStreetMapProvider(vi.fn());
	provider.map = map as never;
	provider.L = L as never;
	vi.spyOn(provider._network, 'routeAt').mockReturnValue('r1');
	provider.enableContextMenu();
});

afterEach(() => {
	map.remove();
	vi.unstubAllGlobals();
});

function click() {
	const latlng = L.latLng(47.6, -122.3);
	map.fire('preclick', { latlng });
	map.fire('click', { latlng });
}

it('opens the route of a line that is clicked', () => {
	const onSelect = vi.fn();
	provider.drawNetwork([], { onSelect });
	click();
	expect(onSelect).toHaveBeenCalledWith('r1');
});

it('only closes a context menu that was open before the routes were drawn', () => {
	const onSelect = vi.fn();
	provider.showContextMenu(L.latLng(47.6, -122.3));
	provider.drawNetwork([], { onSelect });
	click();
	expect(onSelect).not.toHaveBeenCalled();
	click();
	expect(onSelect).toHaveBeenCalledTimes(1);
});

it('fits the latest bounds once a zoom that was under way ends', () => {
	const fitBounds = vi.spyOn(map, 'fitBounds').mockReturnValue(map);
	const zooming = map as L.Map & { _animatingZoom: boolean };
	const boundsAt = (south: number) => ({ north: south + 1, south, east: -122, west: -123 });

	zooming._animatingZoom = true;
	provider.fitToBounds(boundsAt(45));
	provider.fitToBounds(boundsAt(47));
	expect(fitBounds).not.toHaveBeenCalled();

	zooming._animatingZoom = false;
	map.fire('moveend');
	expect(fitBounds).toHaveBeenCalledTimes(1);
	expect((fitBounds.mock.calls[0][0] as L.LatLngBounds).getSouth()).toBe(47);
	map.fire('moveend');
	expect(fitBounds).toHaveBeenCalledTimes(1);
});

it.each([
	['setCenter', () => provider.setCenter({ lat: 47, lng: -122 })],
	['panTo', () => provider.panTo(47, -122)],
	['flyTo', () => provider.flyTo(47, -122)]
])('drops a fit that waits for a zoom once %s sends the map elsewhere', (_name, move) => {
	const fitBounds = vi.spyOn(map, 'fitBounds').mockReturnValue(map);
	for (const method of ['setView', 'panTo', 'flyTo'] as const) {
		vi.spyOn(map, method).mockReturnValue(map);
	}
	const zooming = map as L.Map & { _animatingZoom: boolean };

	zooming._animatingZoom = true;
	provider.fitToBounds({ north: 48, south: 47, east: -122, west: -123 });
	move();
	zooming._animatingZoom = false;
	map.fire('moveend');

	expect(fitBounds).not.toHaveBeenCalled();
});

it('goes on waiting when the map reports a move before the zoom has ended', () => {
	const fitBounds = vi.spyOn(map, 'fitBounds').mockReturnValue(map);
	const zooming = map as L.Map & { _animatingZoom: boolean };

	zooming._animatingZoom = true;
	provider.fitToBounds({ north: 48, south: 47, east: -122, west: -123 });
	// As a resize does.
	map.fire('moveend');
	expect(fitBounds).not.toHaveBeenCalled();

	zooming._animatingZoom = false;
	map.fire('moveend');
	expect(fitBounds).toHaveBeenCalledTimes(1);
});

it.each([
	['setCenter', 'setView', () => provider.setCenter({ lat: 47, lng: -122 })],
	['panTo', 'panTo', () => provider.panTo(47, -122)],
	['flyTo', 'flyTo', () => provider.flyTo(47, -122)]
] as const)('%s waits for a zoom that is under way', (_name, method, move) => {
	const moved = vi.spyOn(map, method).mockReturnValue(map);
	const zooming = map as L.Map & { _animatingZoom: boolean };

	zooming._animatingZoom = true;
	move();
	expect(moved).not.toHaveBeenCalled();

	zooming._animatingZoom = false;
	map.fire('moveend');
	expect(moved).toHaveBeenCalledTimes(1);
});

it('keeps a route hidden through the end of a zoom that its fit waits for', async () => {
	const flyToBounds = vi.spyOn(map, 'flyToBounds').mockReturnValue(map);
	const reveal = vi.spyOn(provider, 'revealPolylines').mockReturnValue(undefined);
	const line = L.polyline([
		[47, -123],
		[48, -122]
	]);
	provider.polylines = [line] as never;
	const zooming = map as L.Map & { _animatingZoom: boolean };

	zooming._animatingZoom = true;
	const fitted = provider.fitToPolylines();
	zooming._animatingZoom = false;
	map.fire('moveend');
	expect(flyToBounds).toHaveBeenCalledTimes(1);
	expect(reveal).not.toHaveBeenCalled();

	map.fire('moveend');
	expect(reveal).toHaveBeenCalledTimes(1);
	expect(await fitted).toBe(true);
});

it('forgets a move that waits for a zoom once the map is gone', () => {
	vi.spyOn(map, 'remove').mockReturnValue(map);
	const zooming = map as L.Map & { _animatingZoom: boolean };
	zooming._animatingZoom = true;
	provider.setCenter({ lat: 47, lng: -122 });
	provider.destroy();
	// As the timer of a resize does, which Leaflet leaves running.
	expect(() => map.fire('moveend')).not.toThrow();
	vi.mocked(map.remove).mockRestore();
});

it('says when a fit has ended, and not before its zoom has', async () => {
	vi.spyOn(map, 'fitBounds').mockReturnValue(map);
	const zooming = map as L.Map & { _animatingZoom: boolean };
	const handleEnd = vi.fn();
	provider.fitToBounds({ north: 48, south: 47, east: -122, west: -123 }).then(handleEnd);

	zooming._animatingZoom = true;
	map.fire('moveend');
	await Promise.resolve();
	expect(handleEnd).not.toHaveBeenCalled();

	zooming._animatingZoom = false;
	map.fire('moveend');
	await Promise.resolve();
	expect(handleEnd).toHaveBeenCalledWith(true);
});

it('says when a fit that waited for a zoom was given up for another move', async () => {
	const zooming = map as L.Map & { _animatingZoom: boolean };
	zooming._animatingZoom = true;
	const fitted = provider.fitToBounds({ north: 48, south: 47, east: -122, west: -123 });
	provider.setCenter({ lat: 40, lng: -100 });
	expect(await fitted).toBe(false);
	zooming._animatingZoom = false;
});

it('says when a fit under way was given up for another move', async () => {
	vi.spyOn(map, 'fitBounds').mockReturnValue(map);
	const fitted = provider.fitToBounds({ north: 48, south: 47, east: -122, west: -123 });
	provider.setCenter({ lat: 40, lng: -100 });
	expect(await fitted).toBe(false);
});

it('leaves the map where a fit put it, and not on the flight it cut short', async () => {
	const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
	// Halfway through a flight, which goes by way of fractional zooms.
	const flying = map as L.Map & { _move(center: L.LatLng, zoom: number): void };
	flying._move(L.latLng(46.5, -122.9), 8.4);
	// As in a browser: jsdom has no transitions, for which Leaflet animates no zoom.
	Object.assign(map, { _zoomAnimated: true, _nothingToAnimate: () => false });
	provider.fitToBounds({ north: 47.605, south: 47.604, east: -122.3, west: -122.301 });
	await nextFrame();
	await nextFrame();
	expect(map.getCenter().lat).toBeCloseTo(47.6045, 2);
	expect((map as L.Map & { _animatingZoom?: boolean })._animatingZoom).toBeFalsy();
});

it('does not take the end of a pan cut short for the end of the flight to a route', () => {
	const reveal = vi.spyOn(provider, 'revealPolylines').mockReturnValue(undefined);
	const panning = map as L.Map & { _stop(): L.Map };
	let isPanning = true;
	vi.spyOn(panning, '_stop').mockImplementation(() => {
		if (!isPanning) return map;
		isPanning = false;
		return map.fire('moveend');
	});
	// As every move of Leaflet's does first.
	vi.spyOn(map, 'flyToBounds').mockImplementation(() => panning._stop());
	provider.polylines = [
		L.polyline([
			[47, -123],
			[48, -122]
		])
	] as never;
	provider.fitToPolylines();
	expect(reveal).not.toHaveBeenCalled();
	map.fire('moveend');
	expect(reveal).toHaveBeenCalledTimes(1);
});
