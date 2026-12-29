import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SheetDrag, type SheetSnap } from '../sheetDrag.svelte';

const HEIGHTS = { peek: 100, half: 400, full: 800 };

let snap: SheetSnap;
let canSwipe: boolean;
let drag: SheetDrag;
let list: HTMLElement;
let row: HTMLElement;
let action: { destroy: () => void };

function touch(
	type: string,
	target: Element,
	x: number,
	y: number,
	at: number,
	fingers = type === 'touchend' ? 0 : 1
) {
	const event = new Event(type, { bubbles: true, cancelable: true });
	const touches = Array.from({ length: fingers }, (_, identifier) => ({
		identifier,
		clientX: x,
		clientY: y
	}));
	Object.defineProperties(event, { touches: { value: touches }, timeStamp: { value: at } });
	target.dispatchEvent(event);
	return event;
}

/** A finger going through these heights on the screen, 16ms apart, then resting. */
function swipe(ys: number[], { x = 200, rest = 0, target = row as Element } = {}) {
	touch('touchstart', target, 200, ys[0], 0);
	const moves = ys.slice(1).map((y, index) => touch('touchmove', target, x, y, (index + 1) * 16));
	touch('touchend', target, x, ys.at(-1)!, ys.length * 16 + rest);
	return moves;
}

beforeEach(() => {
	vi.stubGlobal('innerWidth', 390);
	snap = 'half';
	canSwipe = true;
	drag = new SheetDrag({
		heights: () => HEIGHTS,
		getSnap: () => snap,
		setSnap: (next) => (snap = next),
		minHeight: 80,
		canSwipe: () => canSwipe
	});
	document.body.innerHTML = '<div id="sheet"><div id="list"><button>Row</button></div></div>';
	list = document.querySelector('#list')!;
	row = document.querySelector('button')!;
	action = drag.swipe(document.querySelector('#sheet')!);
});

afterEach(() => {
	action.destroy();
	vi.unstubAllGlobals();
	document.body.innerHTML = '';
});

