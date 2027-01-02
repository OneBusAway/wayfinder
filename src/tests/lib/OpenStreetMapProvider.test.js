/* eslint-disable no-restricted-syntax */
import { describe, test, expect, vi, beforeEach } from 'vitest';
import L from 'leaflet';
import { mount, unmount } from 'svelte';
import OpenStreetMapProvider, {
	toLeafletPadding
} from '$lib/Provider/OpenStreetMapProvider.svelte.js';
import ZoomControl from '$components/map/ZoomControl.svelte';
import { vehicleIconUrl } from '$lib/MapHelpers/vehicleIcon';
import { polylineArrowColor } from '$lib/colorUtils';
import {
	MARKER_Z_INDEX,
	ROUTE_PANE_Z_INDEX,
	USER_LOCATION_PANE,
	USER_LOCATION_PANE_Z_INDEX
} from '$lib/mapPanes.js';
import { square } from '../fixtures/onDemand.js';

// Minimal Svelte component stubs — only imported by the module, never called
// during these unit tests because we mock openStopMarker directly and never
// trigger popupopen events.
vi.mock('$components/map/StopMarker.svelte', () => ({ default: {} }));
vi.mock('$components/map/PopupContent.svelte', () => ({ default: {} }));
vi.mock('$components/map/VehicleCard.svelte', () => ({ default: {} }));
vi.mock('$components/map/ContextMenuPopup.svelte', () => ({ default: {} }));
vi.mock('$components/map/ZoomControl.svelte', () => ({ default: {} }));
vi.mock('$components/trip-planner/tripPlanPinMarker.svelte', () => ({ default: {} }));
vi.mock('$lib/MapHelpers/vehicleIcon', async (importOriginal) => {
	const actual = await importOriginal();
	return { ...actual, vehicleIconUrl: vi.fn(actual.vehicleIconUrl) };
});

// updateVehicleMarker animates the marker to its new position via animateMarkerTo
// (a requestAnimationFrame loop). Stub it out so these unit tests exercise only the
// accessibility bookkeeping, not the real animation.
vi.mock('$lib/MapHelpers/animateMarker', () => ({
	animateMarkerTo: vi.fn(),
	cancelMarkerAnimation: vi.fn()
}));

test('recolors a Leaflet route and its arrows while preserving the pane', () => {
	const provider = new OpenStreetMapProvider(vi.fn());
	provider.L = { Symbol: { arrowHead: vi.fn((options) => options) } };
	const polyline = {
		setStyle: vi.fn(),
		options: { pane: 'promoted-route' },
		arrowDecorator: { setPatterns: vi.fn() }
	};
	for (const color of ['#8099b3', '#003366']) {
		provider.setPolylineColor(polyline, color);
		expect(polyline.setStyle).toHaveBeenLastCalledWith({ color });
		expect(polyline.arrowDecorator.setPatterns).toHaveBeenLastCalledWith([
			expect.objectContaining({
				symbol: expect.objectContaining({
					pathOptions: expect.objectContaining({
						color: polylineArrowColor(color),
						fillColor: polylineArrowColor(color),
						pane: 'promoted-route'
					})
				})
			})
		]);
	}
});

vi.mock('@maplibre/maplibre-gl-leaflet', () => ({}));
vi.mock('$lib/MapHelpers/syncedBasemap', () => ({
	createBasemapLayer: (L, options) => L.maplibreGL(options)
}));
vi.mock('leaflet', () => ({ default: { map: vi.fn() } }));
vi.mock('leaflet-polylinedecorator', () => ({}));
vi.mock('polyline-encoded', () => ({
	default: {
		decode: vi.fn(() => [
			[47.6, -122.3],
			[47.61, -122.31]
		])
	}
}));

// addMarker() bails early unless browser is true, and mounts the StopMarker
// component. Force browser on and stub mount/unmount (the $state rune compiles
// to svelte/internal/client, so it is unaffected by mocking the top-level module).
vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('svelte', async (importOriginal) => {
	const actual = await importOriginal();
	return { ...actual, mount: vi.fn(), unmount: vi.fn() };
});

// Local mock so getVehicleLabel resolves real strings with {headsign} interpolation.
vi.mock('svelte-i18n', () => {
	const translations = {
		'vehicle.bus': 'Bus',
		'vehicle.bus_number': 'Bus {number}',
		'vehicle.toward': '{vehicle} toward {headsign}'
	};
	const translate = (key, options) => {
		let str = translations[key] ?? key;
		for (const [k, v] of Object.entries(options?.values ?? {})) {
			str = str.replace(`{${k}}`, v);
		}
		return str;
	};
	return {
		t: {
			subscribe: (fn) => {
				fn(translate);
				return () => {};
			}
		}
	};
});

function makeFakeMarker() {
	const el = document.createElement('div');
	return {
		_el: el,
		vehicleData: {},
		options: {},
		getElement: vi.fn(() => el),
		getLatLng: vi.fn(() => ({ lat: 47.6, lng: -122.3 })),
		addTo: vi.fn().mockReturnThis(),
		on: vi.fn(),
		bindPopup: vi.fn().mockReturnThis(),
		openPopup: vi.fn(),
		closePopup: vi.fn(),
		unbindPopup: vi.fn(),
		bindTooltip: vi.fn(),
		closeTooltip: vi.fn(),
		setTooltipContent: vi.fn(),
		setLatLng: vi.fn(),
		setIcon: vi.fn(),
		setZIndexOffset: vi.fn()
	};
}

function makeFakeL(fakeMarker) {
	return {
		divIcon: vi.fn(() => ({})),
		marker: vi.fn(() => fakeMarker),
		Polyline: vi.fn(function FakePolyline(latlngs, options) {
			this.options = options;
			this.addTo = vi.fn().mockReturnThis();
			this.remove = vi.fn();
			this.getLatLngs = vi.fn(() => latlngs);
			this.getBounds = vi.fn(() => ({}));
		}),
		Polygon: vi.fn(function FakePolygon(latlngs, options) {
			this.latlngs = latlngs;
			this.options = options;
			this.addTo = vi.fn().mockReturnThis();
			this.on = vi.fn();
			this.setStyle = vi.fn();
			this.remove = vi.fn();
		}),
		DomEvent: { stopPropagation: vi.fn() },
		polylineDecorator: vi.fn(() => ({ addTo: vi.fn().mockReturnThis(), remove: vi.fn() })),
		Symbol: { arrowHead: vi.fn(() => ({})) }
	};
}

const STOP = { id: 'stop_1', name: 'Market & Main', lat: 47.6, lon: -122.3 };
const VEHICLE = {
	position: { lat: 47.6, lon: -122.3 },
	vehicleId: 'v1',
	lastUpdateTime: Date.now(),
	nextStop: 'stop_1',
	predicted: true,
	orientation: 90
};

