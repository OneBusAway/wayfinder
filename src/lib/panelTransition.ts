import { cubicOut, linear, quartOut } from 'svelte/easing';
import { prefersReducedMotion } from 'svelte/motion';
import type { TransitionConfig } from 'svelte/transition';
import { isPhone } from '$lib/clearOfPanel';

type Transition = TransitionConfig | ((options?: { direction: 'in' | 'out' }) => TransitionConfig);

/** What is open, behind anything opened over it. */
let trail = ['home'];
let isGoingBack = false;
/** Where panels were before the page changed around them. */
let topsBefore = new WeakMap<Element, number>();

/**
 * Tells the transitions what is about to be shown, before it is. Something the rider
 * came through is a step back, and anything else is a step forward.
 */
export function enterPanel(id: string) {
	const index = trail.indexOf(id);
	if (index === trail.length - 1) return;
	isGoingBack = index !== -1;
	trail = isGoingBack ? trail.slice(0, index + 1) : [...trail, id];
	topsBefore = new WeakMap(
		Array.from(document.querySelectorAll('[data-panel]'), (panel) => [
			panel,
			panel.getBoundingClientRect().top
		])
	);
}

function token(name: string) {
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** The build can write 200ms as .2s. */
export function milliseconds(name: string) {
	const value = token(name);
	return (parseFloat(value) || 0) * (value.endsWith('ms') ? 1 : 1000);
}

/** Ends what `followCard` started for a panel. */
const unfollow = new WeakMap<HTMLElement, () => void>();

/**
 * Keeps `--card-growth` on the closing panel, for the card can still get taller as what
 * it lists loads.
 */
function followCard(node: HTMLElement, card: Element, height: number, duration: number) {
	const observer = new ResizeObserver(() => {
		const growth = card.getBoundingClientRect().height - height;
		node.style.setProperty('--card-growth', `${growth}px`);
	});
	observer.observe(card);
	const stop = () => {
		observer.disconnect();
		clearTimeout(timer);
		node.style.removeProperty('--card-growth');
	};
	const timer = setTimeout(stop, duration);
	unfollow.set(node, stop);
}

/**
 * The docked panel growing out of the home card, or closing back into it. It stays
 * opaque all along, so the map never shows through what's on it. For `transition:`,
 * so that it turns around partway when the rider does.
 */
export function panelSurface(node: HTMLElement): Transition {
	// There, panels are sheets, with a motion of their own.
	if (isPhone()) return { duration: 0 };

	// Svelte calls this once the page is up to date, with the card in it either way.
	return (options) => {
		const isClosing = options?.direction === 'out';
		// Turned around on its way, it's measured against the card as that is now.
		unfollow.get(node)?.();
		const duration = milliseconds('--motion-enter');
		const card = document.querySelector('[data-home-card]');
		if (prefersReducedMotion.current || !card) {
			return {
				duration,
				easing: isClosing ? linear : quartOut,
				// Closing, it's there until the card is.
				css: (t) => `opacity: ${Math.min(1, t / 0.4)}`
			};
		}

		const from = card.getBoundingClientRect();
		const to = node.getBoundingClientRect();
		const top = from.top - to.top;
		const right = to.right - from.right;
		const bottom = to.bottom - from.bottom;
		const left = from.left - to.left;
		const radius = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
		if (isClosing) followCard(node, card, from.height, duration);
		return {
			duration,
			easing: quartOut,
			css: (t, u) => {
				const below = `calc(${bottom * u}px - var(--card-growth, 0px) * ${u})`;
				const sides = `${top * u}px ${right * u}px ${below} ${left * u}px`;
				// The last sliver fades, to hand over to the card's own edges and shadow.
				return `clip-path: inset(${sides} round ${radius * u}px); opacity: ${Math.min(1, t / 0.02)}`;
			}
		};
	};
}

/**
 * What a panel shows, arriving or leaving. It comes from where the rider is headed and
 * leaves the other way, the old being gone by the time the new can be read.
 */
export function panelContent(
	node: HTMLElement,
	{ fades = true, slides = true }: { fades?: boolean; slides?: boolean } = {}
): Transition {
	if (isPhone()) return { duration: 0 };

	// Svelte keeps this function until the panel is at rest. So does this its side, or a
	// panel that is turned around would jump across to the other.
	let side: number | undefined;

	return (options) => {
		const isArriving = options?.direction !== 'out';
		const lead = parseFloat(token('--motion-lead')) || 0;
		const isRtl = document.documentElement.dir === 'rtl';
		side ??= (isArriving === isGoingBack ? -1 : 1) * (isRtl ? -1 : 1);
		const distance =
			slides && !prefersReducedMotion.current ? side * parseFloat(token('--motion-slide')) : 0;
		// The search field above it can come or go, which moves where it would be.
		const { top } = node.getBoundingClientRect();
		const drop = isArriving ? 0 : (topsBefore.get(node) ?? top) - top;
		return {
			duration: milliseconds(isArriving ? '--motion-enter' : '--motion-exit'),
			// Eased below, by where it is and not by when: it then speeds up as it leaves,
			// and carries on from the same spot when it's turned around.
			easing: linear,
			css: (t) => {
				const shown = quartOut(Math.max(0, (t - lead) / (1 - lead)));
				const opacity = fades ? `opacity: ${shown};` : '';
				return `${opacity} transform: translate(${distance * (1 - shown)}px, ${drop}px)`;
			}
		};
	};
}

/**
 * What a phone's sheet shows, arriving. The sheet itself is there at once, and nothing
 * moves sideways, for it's dragged up and down.
 */
export const sheetContent: (node: HTMLElement) => TransitionConfig = () =>
	isPhone()
		? {
				duration: milliseconds('--motion-enter'),
				easing: cubicOut,
				css: (t) => `opacity: ${t}`
			}
		: { duration: 0 };

/**
 * A level of a list that opens into others, arriving: further in from ahead, and back
 * out from behind. With no direction it's there at once.
 */
export function listLevel(
	_node: HTMLElement,
	{ direction }: { direction: 'in' | 'out' | null }
): TransitionConfig {
	if (!direction) return { duration: 0 };
	const isRtl = document.documentElement.dir === 'rtl';
	const side = (direction === 'in' ? 1 : -1) * (isRtl ? -1 : 1);
	const distance = side * (parseFloat(token('--motion-slide')) || 0);
	const lead = parseFloat(token('--motion-lead')) || 0;
	return {
		duration: milliseconds('--motion-enter') * (1 - lead),
		easing: quartOut,
		css: (t, u) => `opacity: ${t}; transform: translateX(${distance * u}px)`
	};
}