describe('swiping the content of a sheet', () => {
	test('moves the sheet instead of scrolling, even from a button', () => {
		const moves = swipe([600, 580, 480, 340], { rest: 200 });
		expect(moves.every((move) => move.defaultPrevented)).toBe(true);
		expect(snap).toBe('full');
		expect(drag.isDragging).toBe(false);
	});

	test('a short flick is enough, either way', () => {
		swipe([600, 590, 575, 560]);
		expect(snap).toBe('full');
		snap = 'half';
		swipe([600, 610, 625, 640]);
		expect(snap).toBe('peek');
	});

	test('a flick counts in one move, and though the lift is reported late', () => {
		swipe([600, 550], { rest: 45 });
		expect(snap).toBe('full');
	});

	test('a flick counts in one move after the finger has paused', () => {
		touch('touchstart', row, 200, 600, 0);
		touch('touchmove', row, 200, 550, 200);
		touch('touchend', row, 200, 550, 210);
		expect(snap).toBe('full');
	});

	test('a short swipe that comes to rest goes back', () => {
		swipe([600, 590, 575, 560], { rest: 200 });
		expect(snap).toBe('half');
	});

	test('a tap leaves it alone', () => {
		// Safari doesn't click after a move that was prevented.
		expect(swipe([600, 599, 597]).some((move) => move.defaultPrevented)).toBe(false);
		expect(snap).toBe('half');
	});

	test('a full sheet scrolls up, and shrinks when pulled down from the top', () => {
		snap = 'full';
		expect(swipe([600, 580, 500]).some((move) => move.defaultPrevented)).toBe(false);
		expect(snap).toBe('full');
		swipe([300, 310, 330, 350]);
		expect(snap).toBe('half');
	});

	test('a move that goes nowhere is not claimed before a full sheet scrolls', () => {
		snap = 'full';
		expect(swipe([600, 600, 580, 500]).some((move) => move.defaultPrevented)).toBe(false);
	});

	test('a full sheet scrolls though the finger dips first', () => {
		snap = 'full';
		const moves = swipe([600, 602, 595, 560, 500]);
		expect(moves.some((move) => move.defaultPrevented)).toBe(false);
		expect(snap).toBe('full');
	});

	test('a list that is scrolled goes on scrolling', () => {
		snap = 'full';
		list.scrollTop = 50;
		expect(swipe([300, 320, 400]).some((move) => move.defaultPrevented)).toBe(false);
		expect(snap).toBe('full');
	});

	test('a sideways swipe is not for the sheet', () => {
		expect(swipe([600, 595, 590], { x: 260 })[0].defaultPrevented).toBe(false);
		expect(snap).toBe('half');
	});

	test('ends even if a refresh takes away what the finger is on', () => {
		touch('touchstart', row, 200, 600, 0);
		touch('touchmove', row, 200, 590, 16);
		touch('touchmove', row, 200, 560, 32);
		expect(drag.isDragging).toBe(true);
		row.remove();
		touch('touchend', row, 200, 560, 40);
		expect(drag.isDragging).toBe(false);
	});

	test('goes on following the finger after such a refresh', () => {
		touch('touchstart', row, 200, 600, 0);
		touch('touchmove', row, 200, 590, 16);
		row.remove();
		expect(touch('touchmove', row, 200, 340, 32).defaultPrevented).toBe(true);
		expect(drag.height).toBe(660);
		touch('touchend', row, 200, 340, 300);
		expect(snap).toBe('full');
	});

	test('a finger that rolls as it lifts is not a flick', () => {
		touch('touchstart', row, 200, 600, 0);
		touch('touchmove', row, 200, 590, 16);
		touch('touchmove', row, 200, 560, 100);
		touch('touchmove', row, 200, 559, 500);
		touch('touchmove', row, 200, 556, 504);
		touch('touchend', row, 200, 556, 506);
		expect(snap).toBe('half');
	});

	test('a swipe that starts a pixel sideways still moves it', () => {
		touch('touchstart', row, 200, 600, 0);
		expect(touch('touchmove', row, 201, 600, 16).defaultPrevented).toBe(false);
		touch('touchmove', row, 201, 590, 32);
		expect(drag.isDragging).toBe(true);
	});

	test('a swipe on a zoomed page is left to move the page', () => {
		vi.stubGlobal('visualViewport', { scale: 2 });
		expect(swipe([600, 580, 480]).some((move) => move.defaultPrevented)).toBe(false);
		expect(snap).toBe('half');
	});

	test('a second finger on the handle does not take the sheet from the first', () => {
		touch('touchstart', row, 200, 600, 0);
		touch('touchmove', row, 200, 590, 16);
		touch('touchmove', row, 200, 560, 32);
		const press = { target: row.parentElement, currentTarget: list, clientY: 300, timeStamp: 40 };
		drag.onpointerdown(press as unknown as PointerEvent & { currentTarget: HTMLElement });
		drag.onpointermove({ ...press, clientY: 200 } as unknown as PointerEvent);
		expect(drag.height).toBe(440);
		drag.onpointerup(press as unknown as PointerEvent);
		expect(drag.isDragging).toBe(true);
	});

	test('a second finger lifting off the same row does not end the swipe', () => {
		touch('touchstart', row, 200, 600, 0);
		touch('touchmove', row, 200, 560, 16);
		touch('touchstart', row, 200, 560, 24, 2);
		touch('touchend', row, 200, 560, 32, 1);
		expect(drag.isDragging).toBe(true);
		touch('touchmove', row, 200, 340, 300);
		touch('touchend', row, 200, 340, 500);
		expect(drag.isDragging).toBe(false);
		expect(snap).toBe('full');
	});

	test('a pinch is left to zoom the page', () => {
		touch('touchstart', row, 200, 600, 0);
		touch('touchstart', row, 200, 600, 8, 2);
		expect(touch('touchmove', row, 200, 560, 16, 2).defaultPrevented).toBe(false);
		expect(drag.isDragging).toBe(false);
	});

	test('goes back when the phone takes the swipe for itself', () => {
		touch('touchstart', row, 200, 600, 0);
		touch('touchmove', row, 200, 590, 16);
		touch('touchmove', row, 200, 560, 32);
		touch('touchcancel', row, 200, 560, 40);
		expect(drag.isDragging).toBe(false);
		expect(snap).toBe('half');
	});

	test('a sheet closed mid-swipe leaves the snap point to the next one', () => {
		touch('touchstart', row, 200, 600, 0);
		touch('touchmove', row, 200, 590, 16);
		touch('touchmove', row, 200, 560, 32);
		action.destroy();
		touch('touchend', row, 200, 560, 40);
		expect(snap).toBe('half');
	});

	test('does nothing where the panel is beside the map, or not a sheet', () => {
		canSwipe = false;
		swipe([600, 580, 400]);
		expect(snap).toBe('half');
		canSwipe = true;
		vi.stubGlobal('innerWidth', 1024);
		swipe([600, 580, 400]);
		expect(snap).toBe('half');
	});
});