describe('addStopRouteMarker — keyboard activation', () => {
	let provider;
	let fakeMarker;

	beforeEach(() => {
		fakeMarker = makeFakeMarker();
		provider = new OpenStreetMapProvider(vi.fn());
		provider.L = makeFakeL(fakeMarker);
		provider.map = {};
		vi.spyOn(provider, 'openStopMarker').mockImplementation(() => {});
	});

	test('Enter key calls openStopMarker', () => {
		provider.addStopRouteMarker(STOP);

		const el = fakeMarker._el;
		const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
		vi.spyOn(event, 'preventDefault');
		el.dispatchEvent(event);

		expect(provider.openStopMarker).toHaveBeenCalledOnce();
		expect(provider.openStopMarker).toHaveBeenCalledWith(STOP, null);
		expect(event.preventDefault).toHaveBeenCalled();
	});

	test('Space key calls openStopMarker and prevents page scroll', () => {
		provider.addStopRouteMarker(STOP);

		const el = fakeMarker._el;
		const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
		vi.spyOn(event, 'preventDefault');
		el.dispatchEvent(event);

		expect(provider.openStopMarker).toHaveBeenCalledOnce();
		expect(provider.openStopMarker).toHaveBeenCalledWith(STOP, null);
		expect(event.preventDefault).toHaveBeenCalled();
	});

	test('other keys do not activate the marker', () => {
		provider.addStopRouteMarker(STOP);

		const el = fakeMarker._el;
		el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
		el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

		expect(provider.openStopMarker).not.toHaveBeenCalled();
	});

	test('marker element gets aria-label set to stop name', () => {
		provider.addStopRouteMarker(STOP);

		expect(fakeMarker._el.getAttribute('aria-label')).toBe(STOP.name);
	});

	test('does not set aria-label when stop name is missing', () => {
		provider.addStopRouteMarker({ ...STOP, name: undefined });

		expect(fakeMarker._el.hasAttribute('aria-label')).toBe(false);
	});

	test('warns when marker element is unavailable during accessibility setup', () => {
		fakeMarker.getElement.mockReturnValue(null);
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

		provider.addStopRouteMarker(STOP);

		expect(warnSpy).toHaveBeenCalledWith(
			'OpenStreetMapProvider: marker DOM element unavailable during stop route marker accessibility setup'
		);
		warnSpy.mockRestore();
	});
});

describe('addMarker — primary stop markers', () => {
	let provider;
	let fakeMarker;

	beforeEach(() => {
		fakeMarker = makeFakeMarker();
		provider = new OpenStreetMapProvider(vi.fn());
		provider.L = makeFakeL(fakeMarker);
		provider.map = { getZoom: () => 16 };
	});

	// Regression guard: dropping keyboard:false makes Leaflet stamp tabindex="0" + role="button" onto the wrapper div that holds StopMarker's own real <button>, producing nested interactive controls plus a dead, unlabeled second tab stop on every stop marker.
	test('passes interactive:false and keyboard:false to the Leaflet marker', () => {
		provider.addMarker({
			stop: { id: 's1', name: 'Main St', routes: [] },
			position: { lat: 47.6, lng: -122.3 }
		});

		expect(provider.L.marker).toHaveBeenCalledOnce();
		const options = provider.L.marker.mock.calls[0][1];
		expect(options.interactive).toBe(false);
		expect(options.keyboard).toBe(false);
	});
});

describe('addVehicleMarker — accessible label', () => {
	let provider;
	let fakeMarker;

	beforeEach(() => {
		fakeMarker = makeFakeMarker();
		provider = new OpenStreetMapProvider(vi.fn());
		provider.L = makeFakeL(fakeMarker);
		provider.map = {};
	});

	test('names the vehicle and where it is going', () => {
		const activeTrip = { tripHeadsign: 'Northgate' };
		provider.addVehicleMarker(VEHICLE, activeTrip, 3);

		expect(fakeMarker._el.getAttribute('aria-label')).toBe('Bus v1 toward Northgate');
	});

	test('leaves out a missing headsign', () => {
		const activeTrip = { tripHeadsign: null };
		provider.addVehicleMarker(VEHICLE, activeTrip, 3);

		expect(fakeMarker._el.getAttribute('aria-label')).toBe('Bus v1');
	});

	test('renames the marker when the headsign changes', () => {
		provider.addVehicleMarker(VEHICLE, { tripHeadsign: 'Northgate' }, 3);
		expect(fakeMarker._el.getAttribute('aria-label')).toBe('Bus v1 toward Northgate');

		provider.updateVehicleMarker(fakeMarker, VEHICLE, { tripHeadsign: 'Downtown' }, 3);

		expect(fakeMarker._el.getAttribute('aria-label')).toBe('Bus v1 toward Downtown');
	});

	test('shows a name from the feed as text, never as HTML', () => {
		const vehicle = { ...VEHICLE, vehicleId: '1_<i>' };
		provider.addVehicleMarker(vehicle, {}, 3);
		provider.updateVehicleMarker(fakeMarker, vehicle, {}, 3);

		for (const { mock } of [fakeMarker.bindTooltip, fakeMarker.setTooltipContent]) {
			const [content] = mock.calls[0];
			expect(content.nodeType).toBe(Node.TEXT_NODE);
			expect(content.textContent).toContain('<i>');
		}
	});

	test('leaves an icon that looks the same alone, so its pulse does not start over', () => {
		provider.addVehicleMarker(VEHICLE, {}, 3, 'selected');
		provider.updateVehicleMarker(fakeMarker, VEHICLE, {}, 3, 'selected');
		expect(fakeMarker.setIcon).not.toHaveBeenCalled();

		provider.updateVehicleMarker(fakeMarker, VEHICLE, {}, 3, 'faded');
		expect(fakeMarker.setIcon).toHaveBeenCalledOnce();
	});

	// divIcon ignores zIndexOffset, so the stacking order must be updated on the
	// marker itself to reflect the current highlight state on refresh.
	test('raises the z-index offset when highlighted on update', () => {
		provider.addVehicleMarker(VEHICLE, { tripHeadsign: 'Northgate' }, 3);

		provider.updateVehicleMarker(fakeMarker, VEHICLE, { tripHeadsign: 'Downtown' }, 3, 'selected');
		expect(fakeMarker.setZIndexOffset).toHaveBeenLastCalledWith(MARKER_Z_INDEX.HIGHLIGHTED_VEHICLE);

		provider.updateVehicleMarker(fakeMarker, VEHICLE, { tripHeadsign: 'Downtown' }, 3, 'normal');
		expect(fakeMarker.setZIndexOffset).toHaveBeenLastCalledWith(MARKER_Z_INDEX.VEHICLE);
	});
});

describe('vehicle card', () => {
	let provider;
	let marker;
	const component = { card: true };
	const listener = (event) => marker.on.mock.calls.find(([name]) => name === event)?.[1];

	beforeEach(() => {
		mount.mockReset().mockReturnValue(component);
		unmount.mockReset();
		marker = makeFakeMarker();
		provider = new OpenStreetMapProvider(vi.fn());
		provider.L = makeFakeL(marker);
		provider.map = {};
	});

	test('opens on a click, once, and is torn down when it closes', () => {
		provider.addVehicleMarker(VEHICLE, {}, 3);
		listener('click')();
		listener('click')();
		expect(mount).toHaveBeenCalledOnce();

		mount.mock.calls[0][1].props.onClose();
		expect(marker.closePopup).toHaveBeenCalled();
		listener('popupclose')();
		expect(unmount).toHaveBeenCalledWith(component);
	});

	test('leaves a click to the caller when it wants it', () => {
		const onSelect = vi.fn();
		provider.addVehicleMarker(VEHICLE, {}, 3, 'normal', undefined, { onSelect });
		listener('click')();
		expect(onSelect).toHaveBeenCalledOnce();
		expect(mount).not.toHaveBeenCalled();
	});

	test('reports the pointer coming and going', () => {
		const onPoint = vi.fn();
		provider.addVehicleMarker(VEHICLE, {}, 3, 'normal', undefined, { onPoint });
		listener('mouseover')();
		listener('mouseout')();
		expect(onPoint.mock.calls).toEqual([[true], [false]]);
	});

	test('says when it closes, and keeps clear of the panel', () => {
		const onClose = vi.fn();
		provider.addVehicleMarker(VEHICLE, {}, 3);
		provider.openVehiclePopup(marker, {
			onClose,
			padding: { top: 48, right: 48, bottom: 48, left: 448 }
		});
		expect(marker.bindPopup.mock.calls[0][1]).toMatchObject({
			autoPanPaddingTopLeft: [448, 48],
			autoPanPaddingBottomRight: [48, 48]
		});
		listener('popupclose')();
		expect(onClose).toHaveBeenCalledOnce();
	});
});

