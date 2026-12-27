import { afterEach, expect, test, vi } from 'vitest';
import { clearOfPanel } from '../clearOfPanel';

afterEach(() => {
	vi.unstubAllGlobals();
	document.documentElement.classList.remove('rtl');
});

test('lifts a place above the sheet on a phone', () => {
	vi.stubGlobal('innerWidth', 390);
	expect(clearOfPanel()).toEqual({ offsetY: 0.25 });
});

test('centers a place in the map beside the panel on a wide screen', () => {
	vi.stubGlobal('innerWidth', 1000);
	expect(clearOfPanel()).toEqual({ offsetX: 0.2 });
});

test('moves it the other way when the panel is on the right', () => {
	vi.stubGlobal('innerWidth', 1000);
	document.documentElement.classList.add('rtl');
	expect(clearOfPanel()).toEqual({ offsetX: -0.2 });
});
