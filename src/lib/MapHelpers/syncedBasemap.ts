import type * as Leaflet from 'leaflet';
import type { Map as MapLibreMap } from 'maplibre-gl';

/** The parts of the plugin's layer that aren't in its types. */
interface BasemapLayer {
	_map: Leaflet.Map | null;
	_glMap: MapLibreMap;
	/** Where the map's corner was at the last _update. */
	_offset: Leaflet.Point;
	_update(): void;
	/** Leaflet is scaling the last drawing, along with moving the markers. */
	_isScaled?: boolean;
}

interface PluginMethods {
	getSize(this: BasemapLayer): Leaflet.Point;
	_update(this: BasemapLayer): void;
	_pinchZoom(this: BasemapLayer): void;
	_animateZoom(this: BasemapLayer, event: Leaflet.ZoomAnimEvent): void;
	_zoomStart(this: BasemapLayer): void;
	_zoomEnd(this: BasemapLayer): void;
}

/**
 * Leaflet ends a zoom on a timer, a little before the markers have arrived. They would go
 * on without the streets, and the next zoom would take them from wherever they were.
 */
function finishZoomTransitions(map: Leaflet.Map) {
	for (const animation of map.getPane('mapPane')?.getAnimations({ subtree: true }) ?? []) {
		const target = (animation.effect as KeyframeEffect | null)?.target;
		if (
			animation instanceof CSSTransition &&
			animation.transitionProperty === 'transform' &&
			target?.classList.contains('leaflet-zoom-animated')
		) {
			animation.finish();
		}
	}
}

const synced = new WeakSet<object>();

/**
 * Makes the layers of maplibre-gl-leaflet move in step with Leaflet's markers and lines.
 *
 * The plugin leaves drawing for a later frame. Leaflet has already moved everything else
 * by then, so for that frame the streets are at the last zoom and the stops at the next.
 */
export function syncBasemapLayers(L: typeof Leaflet) {
	if (synced.has(L)) return;
	synced.add(L);

	const plugin = { ...L.MaplibreGL.prototype } as unknown as PluginMethods;

	L.MaplibreGL.include({
		// The canvas is whole pixels wide. Any other size looks like a resize every time.
		getSize() {
			return plugin.getSize.call(this).round();
		},

		_update() {
			if (!this._map) return;
			plugin._update.call(this);
			// While it's scaled, the next drawing is for when it no longer is.
			if (!this._isScaled) this._glMap.redraw();
		},

		// Dragging is throttled, and its last step wouldn't be taken once a zoom has begun.
		_zoomStart() {
			if (!this._map?.containerPointToLayerPoint([0, 0]).equals(this._offset)) this._update();
			plugin._zoomStart.call(this);
		},

		_animateZoom(event) {
			this._isScaled = true;
			plugin._animateZoom.call(this, event);
		},

		// Every frame of a pinch or a flight. It's also called as an animated zoom ends,
		// before the scale is taken off, which _zoomEnd is about to do.
		_pinchZoom() {
			if (this._isScaled) return;
			plugin._pinchZoom.call(this);
			this._glMap.redraw();
		},

		_zoomEnd() {
			this._isScaled = false;
			plugin._zoomEnd.call(this);
			if (this._map) finishZoomTransitions(this._map);
		},

		// The plugin finishes a zoom here a second time, a frame late, by when the next
		// one may have begun. _zoomEnd has always been called already.
		_transitionEnd: L.Util.falseFn,

		_resize() {
			this._update();
		}
	} satisfies Partial<PluginMethods> &
		Record<string, (this: BasemapLayer, ...args: never[]) => unknown> &
		ThisType<BasemapLayer>);
}
