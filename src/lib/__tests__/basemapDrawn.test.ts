import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { drawnOrWaited, mapLibreDrawn, MAX_DRAW_WAIT_MS } from '$lib/MapHelpers/basemapDrawn';

type Listener = (event: { error?: Error }) => void;

function fakeMap() {
	const listeners = new Map<string, Set<Listener>>();
	return {
		on: (type: string, listener: Listener) =>
			listeners.set(type, (listeners.get(type) ?? new Set()).add(listener)),
		off: (type: string, listener: Listener) => listeners.get(type)?.delete(listener),
		fire: (type: string, event = {}) => listeners.get(type)?.forEach((listener) => listener(event))
	};
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('a map is drawn once it has loaded', async () => {
	const map = fakeMap();
	const drawn = mapLibreDrawn(map);
	map.fire('style.load');
	map.fire('load');
	await expect(drawn).resolves.toBeUndefined();
});

test('a style that fails leaves nothing to draw', async () => {
	const map = fakeMap();
	const drawn = mapLibreDrawn(map);
	map.fire('error', { error: new Error('no style') });
	await expect(drawn).rejects.toThrow('no style');
});

test('a tile that fails or is slow does not hold back the rest', async () => {
	const map = fakeMap();
	const drawn = mapLibreDrawn(map);
	map.fire('style.load');
	map.fire('error', { error: new Error('no tile') });
	vi.advanceTimersByTime(MAX_DRAW_WAIT_MS);
	await expect(drawn).resolves.toBeUndefined();
});

test('waits only so long for a map that never says it is drawn', async () => {
	const waited = drawnOrWaited(new Promise<never>((resolve) => void resolve));
	vi.advanceTimersByTime(MAX_DRAW_WAIT_MS);
	await expect(waited).resolves.toBeUndefined();
});

test('does not wait for a map that was removed', async () => {
	const map = fakeMap();
	const drawn = mapLibreDrawn(map);
	map.fire('remove');
	await expect(drawn).resolves.toBeUndefined();
});