describe('addVehicleMarker — keyboard activation', () => {
	let provider;
	let fakeMarker;

	beforeEach(() => {
		fakeMarker = makeFakeMarker();
		provider = new OpenStreetMapProvider(vi.fn());
		provider.L = makeFakeL(fakeMarker);
		provider.map = {};
	});

	test('Enter opens the vehicle popup', () => {
		provider.addVehicleMarker(VEHICLE, { tripHeadsign: 'Northgate' }, 3);

		const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
		vi.spyOn(event, 'preventDefault');
		fakeMarker._el.dispatchEvent(event);

		expect(fakeMarker.openPopup).toHaveBeenCalledOnce();
		expect(event.preventDefault).toHaveBeenCalled();
	});

	test('Space opens the vehicle popup and prevents page scroll', () => {
		provider.addVehicleMarker(VEHICLE, { tripHeadsign: 'Northgate' }, 3);

		const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
		vi.spyOn(event, 'preventDefault');
		fakeMarker._el.dispatchEvent(event);

		expect(fakeMarker.openPopup).toHaveBeenCalledOnce();
		expect(event.preventDefault).toHaveBeenCalled();
	});

	test('other keys do not open the popup', () => {
		provider.addVehicleMarker(VEHICLE, { tripHeadsign: 'Northgate' }, 3);

		fakeMarker._el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));

		expect(fakeMarker.openPopup).not.toHaveBeenCalled();
	});

	test('warns when vehicle marker element is unavailable during accessibility setup', () => {
		fakeMarker.getElement.mockReturnValue(null);
		const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

		provider.addVehicleMarker(VEHICLE, { tripHeadsign: 'Northgate' }, 3);

		expect(warnSpy).toHaveBeenCalledWith(
			'OpenStreetMapProvider: marker DOM element unavailable during vehicle marker accessibility setup'
		);
		warnSpy.mockRestore();
	});
});

describe('removeVehicleMarker — marker tracking', () => {
	let provider;
	let fakeMarker;

	beforeEach(() => {
		fakeMarker = makeFakeMarker();
		fakeMarker.remove = vi.fn();
		provider = new OpenStreetMapProvider(vi.fn());
		provider.L = makeFakeL(fakeMarker);
		provider.map = {};
	});

	test('removes the marker from vehicleMarkers after removal', () => {
		provider.addVehicleMarker(VEHICLE, { tripHeadsign: 'Northgate' }, 3);
		expect(provider.vehicleMarkers).toHaveLength(1);

		provider.removeVehicleMarker(provider.vehicleMarkers[0]);

		expect(fakeMarker.remove).toHaveBeenCalledOnce();
		expect(provider.vehicleMarkers).toHaveLength(0);
	});
});

describe('addVehicleMarker — route color', () => {
	let provider;

	beforeEach(() => {
		provider = new OpenStreetMapProvider(vi.fn());
		provider.L = makeFakeL(makeFakeMarker());
		provider.map = {};
		vehicleIconUrl.mockClear();
	});

	test('passes the route color to the icon for a predicted vehicle', () => {
		provider.addVehicleMarker(VEHICLE, { tripHeadsign: 'Northgate' }, 3, 'normal', '#0a4ea2');
		expect(vehicleIconUrl).toHaveBeenCalledWith(
			{ orientation: 90, color: '#0a4ea2', routeType: 3, emphasis: 'normal', isStale: false },
			false
		);
	});

	test('gray override still wins for a non-predicted vehicle', () => {
		provider.addVehicleMarker(
			{ ...VEHICLE, predicted: false },
			{ tripHeadsign: 'Northgate' },
			3,
			'normal',
			'#0a4ea2'
		);
		expect(vehicleIconUrl).toHaveBeenCalledWith(
			{ orientation: 90, color: '#808080', routeType: 3, emphasis: 'normal', isStale: false },
			false
		);
	});

	test('null route color falls back to the icon default', () => {
		provider.addVehicleMarker(VEHICLE, { tripHeadsign: 'Northgate' }, 3, 'normal', null);
		expect(vehicleIconUrl).toHaveBeenCalledWith(
			{ orientation: 90, color: undefined, routeType: 3, emphasis: 'normal', isStale: false },
			false
		);
	});

	test('passes the current dark-map state to the icon', () => {
		provider._darkTheme = true;
		provider.addVehicleMarker(VEHICLE, { tripHeadsign: 'Northgate' }, 3);
		expect(vehicleIconUrl).toHaveBeenCalledWith(
			{ orientation: 90, color: undefined, routeType: 3, emphasis: 'normal', isStale: false },
			true
		);
	});
});

