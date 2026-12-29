import { cubicOut } from 'svelte/easing';
import { prefersReducedMotion } from 'svelte/motion';
import type { TransitionConfig } from 'svelte/transition';
import { isPhone } from '$lib/clearOfPanel';

/** Longer ago than this, an input didn't cause what is opening now. */
const TRIGGER_LIFETIME_MS = 1000;

interface Point {
	x: number;
	y: number;
}

let trigger: (Point & { at: number }) | null = null;

/** Remembers where the rider last pressed, for the panel that opens or closes to grow from. */
export function rememberTrigger(event: PointerEvent | KeyboardEvent) {
	if ('clientX' in event) {
		trigger = { x: event.clientX, y: event.clientY, at: performance.now() };
		return;
	}
	const target = event.target;
	if ((event.key !== 'Enter' && event.key !== ' ') || !(target instanceof Element)) {
		// Escape, say, isn't pressed anywhere in particular.
		trigger = null;
		return;
	}
	const { left, top, width, height } = target.getBoundingClientRect();
	trigger = { x: left + width / 2, y: top + height / 2, at: performance.now() };
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** The trigger, or the closest the panel gets to it. Its middle, without one. */
function originWithin({ left, right, top, bottom }: DOMRect): Point {
	if (!trigger || performance.now() - trigger.at > TRIGGER_LIFETIME_MS) {
		return { x: (left + right) / 2, y: (top + bottom) / 2 };
	}
	return { x: clamp(trigger.x, left, right), y: clamp(trigger.y, top, bottom) };
}

function token(name: string) {
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** The build can write 200ms as .2s. */
function milliseconds(name: string) {
	const value = token(name);
	return (parseFloat(value) || 0) * (value.endsWith('ms') ? 1 : 1000);
}

/**
 * A side panel arriving or leaving: it fades, and scales a little from what was
 * pressed. For `transition:`, so that it turns around partway when the rider does.
 * All that moves within one `data-panel-column` moves as one.
 */
export function panel(
	node: HTMLElement
): TransitionConfig | ((options?: { direction: 'in' | 'out' }) => TransitionConfig) {
	// There, panels are sheets, with a motion of their own.
	if (isPhone()) return { duration: 0 };

	const exit = milliseconds('--motion-exit');
	if (prefersReducedMotion.current) {
		return { duration: exit, easing: cubicOut, css: (t) => `opacity: ${t}` };
	}

	const enter = milliseconds('--motion-enter');
	const shrinkBy = 1 - (parseFloat(token('--motion-scale')) || 1);
	const box = node.getBoundingClientRect();
	const origin = originWithin(
		(node.closest('[data-panel-column]') ?? node).getBoundingClientRect()
	);
	// Scaling happens around the middle. This moves that to the origin, without
	// having to animate transform-origin.
	const x = origin.x - (box.left + box.width / 2);
	const y = origin.y - (box.top + box.height / 2);

	// Svelte keeps this function until the panel is at rest, so the origin holds
	// still when it turns around, while each way has its own duration.
	// It always passes the options, but its types also allow for none.
	return (options) => ({
		duration: options?.direction === 'out' ? exit : enter,
		easing: cubicOut,
		css: (t, u) => {
			const shrunk = shrinkBy * u;
			return `opacity: ${t}; transform: translate(${x * shrunk}px, ${y * shrunk}px) scale(${1 - shrunk})`;
		}
	});
}
