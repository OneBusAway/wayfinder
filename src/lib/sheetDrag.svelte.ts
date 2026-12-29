import { isPhone } from '$lib/clearOfPanel';

export type SheetSnap = 'peek' | 'half' | 'full';

export const SNAP_ORDER: SheetSnap[] = ['peek', 'half', 'full'];

/** How much of the screen a phone's sheet covers at its usual height. */
export const HALF_FRACTION = 0.55;
/** The home panel's sheet stops at this many pixels. */
export const HOME_HALF_HEIGHT = 340;

/** Those heights in CSS, for before the screen can be measured, as on the server. */
export const HALF_CSS = `${HALF_FRACTION * 100}%`;
export const HOME_HALF_CSS = `min(${HOME_HALF_HEIGHT}px, ${HALF_CSS})`;

/** How far a finger goes before it's a swipe and not a tap. */
const SWIPE_THRESHOLD_PX = 6;
/** Let go faster than this, the sheet goes on to the next snap point. */
const FLICK_PX_PER_MS = 0.3;
/** How far back that speed is measured, and how long a finger can rest and still be flicking. */
const FLICK_WINDOW_MS = 100;

interface SheetDragOptions {
	heights: () => Record<SheetSnap, number>;
	getSnap: () => SheetSnap;
	setSnap: (snap: SheetSnap) => void;
	minHeight: number;
	/** Whether swipes on it are for the sheet at all. */
	canSwipe?: () => boolean;
}

/** Resizes a phone's sheet between its snap points, by dragging it or with the keyboard. */
export class SheetDrag {
	readonly #options: SheetDragOptions;
	/** The gesture in flight, or null. */
	#drag = $state<{ y: number; startHeight: number; height: number } | null>(null);
	/** Where the finger has just been, for telling a flick. */
	#trail: { y: number; at: number }[] = [];
	/** Where a finger went down on the sheet's content, unless it turned out to be scrolling. */
	#touch: { id: number; x: number; y: number; at: number } | null = null;

	constructor(options: SheetDragOptions) {
		this.#options = options;
	}

	get isDragging() {
		return this.#drag !== null;
	}

	get height(): number {
		return this.#drag?.height ?? this.#options.heights()[this.#options.getSnap()];
	}