describe('setTheme — avoids redundant layer rebuilds', () => {
	let provider;
	let removeLayer;
	let setStyle;

	beforeEach(() => {
		provider = new OpenStreetMapProvider(vi.fn());
		removeLayer = vi.fn();
		setStyle = vi.fn();
		provider.map = { removeLayer };
		provider.L = {
			maplibreGL: vi.fn(() => ({
				addTo: vi.fn().mockReturnThis(),
				getMaplibreMap: () => ({ setStyle, on: vi.fn(), off: vi.fn() })
			}))
		};
		// Simulate post-initMap state: the light style is applied.
		provider.currentBasemap = 'light';
		provider.maplibreLayer = { existing: true };
	});

	// Regression guard: onMount dispatches a themeChange right after initMap, so
	// setTheme is called with the theme that already matches the boot style. If it
	// rebuilds the layer, MapLibre re-fetches the style/sprites/fonts/tiles and the
	// whole map loads over the network twice.
	test('does not rebuild the layer when the style is unchanged', () => {
		provider.setTheme('light');

		expect(removeLayer).not.toHaveBeenCalled();
		expect(provider.L.maplibreGL).not.toHaveBeenCalled();
	});

	test('rebuilds with the new style when the theme actually changes', () => {
		provider.setTheme('dark');

		expect(removeLayer).toHaveBeenCalledWith({ existing: true });
		expect(provider.L.maplibreGL).toHaveBeenCalledWith(
			expect.objectContaining({
				attribution: expect.stringContaining('OpenStreetMap'),
				// Or MapLibre would zoom the streets by itself, away from the stops.
				interactive: false
			})
		);
		const [url, { transformStyle }] = setStyle.mock.lastCall;
		expect(url).toBe('https://tiles.openfreemap.org/styles/positron');
		const light = { layers: [{ id: 'background', type: 'background', paint: {} }] };
		expect(transformStyle(undefined, light).layers[0].paint).not.toEqual({});
	});

	test('a repeated switch to the same theme is a no-op after the first change', () => {
		provider.setTheme('dark');
		provider.L.maplibreGL.mockClear();
		removeLayer.mockClear();

		provider.setTheme('dark');

		expect(removeLayer).not.toHaveBeenCalled();
		expect(provider.L.maplibreGL).not.toHaveBeenCalled();
	});

	test('refreshes the rendered vehicle SVG in both theme directions', async () => {
		const marker = {
			vehicleIconOptions: {
				orientation: 90,
				color: '#dddddd',
				routeType: 3,
				emphasis: 'selected'
			},
			setIcon: vi.fn()
		};
		provider.L.divIcon = vi.fn(() => ({}));
		provider.vehicleMarkers = [marker];

		for (const theme of ['dark', 'light']) {
			provider.setTheme(theme);
			const html = provider.L.divIcon.mock.calls.at(-1)[0].html;
			const url = new DOMParser()
				.parseFromString(html, 'text/html')
				.querySelector('img')
				.getAttribute('src');
			const svg = new DOMParser().parseFromString(
				decodeURIComponent(url.split(',')[1]),
				'image/svg+xml'
			);
			expect(svg.querySelector('#ground stop').getAttribute('stop-color')).toBe(
				theme === 'dark' ? '#1d2125' : '#f2f3f0'
			);
		}
	});

	test('waits for the new layer when the theme changes before the old one is drawn', async () => {
		function layer() {
			const listeners = {};
			const map = {
				setStyle,
				on: (type, listener) => (listeners[type] = listener),
				off: vi.fn()
			};
			return {
				addTo: vi.fn().mockReturnThis(),
				getMaplibreMap: () => map,
				fire: (type) => listeners[type]({})
			};
		}
		const [light, dark] = [layer(), layer()];
		provider.maplibreLayer = light;
		provider.L.maplibreGL.mockReturnValue(dark);
		const onDrawn = vi.fn();
		const drawn = provider.whenDrawn().then(onDrawn);

		provider.setTheme('dark');
		light.fire('remove');
		await new Promise((resolve) => setTimeout(resolve));
		expect(onDrawn).not.toHaveBeenCalled();

		dark.fire('load');
		await drawn;
		expect(onDrawn).toHaveBeenCalledOnce();
	});

	test('asks for the same streets again when they are missing', () => {
		provider.setTheme('dark');
		const missing = provider.maplibreLayer;
		provider.L.maplibreGL.mockClear();
		setStyle.mockClear();

		provider.reloadBasemap();

		expect(provider.map.removeLayer).toHaveBeenCalledWith(missing);
		expect(provider.L.maplibreGL).toHaveBeenCalledOnce();
		expect(setStyle).toHaveBeenCalledOnce();
		expect(provider.currentBasemap).toBe('dark');
	});

	test('bails out before the map is initialized', () => {
		provider.map = null;
		provider.setTheme('dark');

		expect(provider.L.maplibreGL).not.toHaveBeenCalled();
	});
});

describe('flyTo — vertical offset for the bottom sheet', () => {
	let provider;

	beforeEach(() => {
		provider = new OpenStreetMapProvider(vi.fn());
	});

	test('centers on the raw coordinates when no offset is given', () => {
		const flyTo = vi.fn();
		provider.map = { flyTo, getSize: vi.fn(), project: vi.fn(), unproject: vi.fn() };

		provider.flyTo(47.6, -122.3, 16);

		expect(flyTo).toHaveBeenCalledWith([47.6, -122.3], 16, { animate: true });
		expect(provider.map.project).not.toHaveBeenCalled();
	});

	test('offsetY shifts the target up by a fraction of the viewport height', () => {
		// Marker projects to pixel (100, 300) at zoom 16; the 800px-tall viewport
		// and offsetY 0.25 should push the map center 200px south so the marker
		// lands ~25% down from the top instead of dead center.
		const point = { x: 100, y: 300 };
		const shiftedCenter = { lat: 47.5, lng: -122.3 };
		const project = vi.fn(() => point);
		const unproject = vi.fn(() => shiftedCenter);
		const flyTo = vi.fn();
		provider.map = { flyTo, getSize: vi.fn(() => ({ x: 1000, y: 800 })), project, unproject };

		provider.flyTo(47.6, -122.3, 16, { offsetY: 0.25 });

		expect(project).toHaveBeenCalledWith([47.6, -122.3], 16);
		expect(point.y).toBe(500);
		expect(unproject).toHaveBeenCalledWith(point, 16);
		expect(flyTo).toHaveBeenCalledWith(shiftedCenter, 16, { animate: true });
	});

	test('offsetX shifts the target right by a fraction of the map width', () => {
		const point = { x: 100, y: 300 };
		const unproject = vi.fn();
		provider.map = {
			flyTo: vi.fn(),
			getSize: vi.fn(() => ({ x: 1000, y: 800 })),
			project: vi.fn(() => point),
			unproject
		};

		provider.flyTo(47.6, -122.3, 16, { offsetX: 0.2 });

		expect(unproject).toHaveBeenCalledWith({ x: -100, y: 300 }, 16);
	});
});

describe('addUserLocationMarker — one marker, repositioned', () => {
	let provider;
	let circleMarker;
	let removeLayer;

	beforeEach(() => {
		circleMarker = vi.fn(() => ({
			addTo: vi.fn().mockReturnThis(),
			setLatLng: vi.fn()
		}));
		removeLayer = vi.fn();
		provider = new OpenStreetMapProvider(vi.fn());
		provider.L = { circleMarker };
		provider.map = { removeLayer };
	});

	test('creates the marker on the first call', () => {
		const marker = provider.addUserLocationMarker({ lat: 47.6, lng: -122.3 });

		expect(circleMarker).toHaveBeenCalledOnce();
		expect(circleMarker.mock.calls[0][0]).toEqual([47.6, -122.3]);
		expect(marker.addTo).toHaveBeenCalledWith(provider.map);
		expect(provider.userLocationMarker).toBe(marker);
	});

	test('is drawn above every route line and below the markers', () => {
		provider.addUserLocationMarker({ lat: 47.6, lng: -122.3 });

		expect(circleMarker.mock.calls[0][1]).toMatchObject({
			pane: USER_LOCATION_PANE,
			interactive: false
		});
		expect(USER_LOCATION_PANE_Z_INDEX).toBeGreaterThan(
			Math.max(...Object.values(ROUTE_PANE_Z_INDEX))
		);
		// Leaflet's own pane for markers.
		expect(USER_LOCATION_PANE_Z_INDEX).toBeLessThan(600);
	});

	test('moves the existing marker instead of stacking a second one', () => {
		const first = provider.addUserLocationMarker({ lat: 47.6, lng: -122.3 });
		const second = provider.addUserLocationMarker({ lat: 47.5, lng: -122.4 });

		expect(circleMarker).toHaveBeenCalledOnce();
		expect(second).toBe(first);
		expect(first.setLatLng).toHaveBeenCalledWith([47.5, -122.4]);
	});

	test('removeUserLocationMarker drops the layer and clears the reference', () => {
		const marker = provider.addUserLocationMarker({ lat: 47.6, lng: -122.3 });

		provider.removeUserLocationMarker();

		expect(removeLayer).toHaveBeenCalledWith(marker);
		expect(provider.userLocationMarker).toBeNull();
	});

	test('removeUserLocationMarker is a no-op when no marker exists', () => {
		provider.removeUserLocationMarker();

		expect(removeLayer).not.toHaveBeenCalled();
	});
});

