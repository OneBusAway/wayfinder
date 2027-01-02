import { beforeEach, expect, it, vi } from 'vitest';
import { watchMapGestures } from '../mapGesture';

let element: HTMLElement;
let button: HTMLElement;
let isIgnored: boolean;
const onMove = vi.fn();

const pointer = (type: string, clientX: number, buttons = 1) =>
	new MouseEvent(type, { clientX, buttons, bubbles: true });

beforeEach(() => {
	onMove.mockReset();
	isIgnored = false;
	element = document.createElement('div');
	button = element.appendChild(document.createElement('button'));
	watchMapGestures(element, onMove, () => isIgnored);
});

it.each([
	['the wheel', () => element.dispatchEvent(new WheelEvent('wheel'))],
	['a double click', () => element.dispatchEvent(new MouseEvent('dblclick'))],
	['a zoom button', () => button.click()],
	['an arrow key', () => element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }))],
	['the plus key', () => element.dispatchEvent(new KeyboardEvent('keydown', { key: '+' }))]
])('hears of %s, unless the map ignores it', (_name, gesture) => {
	isIgnored = true;
	gesture();
	expect(onMove).not.toHaveBeenCalled();

	isIgnored = false;
	gesture();
	expect(onMove).toHaveBeenCalledTimes(1);
});

it('tells a drag from a click that slips', () => {
	element.dispatchEvent(pointer('pointerdown', 10));
	element.dispatchEvent(pointer('pointermove', 12));
	expect(onMove).not.toHaveBeenCalled();
	element.dispatchEvent(pointer('pointermove', 20));
	expect(onMove).toHaveBeenCalledTimes(1);
});

it('takes no drag for a move that the map ignored the start of', () => {
	isIgnored = true;
	element.dispatchEvent(pointer('pointerdown', 10));
	isIgnored = false;
	element.dispatchEvent(pointer('pointermove', 40));
	expect(onMove).not.toHaveBeenCalled();
});

it.each([
	[
		'a pointer that only crosses the map',
		() => element.dispatchEvent(pointer('pointermove', 9, 0))
	],
	['a click on the map', () => element.click()],
	['the Tab key', () => element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }))]
])('takes no notice of %s', (_name, gesture) => {
	gesture();
	expect(onMove).not.toHaveBeenCalled();
});

it('stops listening', () => {
	const other = document.createElement('div');
	watchMapGestures(other, onMove)();
	other.dispatchEvent(new WheelEvent('wheel'));
	expect(onMove).not.toHaveBeenCalled();
});
