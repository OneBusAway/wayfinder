import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { reportSheetInset } from '$lib/sheetInset';

const inset = () => document.documentElement.style.getPropertyValue('--sheet-inset');

function sheet(height: number) {
	const node = document.createElement('div');
	Object.defineProperty(node, 'offsetHeight', { value: height });
	return node;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	document.documentElement.removeAttribute('style');
});

test('tells the map how much of it a sheet covers, while there is one', () => {
	const first = reportSheetInset(sheet(300));
	expect(inset()).toBe('300px');
	first.destroy();
	vi.runAllTimers();
	expect(inset()).toBe('');
});

test('one sheet replacing another does not clear its height', () => {
	const first = reportSheetInset(sheet(300));
	const second = reportSheetInset(sheet(200));
	expect(inset()).toBe('300px');
	first.destroy();
	vi.runAllTimers();
	expect(inset()).toBe('200px');
	second.destroy();
	vi.runAllTimers();
	expect(inset()).toBe('');
});

test('the map keeps its place while the next sheet is laid out', () => {
	const first = reportSheetInset(sheet(300));
	first.destroy();
	expect(inset()).toBe('300px');
	const second = reportSheetInset(sheet(200));
	vi.runAllTimers();
	expect(inset()).toBe('200px');
	second.destroy();
	vi.runAllTimers();
});
