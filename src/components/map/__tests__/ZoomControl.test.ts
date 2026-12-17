import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import L from 'leaflet';
import ArcGISMapProvider from '$lib/Provider/ArcGISMapProvider.svelte.js';
import GoogleMapProvider from '$lib/Provider/GoogleMapProvider.svelte.js';
import OpenStreetMapProvider from '$lib/Provider/OpenStreetMapProvider.svelte.js';
import ZoomControl from '../ZoomControl.svelte';

// vitest-setup replaces navigator with a bare stub, but Leaflet reads these
// properties as soon as it is imported.
vi.hoisted(() => {
	Object.assign(navigator, { platform: '', userAgent: 'jsdom' });
});

vi.mock('$app/environment', () => ({ browser: true }));

const MAX_ZOOM = 18;
const MIN_ZOOM = 2;

function createLeafletProvider() {
	const provider = new OpenStreetMapProvider(vi.fn());
	provider.map = L.map(document.createElement('div'), {
		maxZoom: MAX_ZOOM,
		minZoom: MIN_ZOOM,
		zoomAnimation: false
	}).setView([47.6, -122.3], 10);
	return provider;
}

/** The parts of google.maps.Map that the zoom buttons rely on. */
class FakeGoogleMap {
	listeners = new Set<() => void>();
	mapTypes = { get: () => ({ maxZoom: MAX_ZOOM, minZoom: MIN_ZOOM }) };
	zoom = 10;

	addListener(_event: string, callback: () => void) {
		this.listeners.add(callback);
		return { remove: () => this.listeners.delete(callback) };
	}

	getMapTypeId() {
		return 'roadmap';
	}

	getZoom() {
		return this.zoom;
	}

	setZoom(zoom: number) {
		this.zoom = zoom;
		for (const callback of this.listeners) callback();
	}
}

function createGoogleProvider() {
	const provider = new GoogleMapProvider('key', vi.fn());
	Object.assign(provider, { map: new FakeGoogleMap() });
	return provider;
}

/** The parts of the ArcGIS MapView that the zoom buttons rely on. */
class FakeArcGISView {
	constraints = { effectiveMaxZoom: MAX_ZOOM, effectiveMinZoom: MIN_ZOOM };
	listeners = new Set<() => void>();
	zoom = 10;

	async goTo({ zoom }: { zoom: number }) {
		this.zoom = zoom;
		for (const callback of this.listeners) callback();
	}
}

function createArcGISProvider() {
	const provider = new ArcGISMapProvider('key', null, vi.fn());
	const view = new FakeArcGISView();
	Object.assign(provider, {
		reactiveUtils: {
			watch: (_getValue: () => unknown, callback: () => void) => {
				view.listeners.add(callback);
				return { remove: () => view.listeners.delete(callback) };
			}
		},
		view
	});
	return provider;
}

describe.each([
	{ createProvider: createArcGISProvider, name: 'ArcGIS' },
	{ createProvider: createLeafletProvider, name: 'Leaflet' },
	{ createProvider: createGoogleProvider, name: 'Google' }
])('ZoomControl on $name', ({ createProvider }) => {
	let mapProvider: ReturnType<typeof createProvider>;

	beforeEach(() => {
		mapProvider = createProvider();
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	const zoomInButton = () => screen.getByRole('button', { name: 'map.zoom_in' });
	const zoomOutButton = () => screen.getByRole('button', { name: 'map.zoom_out' });

	it('zooms the map in and out one step', async () => {
		const user = userEvent.setup();
		render(ZoomControl, { mapProvider });

		await user.click(zoomInButton());
		expect(mapProvider.getZoom()).toBe(11);

		await user.click(zoomOutButton());
		expect(mapProvider.getZoom()).toBe(10);
	});

	it('zooms three steps while Shift is held', async () => {
		const user = userEvent.setup();
		render(ZoomControl, { mapProvider });

		await user.keyboard('{Shift>}');
		await user.click(zoomInButton());
		await user.keyboard('{/Shift}');

		expect(mapProvider.getZoom()).toBe(13);
	});

	it('marks each button disabled at its zoom limit, however the map got there', async () => {
		render(ZoomControl, { mapProvider });
		expect(zoomInButton()).toHaveAttribute('aria-disabled', 'false');
		expect(zoomOutButton()).toHaveAttribute('aria-disabled', 'false');

		mapProvider.zoomBy(MAX_ZOOM - mapProvider.getZoom());
		await waitFor(() => expect(zoomInButton()).toHaveAttribute('aria-disabled', 'true'));
		expect(zoomOutButton()).toHaveAttribute('aria-disabled', 'false');

		mapProvider.zoomBy(MIN_ZOOM - mapProvider.getZoom());
		await waitFor(() => expect(zoomOutButton()).toHaveAttribute('aria-disabled', 'true'));
		expect(zoomInButton()).toHaveAttribute('aria-disabled', 'false');
	});

	it.each([
		{ button: zoomInButton, limit: MAX_ZOOM, name: 'in' },
		{ button: zoomOutButton, limit: MIN_ZOOM, name: 'out' }
	])('stays focusable but stops zooming $name at the limit', async ({ button, limit }) => {
		const user = userEvent.setup();
		render(ZoomControl, { mapProvider });
		mapProvider.zoomBy(limit - mapProvider.getZoom());
		await waitFor(() => expect(button()).toHaveAttribute('aria-disabled', 'true'));
		const zoomBy = vi.spyOn(mapProvider, 'zoomBy');

		expect(button()).toBeEnabled();
		button().focus();
		await user.keyboard('{Enter}');

		expect(button()).toHaveFocus();
		expect(zoomBy).not.toHaveBeenCalled();
	});
});
