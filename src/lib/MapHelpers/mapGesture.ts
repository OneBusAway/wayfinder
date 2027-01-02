/** How far a press can slip, in pixels, and still be a click: as far as Leaflet lets it. */
const CLICK_SLIP = 3;

/** The keys that pan or zoom a map that has the focus. */
const MOVING_KEYS = new Set([
	'ArrowUp',
	'ArrowDown',
	'ArrowLeft',
	'ArrowRight',
	'PageUp',
	'PageDown',
	'Home',
	'End',
	'+',
	'=',
	'-',
	'_'
]);

const EVENTS = ['pointerdown', 'pointermove', 'wheel', 'dblclick', 'click', 'keydown'] as const;

/**
 * Calls `onMove` as the rider drags or zooms the map in `element`, which its own
 * buttons, a double click and the keyboard do too.
 *
 * @param isIgnored - Whether the map takes no notice of a gesture that starts now
 * @returns a function that stops listening
 */
export function watchMapGestures(
	element: HTMLElement,
	onMove: () => void,
	isIgnored: () => boolean = () => false
): () => void {
	let pressedAt: { x: number; y: number } | null = null;

	function isMove(event: Event): boolean {
		if (event.type === 'pointerdown') {
			const { clientX: x, clientY: y } = event as PointerEvent;
			pressedAt = isIgnored() ? null : { x, y };
			return false;
		}
		if (event.type === 'pointermove') {
			const { buttons, clientX, clientY } = event as PointerEvent;
			if (!buttons || !pressedAt) return false;
			return Math.hypot(clientX - pressedAt.x, clientY - pressedAt.y) > CLICK_SLIP;
		}
		if (isIgnored()) return false;
		// Of what can be clicked on a map, its zoom buttons move it.
		if (event.type === 'click') return (event.target as Element).closest('button') !== null;
		if (event.type === 'keydown') return MOVING_KEYS.has((event as KeyboardEvent).key);
		return true;
	}

	const handle = (event: Event) => {
		if (isMove(event)) onMove();
	};
	// Heard on the way down: a map can keep these from coming back up.
	const options = { capture: true, passive: true };
	for (const type of EVENTS) element.addEventListener(type, handle, options);
	return () => {
		for (const type of EVENTS) element.removeEventListener(type, handle, options);
	};
}
