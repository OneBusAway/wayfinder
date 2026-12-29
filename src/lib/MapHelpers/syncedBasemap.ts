import type * as Leaflet from 'leaflet';
import type { Map as MapLibreMap } from 'maplibre-gl';

/** The parts of the plugin's layer that aren't in its types. */
interface BasemapLayer {
	_map: Leaflet.Map | null;
	_glMap: MapLibreMap;
	/** Where the map's corner was at the last _update. */
	_offset: Leaflet.Point;
	/** From when a zoom, pinch or flight begins until it ends. */
	_zooming?: boolean;
	/** Leaflet is scaling the last drawing, along with moving the markers. */
	_isScaled?: boolean;
	getSize(): Leaflet.Point;
	_update(): void;
	_pinchZoom(): void;
	_animateZoom(event: Leaflet.ZoomAnimEvent): void;
	_zoomStart(): void;
	_zoomEnd(): void;
	_transitionEnd(): void;
	_resize(): void;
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

/** Whether the map was dragged or panned since the last _update. Zooming doesn't do that. */
const hasPanned = (map: Leaflet.Map, layer: BasemapLayer) =>
	!map.containerPointToLayerPoint([0, 0]).equals(layer._offset);

/**
 * A maplibre-gl-leaflet layer that moves in step with Leaflet's markers and lines.
 *
 * The plugin leaves drawing for a later frame. Leaflet has already moved everything else
 * by then, so for that frame the streets are at the last zoom and the stops at the next.
 */
export function createBasemapLayer(
	L: typeof Leaflet,
	options: Leaflet.LeafletMaplibreGLOptions
): Leaflet.MaplibreGL {
	const plugin = L.MaplibreGL.prototype as unknown as BasemapLayer;

	const methods: Partial<BasemapLayer> & ThisType<BasemapLayer> = {
		// The canvas is whole pixels wide. Any other size looks like a resize every time.
		getSize() {
			return plugin.getSize.call(this).round();
		},

		_update() {
			if (!this._map) return;
			// Leaflet doesn't say that a flight is over when a drag cuts it short.
			if (!this._isScaled && hasPanned(this._map, this)) this._zooming = false;
			plugin._update.call(this);
			// The plugin leaves the streets as they are during a zoom.
			if (!this._zooming) this._glMap.redraw();
		},

		// Dragging is throttled, and its last step wouldn't be taken once a zoom has begun.
		_zoomStart() {
			if (hasPanned(this._map!, this)) this._update();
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
			finishZoomTransitions(this._map!);
		},

		// The plugin finishes a zoom here a second time, a frame late, by when the next
		// one may have begun. _zoomEnd has always been called already.
		_transitionEnd: L.Util.falseFn,

		_resize() {
			this._update();
		}
	};

	// Leaflet's types leave out that a class made by extend() takes the same options.
	const SyncedLayer = L.MaplibreGL.extend(methods) as unknown as typeof Leaflet.MaplibreGL;
	return new SyncedLayer(options);
}
