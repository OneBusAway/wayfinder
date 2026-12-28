import { afterEach, expect, test, vi } from 'vitest';
import { clearOfPanel, clearOfPanelPadding } from '../clearOfPanel';

afterEach(() => {
	vi.unstubAllGlobals();
	document.documentElement.removeAttribute('dir');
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
	document.documentElement.dir = 'rtl';
	expect(clearOfPanel()).toEqual({ offsetX: -0.2 });
});

test('fits what it frames above the sheet on a phone', () => {
	vi.stubGlobal('innerWidth', 390);
	vi.stubGlobal('innerHeight', 800);
	expect(clearOfPanelPadding()).toEqual({ top: 48, right: 48, bottom: 448, left: 48 });
});

test('fits what it frames beside the panel on a wide screen', () => {
	vi.stubGlobal('innerWidth', 1000);
	expect(clearOfPanelPadding()).toEqual({ top: 48, right: 48, bottom: 48, left: 448 });
	document.documentElement.dir = 'rtl';
	expect(clearOfPanelPadding()).toEqual({ top: 48, right: 448, bottom: 48, left: 48 });
});
