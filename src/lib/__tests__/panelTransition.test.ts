import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const media = vi.hoisted(() => ({ isReduced: false }));
vi.mock('svelte/motion', () => ({
	prefersReducedMotion: {
		get current() {
			return media.isReduced;
		}
	}
}));

import { panel, rememberTrigger } from '../panelTransition';

const TOKENS = { '--motion-enter': '200ms', '--motion-exit': '.15s', '--motion-scale': '0.96' };

function panelNode() {
	const node = document.createElement('div');
	node.getBoundingClientRect = () =>
		({ left: 0, top: 100, right: 400, bottom: 900, width: 400, height: 800 }) as DOMRect;
	return node;
}

function press(clientX: number, clientY: number) {
	rememberTrigger({ clientX, clientY } as PointerEvent);
}

function run(direction: 'in' | 'out') {
	const result = panel(panelNode());
	if (typeof result !== 'function') throw new Error('Expected each way to have its own config');
	return result({ direction });
}

/** Where a point of the panel is once it's transformed. */
function moved(css: string, x: number, y: number) {
	const [dx, dy, scale] = css
		.match(/translate\((.+)px, (.+)px\) scale\((.+)\)/)!
		.slice(1)
		.map(Number);
	return { x: 200 + (x - 200) * scale + dx, y: 500 + (y - 500) * scale + dy };
}

describe('panel', () => {
	beforeEach(() => {
		vi.stubGlobal('innerWidth', 1440);
		media.isReduced = false;
		for (const [name, value] of Object.entries(TOKENS)) {
			document.documentElement.style.setProperty(name, value);
		}
	});
	afterEach(() => {
		document.documentElement.removeAttribute('style');
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	test('takes its durations from the tokens, whichever unit the build leaves them in', () => {
		expect(run('in').duration).toBe(200);
		expect(run('out').duration).toBe(150);
	});

	test('scales from what was pressed, which stays put', () => {
		press(120, 300);
		const css = run('in').css!(0, 1);
		expect(css).toContain('opacity: 0;');
		expect(css).toContain('scale(0.96)');
		expect(moved(css, 120, 300)).toEqual({
			x: expect.closeTo(120),
			y: expect.closeTo(300)
		});
	});

	test('scales from the edge nearest something pressed outside it', () => {
		press(1000, 300);
		expect(moved(run('in').css!(0, 1), 400, 300).x).toBeCloseTo(400);
	});

	test('scales from its middle after Escape, or once the press is long past', () => {
		press(0, 100);
		rememberTrigger(new KeyboardEvent('keydown', { key: 'Escape' }));
		expect(moved(run('out').css!(0, 1), 200, 500)).toEqual({ x: 200, y: 500 });

		vi.useFakeTimers({ toFake: ['performance'] });
		press(0, 100);
		vi.advanceTimersByTime(1001);
		expect(moved(run('out').css!(0, 1), 200, 500)).toEqual({ x: 200, y: 500 });
	});

	test('only fades for riders who prefer reduced motion', () => {
		media.isReduced = true;
		const config = panel(panelNode());
		if (typeof config === 'function') throw new Error('Expected one config');
		expect(config.duration).toBe(150);
		expect(config.css!(0.5, 0.5)).toBe('opacity: 0.5');
	});

	test("leaves a phone's sheets alone", () => {
		vi.stubGlobal('innerWidth', 390);
		expect(panel(panelNode())).toEqual({ duration: 0 });
	});
});