	#nearestSnap(height: number): SheetSnap {
		const heights = this.#options.heights();
		return SNAP_ORDER.reduce((closest, candidate) =>
			Math.abs(heights[candidate] - height) < Math.abs(heights[closest] - height)
				? candidate
				: closest
		);
	}

	/** Where a flick was heading, or the closest. */
	#restingSnap(at: number): SheetSnap {
		const last = this.#trail.at(-1)!;
		// A finger that doesn't move reports nothing, so the last point from before the
		// window is where it still was when the window began.
		const first =
			this.#trail.findLast((point) => last.at - point.at >= FLICK_WINDOW_MS) ?? this.#trail[0];
		const up = first.y - last.y;
		const pxPerMs = up / Math.max(Math.min(last.at - first.at, FLICK_WINDOW_MS), 1);
		const hasRested = at - last.at > FLICK_WINDOW_MS;
		// A finger rolls a little as it lifts, which is fast but isn't a flick.
		if (hasRested || Math.abs(up) < SWIPE_THRESHOLD_PX || Math.abs(pxPerMs) < FLICK_PX_PER_MS) {
			return this.#nearestSnap(this.height);
		}
		const heights = this.#options.heights();
		return pxPerMs > 0
			? (SNAP_ORDER.find((snap) => heights[snap] > this.height) ?? 'full')
			: (SNAP_ORDER.findLast((snap) => heights[snap] < this.height) ?? 'peek');
	}

	#start(y: number, at: number) {
		this.#drag = { y, startHeight: this.height, height: this.height };
		this.#trail = [{ y, at }];
	}

	#move(y: number, at: number) {
		if (!this.#drag) return;
		const height = this.#drag.startHeight + (this.#drag.y - y);
		const { minHeight, heights } = this.#options;
		this.#drag.height = Math.max(minHeight, Math.min(heights().full, height));
		this.#trail.push({ y, at });
	}

	#end(at: number) {
		if (!this.#drag) return;
		this.#options.setSnap(this.#restingSnap(at));
		this.#drag = null;
	}

	onpointerdown = (event: PointerEvent & { currentTarget: HTMLElement }) => {
		// A finger on the content has the sheet already.
		if (this.#touch) return;
		// Let taps on the header's own controls (close, view details, ...) behave
		// as clicks; capturing the pointer here would swallow them. A search field in
		// the header needs its presses too, to place the cursor and select text.
		if ((event.target as Element).closest('a, button, input, [data-slot="input-group"]')) return;

		event.currentTarget.setPointerCapture?.(event.pointerId);
		this.#start(event.clientY, event.timeStamp);
	};

	onpointermove = (event: PointerEvent) => {
		if (!this.#touch) this.#move(event.clientY, event.timeStamp);
	};

	onpointerup = (event: PointerEvent) => {
		if (!this.#touch) this.#end(event.timeStamp);
	};

	/** Ends a drag where it began. The phone does, taking a swipe from its edge to go home. */
	cancel = () => {
		this.#drag = null;
		this.#touch = null;
	};

	/**
	 * An action for the whole sheet, so that a swipe anywhere on it moves it. Its
	 * content scrolls once the sheet is full, and until it's back at its top.
	 *
	 * Touch events, because a swipe starts on something that scrolls: preventing a
	 * `touchmove` before it does is how to keep the browser from scrolling it instead.
	 */
	readonly swipe = (sheet: HTMLElement) => {
		const onEnd = (event: TouchEvent) => {
			if (!this.#touch) return;
			// A second finger on the same thing has lifted, and the first is still down.
			const { id } = this.#touch;
			if (Array.from(event.touches).some((touch) => touch.identifier === id)) return;
			this.#end(event.timeStamp);
			this.#touch = null;
		};

		const onStart = (event: TouchEvent) => {
			const target = event.target as Element;
			// The handle has the finger already, or a second one has joined it.
			if (this.isDragging || event.touches.length > 1) return;
			if (!isPhone() || this.#options.canSwipe?.() === false) return;
			// Zoomed in, a swipe is how to see the rest of the page.
			if ((window.visualViewport?.scale ?? 1) > 1.01) return;
			// Being typed in, it needs its swipes to move the cursor.
			if (target === document.activeElement && target.matches('input, textarea')) return;
			for (let node: Element | null = target; node && node !== sheet; node = node.parentElement) {
				if (node.scrollTop > 0) return;
			}
			const [{ identifier: id, clientX: x, clientY: y }] = event.touches;
			this.#touch = { id, x, y, at: event.timeStamp };
			// On the target itself: a refresh can take it off the page mid-swipe, and what
			// happens to it then no longer reaches the sheet.
			target.addEventListener('touchmove', onDetachedMove as EventListener, { passive: false });
			target.addEventListener('touchend', onEnd as EventListener);
			target.addEventListener('touchcancel', this.cancel, { once: true });
		};

		const onMove = (event: TouchEvent) => {
			if (!this.#touch) return;
			const [{ clientX, clientY }] = event.touches;
			if (this.isDragging) {
				if (event.cancelable) event.preventDefault();
				this.#move(clientY, event.timeStamp);
				return;
			}
			// A pinch, which zooms the page.
			if (event.touches.length > 1) {
				this.#touch = null;
				return;
			}
			const across = Math.abs(clientX - this.#touch.x);
			const up = this.#touch.y - clientY;
			// Still a tap, perhaps. Claimed, Safari would neither click nor scroll for it.
			if (Math.max(across, Math.abs(up)) < SWIPE_THRESHOLD_PX) return;
			const isScroll = up > 0 && this.#options.getSnap() === 'full';
			if (isScroll || across > Math.abs(up) || !event.cancelable) {
				this.#touch = null;
				return;
			}
			event.preventDefault();
			// From where the finger went down, as a quick flick can be over in a move or two.
			this.#start(this.#touch.y, this.#touch.at);
			this.#move(clientY, event.timeStamp);
		};

		const onDetachedMove = (event: TouchEvent) => {
			if (!sheet.contains(event.currentTarget as Node)) onMove(event);
		};

		sheet.addEventListener('touchstart', onStart, { passive: true });
		sheet.addEventListener('touchmove', onMove, { passive: false });
		return {
			destroy: () => {
				sheet.removeEventListener('touchstart', onStart);
				sheet.removeEventListener('touchmove', onMove);
				// The finger can still be down, and the next sheet shares this one's snap point.
				this.cancel();
			}
		};
	};

	/** For the part that can be dragged. */
	readonly pointerHandlers = {
		onpointerdown: this.onpointerdown,
		onpointermove: this.onpointermove,
		onpointerup: this.onpointerup,
		onpointercancel: this.cancel
	};

	onkeydown = (event: KeyboardEvent) => {
		const index = SNAP_ORDER.indexOf(this.#options.getSnap());
		let next: number;
		if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
			next = Math.min(index + 1, SNAP_ORDER.length - 1);
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
			next = Math.max(index - 1, 0);
		} else if (event.key === 'Home') {
			next = 0;
		} else if (event.key === 'End') {
			next = SNAP_ORDER.length - 1;
		} else {
			return;
		}
		event.preventDefault();
		this.#options.setSnap(SNAP_ORDER[next]);
	};
}