describe('revealPolylines', () => {
	function fakePolyline() {
		const path = {
			style: {},
			getTotalLength: () => 100,
			getBoundingClientRect: () => ({})
		};
		return { _path: path, addTo: vi.fn(), remove: vi.fn() };
	}

	test('animates only the polylines passed in `only`', () => {
		const provider = new OpenStreetMapProvider(vi.fn());
		const a = fakePolyline();
		const b = fakePolyline();
		provider.map = { hasLayer: () => true, removeLayer: vi.fn() };
		provider.polylines = [a, b];

		provider.revealPolylines({ only: [a] });

		expect(a._path.style.strokeDashoffset).toBe('0');
		expect(b._path.style.strokeDashoffset).toBeUndefined();
	});

	test('animates a polyline casing alongside its polyline', () => {
		const provider = new OpenStreetMapProvider(vi.fn());
		const line = fakePolyline();
		line._casing = fakePolyline();
		provider.map = { hasLayer: () => true, removeLayer: vi.fn() };
		provider.polylines = [line];

		provider.revealPolylines({ only: [line] });

		expect(line._casing._path.style.strokeDashoffset).toBe('0');
	});

	test('does not move the camera, but still runs the reveal', () => {
		const provider = new OpenStreetMapProvider(vi.fn());
		const line = fakePolyline();
		const flyToBounds = vi.fn();
		provider.map = { hasLayer: () => true, removeLayer: vi.fn(), flyToBounds };
		provider.polylines = [line];

		provider.revealPolylines({ only: [line] });

		expect(flyToBounds).not.toHaveBeenCalled();
		expect(line._path.style.strokeDashoffset).toBe('0');
	});

	test('an empty `only` array animates nothing', () => {
		const provider = new OpenStreetMapProvider(vi.fn());
		const a = fakePolyline();
		const b = fakePolyline();
		provider.map = { hasLayer: () => true, removeLayer: vi.fn() };
		provider.polylines = [a, b];

		provider.revealPolylines({ only: [] });

		expect(a._path.style.strokeDashoffset).toBeUndefined();
		expect(b._path.style.strokeDashoffset).toBeUndefined();
	});

	test('omitting `only` animates every tracked polyline', () => {
		const provider = new OpenStreetMapProvider(vi.fn());
		const a = fakePolyline();
		const b = fakePolyline();
		provider.map = { hasLayer: () => true, removeLayer: vi.fn() };
		provider.polylines = [a, b];

		provider.revealPolylines();

		expect(a._path.style.strokeDashoffset).toBe('0');
		expect(b._path.style.strokeDashoffset).toBe('0');
	});

	test('a second reveal call clears the prior pending draw timeout for the same polyline', () => {
		vi.useFakeTimers();
		const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
		try {
			const provider = new OpenStreetMapProvider(vi.fn());
			const line = fakePolyline();
			provider.map = { hasLayer: () => true, removeLayer: vi.fn() };
			provider.polylines = [line];

			provider.revealPolylines({ only: [line] });
			const firstTimeoutId = line._drawTimeoutId;
			expect(firstTimeoutId).toBeDefined();

			provider.revealPolylines({ only: [line] });
			const secondTimeoutId = line._drawTimeoutId;

			expect(clearTimeoutSpy).toHaveBeenCalledWith(firstTimeoutId);
			expect(secondTimeoutId).not.toBe(firstTimeoutId);

			// Only one timer should still be outstanding: advancing time should
			// only ever fire once more (the second, still-pending timer), not
			// throw or double-fire against a torn-down node.
			expect(vi.getTimerCount()).toBe(1);
		} finally {
			clearTimeoutSpy.mockRestore();
			vi.useRealTimers();
		}
	});
});

describe('stop emphasis', () => {
	function providerWithMarkers(entries) {
		const provider = new OpenStreetMapProvider(vi.fn());
		provider.markersMap = new Map(entries);
		return provider;
	}

	test('applies per-stop emphasis and the default to everything else', () => {
		const a = { props: { emphasis: 'full', dotColor: null } };
		const b = { props: { emphasis: 'full', dotColor: null } };
		const provider = providerWithMarkers([
			['stop_a', a],
			['stop_b', b]
		]);

		provider.setStopEmphasis(
			new Map([['stop_a', { emphasis: 'routeDot', dotColor: '#b02a37' }]]),
			'hidden',
			null
		);

		expect(a.props.emphasis).toBe('routeDot');
		expect(a.props.dotColor).toBe('#b02a37');
		expect(b.props.emphasis).toBe('hidden');
		expect(b.props.dotColor).toBeNull();
	});

	// The selected stop is served by the drawn trips, so it is always in the
	// ring-dot map. Forcing 'full' here keeps the invariant in one place rather
	// than at every call site.
	test('forces the selected stop to full even when it is in the ring-dot map', () => {
		const selected = { props: { emphasis: 'full', dotColor: null } };
		const provider = providerWithMarkers([['stop_sel', selected]]);

		provider.setStopEmphasis(
			new Map([['stop_sel', { emphasis: 'routeDot', dotColor: '#b02a37' }]]),
			'hidden',
			'stop_sel'
		);

		expect(selected.props.emphasis).toBe('full');
	});

	// GoogleMapProvider.addStopRouteMarker writes bare google.maps.Marker objects
	// into markersMap; those have no reactive props to mutate.
	test('skips markers with no props', () => {
		const provider = providerWithMarkers([['stop_a', { noProps: true }]]);
		expect(() => provider.setStopEmphasis(new Map(), 'hidden', null)).not.toThrow();
	});

	test('resetStopEmphasis returns every marker to full', () => {
		const a = { props: { emphasis: 'hidden', dotColor: '#b02a37' } };
		const provider = providerWithMarkers([['stop_a', a]]);
		provider.resetStopEmphasis();
		expect(a.props.emphasis).toBe('full');
		expect(a.props.dotColor).toBeNull();
	});
});

