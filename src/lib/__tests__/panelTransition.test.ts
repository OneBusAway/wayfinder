import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const media = vi.hoisted(() => ({ isReduced: false }));
vi.mock('svelte/motion', () => ({
	prefersReducedMotion: {
		get current() {
			return media.isReduced;
		}
	}
}));

import { enterPanel, panelContent, panelSurface, sheetContent } from '../panelTransition';

const TOKENS = {
	'--motion-enter': '280ms',
	'--motion-exit': '.12s',
	'--motion-lead': '0.25',
	'--motion-slide': '20px'
};

function box(left: number, top: number, right: number, bottom: number) {
	const node = document.createElement('div');
	node.getBoundingClientRect = () => new DOMRect(left, top, right - left, bottom - top);
	return node;
}

function addCard() {
	const card = box(16, 76, 384, 500);
	card.dataset.homeCard = '';
	card.style.borderTopLeftRadius = '12px';
	document.body.append(card);
}

type Transition = ReturnType<typeof panelSurface>;
function run(transition: Transition, direction: 'in' | 'out' = 'in') {
	if (typeof transition !== 'function') throw new Error('Expected it to wait for the page');
	return transition({ direction });
}

function content(direction: 'in' | 'out', options?: Parameters<typeof panelContent>[1]) {
	return run(panelContent(box(0, 60, 400, 900), options), direction);
}
const offset = (css: string) => Number(css.match(/translate\((.+)px, /)![1]);

beforeEach(() => {
	vi.stubGlobal('innerWidth', 1440);
	media.isReduced = false;
	for (const [name, value] of Object.entries(TOKENS)) {
		document.documentElement.style.setProperty(name, value);
	}
	enterPanel('home');
});
afterEach(() => {
	document.documentElement.removeAttribute('style');
	document.documentElement.removeAttribute('dir');
	document.body.innerHTML = '';
	vi.unstubAllGlobals();
});

describe('panelSurface', () => {
	test('grows from the home card to all of the panel, and stays opaque', () => {
		addCard();
		const { css, duration } = run(panelSurface(box(0, 60, 400, 900)));
		expect(duration).toBe(280);
		expect(css!(0, 1)).toContain(
			'inset(16px 16px calc(400px - var(--card-growth, 0px) * 1) 16px round 12px)'
		);
		expect(css!(0.1, 0.9)).toContain('opacity: 1');
		expect(css!(1, 0)).toBe(
			'clip-path: inset(0px 0px calc(0px - var(--card-growth, 0px) * 0) 0px round 0px); opacity: 1'
		);
	});

	test('only fades without a card to grow from, or for riders who prefer reduced motion', () => {
		expect(run(panelSurface(box(0, 60, 400, 900))).css!(0.2, 0.8)).toBe('opacity: 0.5');
		addCard();
		media.isReduced = true;
		expect(run(panelSurface(box(0, 60, 400, 900))).css!(0.2, 0.8)).toBe('opacity: 0.5');
	});

	test('fading out, stays opaque until the card is in', () => {
		media.isReduced = true;
		const { css, easing } = run(panelSurface(box(0, 60, 400, 900)), 'out');
		expect(easing!(0.5)).toBe(0.5);
		expect(css!(0.5, 0.5)).toBe('opacity: 1');
	});

	test('closing, follows a card that gets taller, and then forgets it', () => {
		vi.useFakeTimers();
		let resized: (() => void) | undefined;
		vi.stubGlobal(
			'ResizeObserver',
			class {
				constructor(callback: () => void) {
					resized = callback;
				}
				observe = vi.fn();
				disconnect = vi.fn();
			}
		);
		addCard();
		const node = box(0, 60, 400, 900);
		run(panelSurface(node), 'out');
		const card = document.querySelector<HTMLElement>('[data-home-card]')!;
		card.getBoundingClientRect = () => new DOMRect(16, 76, 368, 490);
		resized!();
		expect(node.style.getPropertyValue('--card-growth')).toBe('66px');
		vi.runAllTimers();
		expect(node.style.getPropertyValue('--card-growth')).toBe('');
		vi.useRealTimers();
	});

	test('closed again before it is done, follows the card to the end of the second time', () => {
		vi.useFakeTimers();
		let resized: (() => void) | undefined;
		const disconnect = vi.fn();
		vi.stubGlobal(
			'ResizeObserver',
			class {
				constructor(callback: () => void) {
					resized = callback;
				}
				observe = vi.fn();
				disconnect = disconnect;
			}
		);
		addCard();
		const node = box(0, 60, 400, 900);
		run(panelSurface(node), 'out');
		vi.advanceTimersByTime(200);
		run(panelSurface(node), 'out');
		expect(disconnect).toHaveBeenCalledOnce();
		resized!();
		vi.advanceTimersByTime(200);
		expect(node.style.getPropertyValue('--card-growth')).toBe('0px');
		vi.advanceTimersByTime(80);
		expect(node.style.getPropertyValue('--card-growth')).toBe('');
		vi.useRealTimers();
	});

	test('opened again before it has closed, no longer follows the card', () => {
		const disconnect = vi.fn();
		vi.stubGlobal(
			'ResizeObserver',
			class {
				observe = vi.fn();
				disconnect = disconnect;
			}
		);
		addCard();
		const node = box(0, 60, 400, 900);
		run(panelSurface(node), 'out');
		node.style.setProperty('--card-growth', '66px');
		run(panelSurface(node), 'in');
		expect(disconnect).toHaveBeenCalledOnce();
		expect(node.style.getPropertyValue('--card-growth')).toBe('');
	});
});

describe('panelContent', () => {
	test('is gone sooner than it arrives, whichever unit the build leaves the tokens in', () => {
		expect(content('in').duration).toBe(280);
		expect(content('out').duration).toBe(120);
	});

	test('holds back until what it replaces has had time to go', () => {
		const { css } = content('in');
		expect(css!(0.25, 0.75)).toContain('opacity: 0;');
		expect(css!(1, 0)).toBe('opacity: 1; transform: translate(0px, 0px)');
	});

	test('moves one way going forward, and the other going back', () => {
		enterPanel('allRoutes');
		expect(offset(content('in').css!(0, 1))).toBe(20);
		expect(offset(content('out').css!(0, 1))).toBe(-20);

		enterPanel('home');
		expect(offset(content('in').css!(0, 1))).toBe(-20);
		expect(offset(content('out').css!(0, 1))).toBe(20);
	});

	test('goes back only to what the rider came through', () => {
		enterPanel('allRoutes');
		enterPanel('route');
		enterPanel('allRoutes');
		expect(offset(content('in').css!(0, 1))).toBe(-20);

		// Left behind by going back, so this is a step forward again.
		enterPanel('route');
		expect(offset(content('in').css!(0, 1))).toBe(20);
	});

	test('keeps to its side when it is turned around on its way', () => {
		enterPanel('allRoutes');
		enterPanel('home');
		const leaving = panelContent(box(0, 60, 400, 900));
		expect(offset(run(leaving, 'out').css!(0, 1))).toBe(20);
		enterPanel('tripPlanner');
		expect(offset(run(leaving, 'out').css!(0, 1))).toBe(20);
	});

	test('leaves from where it was, though the page has moved it', () => {
		const node = box(0, 124, 400, 900);
		node.dataset.panel = '';
		document.body.append(node);
		enterPanel('tripPlanner');
		node.getBoundingClientRect = () => new DOMRect(0, 56, 400, 844);
		expect(run(panelContent(node), 'out').css!(1, 0)).toContain('translate(0px, 68px)');
	});

	test('is mirrored in a right-to-left language', () => {
		document.documentElement.dir = 'rtl';
		enterPanel('allRoutes');
		expect(offset(content('in').css!(0, 1))).toBe(-20);
	});

	test('fades or slides alone when asked to', () => {
		expect(content('in', { fades: false }).css!(0, 1)).not.toContain('opacity');
		expect(offset(content('in', { slides: false }).css!(0, 1))).toBeCloseTo(0);
	});

	test('stays in place for riders who prefer reduced motion', () => {
		media.isReduced = true;
		expect(offset(content('in').css!(0, 1))).toBeCloseTo(0);
		expect(content('in').css!(0, 1)).toContain('opacity: 0;');
	});
});

test("fades in what a phone's sheet shows, and leaves the sheet alone", () => {
	expect(sheetContent(box(0, 0, 390, 400))).toEqual({ duration: 0 });
	vi.stubGlobal('innerWidth', 390);
	expect(panelSurface(box(0, 0, 390, 400))).toEqual({ duration: 0 });
	expect(panelContent(box(0, 0, 390, 400))).toEqual({ duration: 0 });
	expect(sheetContent(box(0, 0, 390, 400)).duration).toBe(280);
	expect(sheetContent(box(0, 0, 390, 400)).css!(0.5, 0.5)).toBe('opacity: 0.5');
});
