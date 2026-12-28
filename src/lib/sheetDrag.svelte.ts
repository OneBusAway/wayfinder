export type SheetSnap = 'peek' | 'half' | 'full';

export const SNAP_ORDER: SheetSnap[] = ['peek', 'half', 'full'];

/** How much of the screen a phone's sheet covers at its usual height. */
export const HALF_FRACTION = 0.55;
/** The home panel's sheet stops at this many pixels. */
export const HOME_HALF_HEIGHT = 340;

/** Those heights in CSS, for before the screen can be measured, as on the server. */
export const HALF_CSS = `${HALF_FRACTION * 100}%`;
export const HOME_HALF_CSS = `min(${HOME_HALF_HEIGHT}px, ${HALF_CSS})`;

interface SheetDragOptions {
	heights: () => Record<SheetSnap, number>;
	getSnap: () => SheetSnap;
	setSnap: (snap: SheetSnap) => void;
	minHeight: number;
}

/** Resizes a phone's sheet between its snap points, by dragging it or with the keyboard. */
export class SheetDrag {
	readonly #options: SheetDragOptions;
	/** The gesture in flight, or null. */
	#drag = $state<{ y: number; startHeight: number; height: number } | null>(null);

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

	onpointerdown = (event: PointerEvent & { currentTarget: HTMLElement }) => {
		// Let taps on the header's own controls (close, view details, ...) behave
		// as clicks; capturing the pointer here would swallow them. A search field in
		// the header needs its presses too, to place the cursor and select text.
		if ((event.target as Element).closest('a, button, input, [data-slot="input-group"]')) return;

		event.currentTarget.setPointerCapture?.(event.pointerId);
		this.#drag = { y: event.clientY, startHeight: this.height, height: this.height };
	};

	onpointermove = (event: PointerEvent) => {
		if (!this.#drag) return;
		const height = this.#drag.startHeight + (this.#drag.y - event.clientY);
		const { minHeight, heights } = this.#options;
		this.#drag.height = Math.max(minHeight, Math.min(heights().full, height));
	};

	onpointerup = () => {
		if (!this.#drag) return;
		this.#options.setSnap(this.#nearestSnap(this.height));
		this.#drag = null;
	};

	/** Ends a drag where it began. */
	cancel() {
		this.#drag = null;
	}

	/** For the part that can be dragged. */
	readonly pointerHandlers = {
		onpointerdown: this.onpointerdown,
		onpointermove: this.onpointermove,
		onpointerup: this.onpointerup,
		onpointercancel: this.onpointerup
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