describe('createPolyline casing', () => {
	function makeProvider() {
		const provider = new OpenStreetMapProvider(vi.fn());
		provider.L = makeFakeL(makeFakeMarker());
		provider.map = {
			hasLayer: () => true,
			removeLayer: vi.fn(),
			project: ([lat, lng]) => ({ x: lng * 100_000, y: lat * -100_000 })
		};
		return provider;
	}

	test('draws a wider, darker casing in the pane under the colored stroke', () => {
		const provider = makeProvider();
		const line = provider.createPolyline('encoded', {
			color: '#b02a37',
			lane: true,
			weight: 6,
			pane: 'obaRoute'
		});

		expect(line._casing.options.color).not.toBe(line.options.color);
		expect(line._casing.options.weight).toBeGreaterThan(line.options.weight);
		expect(line.options.pane).toBe('obaRoute');
		expect(line._casing.options.pane).toBe('obaRouteCasing');
	});

	test('reports the pointer coming onto a line and leaving it', () => {
		const provider = makeProvider();
		const listeners = {};
		provider.L.Polyline.prototype.on = (event, listener) => (listeners[event] = listener);
		const onPoint = vi.fn();
		provider.createPolyline('encoded', { color: '#b02a37', lane: true, onPoint });
		listeners.mouseover();
		listeners.mouseout();
		expect(onPoint.mock.calls).toEqual([[true], [false]]);
	});

	test('notices the pointer leaving a line that never reports a mouseout', () => {
		const provider = makeProvider();
		const listeners = {};
		provider.L.Polyline.prototype.on = (event, listener) => (listeners[event] = listener);
		const onPoint = vi.fn();
		const line = provider.createPolyline('encoded', { color: '#b02a37', lane: true, onPoint });
		line._path = document.body.appendChild(document.createElement('i'));
		const enter = (element) =>
			element.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

		listeners.mouseover();
		// Moved in the page, it's come onto again.
		enter(line._path);
		listeners.mouseover();
		expect(onPoint.mock.calls).toEqual([[true]]);
		enter(document.body);
		enter(document.body);
		expect(onPoint.mock.calls).toEqual([[true], [false]]);
		line._path.remove();
	});

	// In the line's own pane, bringToFront() lifts the line over its arrows and
	// only their tips show.
	test('draws the arrows in the pane above their polyline', () => {
		const provider = makeProvider();
		provider.createPolyline('encoded', { color: '#b02a37', pane: 'obaRoute' });

		const decoratorOptions = provider.L.polylineDecorator.mock.calls[0][1];
		expect(decoratorOptions.patterns[0].symbol).toBeDefined();
		expect(provider.L.Symbol.arrowHead.mock.calls[0][0].pathOptions.pane).toBe('obaRouteArrows');
	});

	describe('in a lane', () => {
		const path = [
			{ lat: 47.6, lng: -122.3 },
			{ lat: 47.61, lng: -122.3 }
		];
		function makeLane() {
			const provider = makeProvider();
			const line = provider.createPolyline('_p~iF~ps|U_ulLnnqC', {
				color: '#b02a37',
				lane: true,
				weight: 8,
				pane: 'obaRoute'
			});
			for (const part of [line, line._casing]) {
				part.setLatLngs = vi.fn();
				part.setStyle = vi.fn((style) => Object.assign(part.options, style));
			}
			return { provider, line };
		}

		test('moves the line and its casing over, but vehicles keep to the true path', () => {
			const { provider, line } = makeLane();
			const [truePath] = provider._getRoutePaths();

			provider.setLane(line, { path: [...path].reverse(), weight: 9, opacity: 0.32 });

			expect(line.setLatLngs).toHaveBeenCalledWith([...path].reverse());
			expect(line._casing.setLatLngs).toHaveBeenCalledWith([...path].reverse());
			expect(line.options).toMatchObject({ weight: 9, opacity: 0.32 });
			expect(line._casing.options).toMatchObject({ weight: 11, opacity: 0.32 });
			expect(provider._getRoutePaths()).toEqual([truePath]);
		});

		test('drops the chevrons when the line is too thin for them, and brings them back', () => {
			const { provider, line } = makeLane();
			expect(line.arrowDecorator).toBeTruthy();
			const first = line.arrowDecorator;

			provider.setLane(line, { path, weight: 3, opacity: 1 });
			expect(first.remove).toHaveBeenCalled();
			expect(line.arrowDecorator).toBeNull();

			provider.setLane(line, { path, weight: 8, opacity: 1 });
			expect(line.arrowDecorator).toBeTruthy();
		});

		test('never puts a cleared line, or its arrows, back', () => {
			const { provider, line } = makeLane();
			provider.clearAllPolylines();
			line.addTo.mockClear();
			provider.L.polylineDecorator.mockClear();

			provider.setLane(line, { path, weight: 8, opacity: 1 });
			provider.setPolylineLayer(line, 'obaRoutePromoted');
			expect(line.addTo).not.toHaveBeenCalled();
			expect(provider.L.polylineDecorator).not.toHaveBeenCalled();
		});

		// The decorator draws the first one at its offset even past the end of the line.
		test('keeps the first chevron on a line shorter than the usual offset', () => {
			const { provider, line } = makeLane();
			const offset = () => provider.L.polylineDecorator.mock.lastCall[1].patterns[0].offset;
			expect(offset()).toBe(90);

			provider.map.project = ({ lat }) => ({ x: 0, y: lat * -2000 });
			line.getLatLngs.mockReturnValue(path);
			provider.setLane(line, { path, weight: 8, opacity: 1 });
			expect(offset()).toBeCloseTo(10);
		});

		test('draws an upright chevron, centered, for a line heading north', () => {
			const { provider } = makeLane();
			const { patterns } = provider.L.polylineDecorator.mock.lastCall[1];
			const map = {
				project: () => ({ x: 100, y: 100 }),
				unproject: ([x, y]) => ({ x, y })
			};
			patterns[0].symbol.buildSymbol({ latLng: path[0], heading: 0 }, path, map);

			const [points, style] = provider.L.Polyline.mock.lastCall;
			const [left, tip, right] = points;
			expect(tip.x).toBeCloseTo(100);
			expect(tip.y).toBeLessThan(100);
			expect(left.x + right.x).toBeCloseTo(200);
			expect(left.y).toBeGreaterThan(100);
			expect(style).toMatchObject({ color: '#ffffff', pane: 'obaRouteArrows' });
		});

		test('recolors the casing with the line', () => {
			const { provider, line } = makeLane();
			line.arrowDecorator.setPatterns = vi.fn();
			const before = line._casing.options.color;
			provider.setPolylineColor(line, '#1565c0');
			expect(line._casing.options.color).not.toBe(before);
			expect(line._casing.options.color).not.toBe('#ffffff');
		});

		test('stacks lines in the order given, without moving the top one', () => {
			const { provider } = makeLane();
			let stack = ['c', 'b', 'a'];
			const moved = [];
			const lines = ['a', 'b', 'c'].map((id) => ({
				bringToBack: () => {
					moved.push(id);
					stack = [id, ...stack.filter((other) => other !== id)];
				}
			}));
			provider.stackPolylines(lines);
			expect(stack).toEqual(['a', 'b', 'c']);
			// It may be under the pointer, and would then never report a mouseout.
			expect(moved).not.toContain('c');
		});
	});

	// The casing must stay out of this.polylines or fitToPolylines,
	// getPolylinesCount, and _getRoutePaths all double-count it.
	test('does not track the casing in this.polylines', () => {
		const provider = makeProvider();
		provider.createPolyline('encoded', { color: '#b02a37', lane: true });
		expect(provider.getPolylinesCount()).toBe(1);
	});

	test('removes the casing with its polyline', () => {
		const provider = makeProvider();
		const line = provider.createPolyline('encoded', { color: '#b02a37', lane: true });
		const casing = line._casing;
		provider.removePolyline(line);
		expect(casing.remove).toHaveBeenCalled();
	});

	test('clearAllPolylines removes casings too', () => {
		const provider = makeProvider();
		const line = provider.createPolyline('encoded', { color: '#b02a37', lane: true });
		const casing = line._casing;
		provider.clearAllPolylines();
		expect(casing.remove).toHaveBeenCalled();
	});
});

