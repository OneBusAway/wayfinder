import { beforeEach, describe, expect, test, vi } from 'vitest';
import type * as Leaflet from 'leaflet';
import { createBasemapLayer } from '../syncedBasemap';

/** Stands in for a transition in a browser, which jsdom has none of. */
class FakeTransition {
	finish = vi.fn();
	effect: { target: HTMLElement };
	constructor(
		className: string,
		readonly transitionProperty = 'transform'
	) {
		const target = document.createElement('div');
		target.className = className;
		this.effect = { target };
	}
}

const point = (x: number, y: number) => ({
	x,
	y,
	equals: (other: { x: number; y: number }) => other.x === x && other.y === y
});

function setUp() {
	const calls: string[] = [];
	class MaplibreGL {
		static extend(methods: object) {
			const Extended = class extends this {};
			Object.assign(Extended.prototype, methods);
			return Extended;
		}
	}
	Object.assign(MaplibreGL.prototype, {
		getSize: () => ({ round: () => 'rounded' }),
		_update: () => calls.push('update'),
		_pinchZoom: () => calls.push('pinch'),
		_animateZoom: () => calls.push('animate'),
		_zoomStart(this: { _zooming: boolean }) {
			calls.push('start');
			this._zooming = true;
		},
		_zoomEnd(this: { _zooming: boolean; _update: () => void }) {
			calls.push('end');
			this._zooming = false;
			this._update();
		}
	});
	const L = { MaplibreGL, Util: { falseFn: () => false } } as unknown as typeof Leaflet;

	const animations: FakeTransition[] = [];
	const layer = Object.assign(createBasemapLayer(L, {} as Leaflet.LeafletMaplibreGLOptions), {
		_offset: point(0, 0),
		_glMap: { redraw: () => calls.push('redraw') },
		_map: {
			containerPointToLayerPoint: () => point(0, 0),
			getPane: () => ({ getAnimations: () => animations })
		}
	}) as unknown as Record<string, (event?: object) => void> & { _offset: object };
	return { animations, calls, layer };
}

describe('createBasemapLayer', () => {
	beforeEach(() => vi.stubGlobal('CSSTransition', FakeTransition));

	test('draws at once when the map moves, instead of a frame later', () => {
		const { calls, layer } = setUp();
		layer._update();
		layer._pinchZoom();
		expect(calls).toEqual(['update', 'redraw', 'pinch', 'redraw']);
	});

	test('keeps the last drawing while Leaflet scales it, and draws once the scale is off', () => {
		const { calls, layer } = setUp();
		layer._zoomStart();
		layer._animateZoom({});
		layer._update();
		layer._pinchZoom();
		expect(calls).not.toContain('redraw');

		layer._zoomEnd();
		expect(calls.slice(-3)).toEqual(['end', 'update', 'redraw']);
	});

	test('takes in the end of a drag before a zoom', () => {
		const { calls, layer } = setUp();
		layer._offset = point(11, 0);
		layer._zoomStart();
		expect(calls).toEqual(['update', 'redraw', 'start']);
	});

	test('follows a drag that cuts a flight short', () => {
		const { calls, layer } = setUp();
		layer._zoomStart();
		layer._pinchZoom();
		calls.length = 0;
		layer._offset = point(11, 0);
		layer._update();
		expect(calls).toEqual(['update', 'redraw']);
	});

	test('brings the markers to their places when a zoom ends', () => {
		const { animations, layer } = setUp();
		const marker = new FakeTransition('leaflet-marker-icon leaflet-zoom-animated');
		const fade = new FakeTransition('leaflet-popup leaflet-zoom-animated', 'opacity');
		const other = new FakeTransition('button');
		animations.push(marker, fade, other);

		layer._zoomEnd();
		expect(marker.finish).toHaveBeenCalledOnce();
		expect(fade.finish).not.toHaveBeenCalled();
		expect(other.finish).not.toHaveBeenCalled();
	});

	test('draws once for each step of a pinch', () => {
		const { calls, layer } = setUp();
		layer._zoomStart();
		layer._pinchZoom();
		layer._update();
		expect(calls.filter((call) => call === 'redraw')).toHaveLength(1);
	});
});