describe('setPolylineLayer', () => {
	function makeProvider() {
		const provider = new OpenStreetMapProvider(vi.fn());
		provider.L = makeFakeL(makeFakeMarker());
		provider.map = {
			hasLayer: () => true,
			removeLayer: vi.fn(),
			project: ([lat, lng]) => ({ x: lng * 100_000, y: lat * -100_000 })
		};
		return provider;
	}

	test('moves the polyline to the new pane', () => {
		const provider = makeProvider();
		const line = provider.createPolyline('encoded', { color: '#b02a37', pane: 'obaRoute' });

		provider.setPolylineLayer(line, 'obaRoutePromoted');

		expect(line.remove).toHaveBeenCalledOnce();
		expect(line.options.pane).toBe('obaRoutePromoted');
		// addTo is called once by createPolyline, then again by setPolylineLayer.
		expect(line.addTo).toHaveBeenCalledTimes(2);
		expect(line.addTo).toHaveBeenLastCalledWith(provider.map);
	});

	// Path.beforeAdd resolves the renderer from options.pane once, at add time.
	// SVG._initPath then creates a brand-new <path> on that add, discarding any
	// in-flight reveal transition — so a pending draw-reveal timer must not
	// later fire against the now-dead node.
	test('clears a pending draw-reveal timeout before re-adding', () => {
		const provider = makeProvider();
		const line = provider.createPolyline('encoded', { color: '#b02a37', pane: 'obaRoute' });
		line._drawTimeoutId = 1234;
		const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');

		provider.setPolylineLayer(line, 'obaRoutePromoted');

		expect(clearTimeoutSpy).toHaveBeenCalledWith(1234);
		expect(line._drawTimeoutId).toBeNull();
		clearTimeoutSpy.mockRestore();
	});

	// The arrow decorator bakes `pane` into its Symbol.arrowHead pathOptions at
	// construction time, so re-assigning options.pane on the existing decorator
	// wouldn't move its arrows — it has to be rebuilt from scratch.
	test('recreates the arrow decorator in the new pane rather than re-paning the old one', () => {
		const provider = makeProvider();
		const line = provider.createPolyline('encoded', { color: '#b02a37', pane: 'obaRoute' });
		const originalDecorator = line.arrowDecorator;
		expect(originalDecorator).toBeTruthy();

		provider.setPolylineLayer(line, 'obaRoutePromoted');

		expect(originalDecorator.remove).toHaveBeenCalledOnce();
		expect(line.arrowDecorator).not.toBe(originalDecorator);
		const lastPathOptions = provider.L.Symbol.arrowHead.mock.calls.at(-1)[0].pathOptions;
		expect(lastPathOptions.pane).toBe('obaRoutePromotedArrows');
	});

	// Must use layer.remove(), not provider.removePolyline() — that helper also
	// splices the layer out of this.polylines, and addTo() doesn't push it back
	// in, so a later clearAllPolylines() would leak the layer.
	test('does not remove the polyline from the tracked polylines list', () => {
		const provider = makeProvider();
		provider.createPolyline('encoded', { color: '#b02a37', pane: 'obaRoute' });
		const line = provider.polylines[0];

		provider.setPolylineLayer(line, 'obaRoutePromoted');

		expect(provider.getPolylinesCount()).toBe(1);
	});

	test('leaves the casing in its own pane', () => {
		const provider = makeProvider();
		const line = provider.createPolyline('encoded', {
			color: '#b02a37',
			lane: true,
			pane: 'obaRoute'
		});

		provider.setPolylineLayer(line, 'obaRoutePromoted');

		expect(line._casing.options.pane).toBe('obaRouteCasing');
	});

	test('is a no-op with no map', () => {
		const provider = makeProvider();
		const line = provider.createPolyline('encoded', { color: '#b02a37', pane: 'obaRoute' });
		line.remove.mockClear();
		line.addTo.mockClear();
		provider.map = null;

		expect(() => provider.setPolylineLayer(line, 'obaRoutePromoted')).not.toThrow();
		expect(line.remove).not.toHaveBeenCalled();
		expect(line.addTo).not.toHaveBeenCalled();
	});

	test('is a no-op with no polyline', () => {
		const provider = makeProvider();
		expect(() => provider.setPolylineLayer(null, 'obaRoutePromoted')).not.toThrow();
	});
});

describe('toLeafletPadding / fitToPolylines padding', () => {
	test('object padding becomes paddingTopLeft / paddingBottomRight', () => {
		expect(toLeafletPadding({ top: 10, right: 20, bottom: 30, left: 40 })).toEqual({
			paddingTopLeft: [40, 10],
			paddingBottomRight: [20, 30]
		});
	});

	test('array and number forms still pass through', () => {
		expect(toLeafletPadding([12, 24])).toEqual({ padding: [12, 24] });
		expect(toLeafletPadding(50)).toEqual({ padding: [50, 50] });
		expect(toLeafletPadding(null)).toEqual({ padding: [50, 50] });
	});

	test('fitToPolylines forwards object padding to flyToBounds', async () => {
		const provider = new OpenStreetMapProvider(vi.fn());
		const flyToBounds = vi.fn();
		const bounds = {
			isValid: () => true,
			extend: vi.fn()
		};
		provider.L = {
			latLngBounds: vi.fn(() => bounds)
		};
		provider.map = {
			flyToBounds,
			_stop: vi.fn(),
			once: vi.fn(),
			hasLayer: () => false,
			removeLayer: vi.fn()
		};
		provider.polylines = [{ getBounds: () => ({}) }];
		provider._setPolylinesVisible = vi.fn();
		provider.revealPolylines = vi.fn();

		const fitPromise = provider.fitToPolylines({
			padding: { top: 10, right: 20, bottom: 300, left: 40 },
			duration: 0
		});
		const moveend = provider.map.once.mock.calls.find((c) => c[0] === 'moveend');
		expect(moveend).toBeTruthy();
		moveend[1]();
		await fitPromise;

		expect(flyToBounds).toHaveBeenCalledWith(
			bounds,
			expect.objectContaining({
				paddingTopLeft: [40, 10],
				paddingBottomRight: [20, 300]
			})
		);
	});
});

describe('destroy', () => {
	test('unmounts and clears the active stop popup before removing the map', () => {
		const provider = new OpenStreetMapProvider(vi.fn());
		const popup = { close: vi.fn() };
		const popupComponent = {};
		provider.map = { remove: vi.fn() };
		provider.globalInfoWindow = popup;
		provider.popupContentComponent = popupComponent;

		provider.destroy();

		expect(popup.close).toHaveBeenCalledOnce();
		expect(unmount).toHaveBeenCalledWith(popupComponent);
		expect(provider.globalInfoWindow).toBeNull();
		expect(provider.popupContentComponent).toBeNull();
	});
});

describe('zoom control', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mount.mockImplementation(() => ({}));
	});

	test('mounts in the bottom right and unmounts once, before the map is removed', () => {
		const provider = new OpenStreetMapProvider(vi.fn());
		const map = { remove: vi.fn() };
		const container = document.createElement('div');
		const control = { addTo: (target) => control.onAdd(target) };
		provider.map = map;
		provider.L = {
			control: vi.fn(() => control),
			DomEvent: { disableClickPropagation: vi.fn() },
			DomUtil: { create: vi.fn(() => container) }
		};

		provider.addZoomControl();

		expect(provider.L.control).toHaveBeenCalledWith({ position: 'bottomright' });
		expect(provider.L.DomEvent.disableClickPropagation).toHaveBeenCalledWith(container);
		expect(mount).toHaveBeenCalledWith(ZoomControl, {
			target: container,
			props: { mapProvider: provider }
		});

		const component = mount.mock.results[0].value;
		provider.destroy();
		provider.destroy();

		expect(unmount).toHaveBeenCalledOnce();
		expect(unmount).toHaveBeenCalledWith(component);
		expect(unmount.mock.invocationCallOrder[0]).toBeLessThan(
			map.remove.mock.invocationCallOrder[0]
		);
	});
});

test('creates no map when destroyed while Leaflet is loading', async () => {
	vi.clearAllMocks();
	const provider = new OpenStreetMapProvider(vi.fn());

	const initialized = provider.initMap(document.createElement('div'), { lat: 47.6, lng: -122.3 });
	provider.destroy();
	await initialized;

	expect(L.map).not.toHaveBeenCalled();
	expect(mount).not.toHaveBeenCalled();
});

describe('mounted marker cleanup', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mount.mockImplementation(() => ({}));
	});

	test.each(['remove', 'clear', 'destroy'])(
		'unmounts stop markers exactly once through %s',
		(path) => {
			const provider = new OpenStreetMapProvider(vi.fn());
			provider.map = { getZoom: () => 14, removeLayer: vi.fn(), remove: vi.fn() };
			provider.L = makeFakeL(makeFakeMarker());
			const marker = provider.addMarker({
				stop: { id: 'stop-1' },
				position: { lat: 47, lng: -122 }
			});
			const component = mount.mock.results[0].value;
			if (path === 'remove') provider.removeMarker(marker);
			if (path === 'clear') provider.clearAllStopMarkers();
			provider.destroy();
			provider.destroy();
			expect(unmount).toHaveBeenCalledOnce();
			expect(unmount).toHaveBeenCalledWith(component);
			expect(provider.markersMap.size).toBe(0);
		}
	);

	test.each([true, false])('unmounts pins exactly once (explicit removal: %s)', (removeFirst) => {
		const provider = new OpenStreetMapProvider(vi.fn());
		provider.map = { remove: vi.fn() };
		const fakeMarker = { ...makeFakeMarker(), remove: vi.fn() };
		provider.L = makeFakeL(fakeMarker);
		const marker = provider.addPinMarker({ lat: 47, lng: -122 }, 'A');
		const component = mount.mock.results[0].value;
		expect(provider.pinMarkers.has(marker)).toBe(true);
		if (removeFirst) provider.removePinMarker(marker);
		provider.destroy();
		provider.destroy();
		expect(unmount).toHaveBeenCalledOnce();
		expect(unmount).toHaveBeenCalledWith(component);
		expect(provider.pinMarkers.size).toBe(0);
	});
});

describe('polygons', () => {
	function makeProvider() {
		const provider = new OpenStreetMapProvider(vi.fn());
		provider.L = makeFakeL(makeFakeMarker());
		provider.map = {
			hasLayer: () => true,
			removeLayer: vi.fn(),
			_stop: vi.fn(),
			once: vi.fn(),
			fitBounds: vi.fn()
		};
		return provider;
	}
	const outer = square(-77.1, 38.8, -77.0, 38.9);
	const hole = square(-77.06, 38.84, -77.04, 38.86).coordinates[0];
	const geometry = { ...outer, coordinates: [...outer.coordinates, hole] };

	test('draws lat/lng rings with holes on the zone pane', () => {
		const provider = makeProvider();
		const polygon = provider.createPolygon(geometry, {
			color: '#78aa36',
			fillOpacity: 0.2,
			weight: 2,
			opacity: 1
		});
		expect(polygon.latlngs[0][0][0]).toEqual([38.8, -77.1]);
		expect(polygon.latlngs[0]).toHaveLength(2);
		expect(polygon.options).toMatchObject({
			pane: 'obaZones',
			fillOpacity: 0.2,
			interactive: false
		});
	});

	test('draws a halo underneath and wires clicks only when interactive', () => {
		const provider = makeProvider();
		const onClick = vi.fn();
		const polygon = provider.createPolygon(geometry, {
			color: '#78aa36',
			fillOpacity: 0,
			weight: 4,
			opacity: 1,
			halo: { weight: 10, opacity: 0.25 },
			interactive: true,
			onClick
		});
		expect(polygon._halo.options).toMatchObject({
			fill: false,
			weight: 10,
			opacity: 0.25,
			interactive: false
		});
		const clickHandler = polygon.on.mock.calls.find(([event]) => event === 'click')[1];
		const clickEvent = { originalEvent: {} };
		clickHandler(clickEvent);
		expect(provider.L.DomEvent.stopPropagation).toHaveBeenCalledWith(clickEvent);
		expect(onClick).toHaveBeenCalled();
	});

	test('clearAllPolylines leaves polygons, clearAllPolygons removes them and their halos', () => {
		const provider = makeProvider();
		const polygon = provider.createPolygon(geometry, {
			color: '#000000',
			halo: { weight: 10, opacity: 0.25 }
		});
		provider.clearAllPolylines();
		expect(polygon.remove).not.toHaveBeenCalled();
		provider.clearAllPolygons();
		expect(polygon.remove).toHaveBeenCalled();
		expect(polygon._halo.remove).toHaveBeenCalled();
		expect(provider.polygons).toEqual([]);
	});

	test('returns null for geometry with no drawable ring', () => {
		expect(makeProvider().createPolygon({ type: 'Polygon', coordinates: [] }, {})).toBeNull();
	});

	test('fitToBounds frames the bounds with Leaflet padding', () => {
		const provider = makeProvider();
		provider.L.latLngBounds = vi.fn((a, b) => ({ a, b }));
		provider.fitToBounds({ north: 38.9, south: 38.8, east: -77.0, west: -77.1 }, { padding: 40 });
		expect(provider.map.fitBounds).toHaveBeenCalledWith(
			{ a: [38.8, -77.1], b: [38.9, -77.0] },
			expect.objectContaining({ padding: [40, 40] })
		);
	});
});

describe('marker stacking', () => {
	test('keeps the open stop above ordinary vehicles and below the chosen one', () => {
		// Leaflet adds the marker's y position, so the gaps must outlast a tall screen.
		const tallScreen = 4000;
		const { STOP, VEHICLE: BUS, SELECTED_STOP, HIGHLIGHTED_VEHICLE } = MARKER_Z_INDEX;
		expect(BUS - STOP).toBeGreaterThan(tallScreen);
		expect(SELECTED_STOP - BUS).toBeGreaterThan(tallScreen);
		expect(HIGHLIGHTED_VEHICLE - SELECTED_STOP).toBeGreaterThan(tallScreen);
	});

	test('raises a stop while it is open and lowers it again after', () => {
		const provider = new OpenStreetMapProvider(vi.fn());
		const marker = { ...makeFakeMarker(), props: {} };
		provider.markersMap.set('stop_1', marker);

		provider.highlightMarker('stop_1');
		expect(marker.setZIndexOffset).toHaveBeenLastCalledWith(MARKER_Z_INDEX.SELECTED_STOP);
		expect(marker.props.isHighlighted).toBe(true);
		provider.unHighlightMarker('stop_1');
		expect(marker.props.isHighlighted).toBe(false);
		expect(marker.setZIndexOffset).toHaveBeenLastCalledWith(MARKER_Z_INDEX.STOP);
	});
});
