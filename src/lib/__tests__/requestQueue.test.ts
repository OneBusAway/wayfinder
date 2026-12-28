import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchInTurn } from '$lib/requestQueue';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('asks for one thing at a time, even after a failure, and skips what was called off', async () => {
	const asked: string[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => {
			asked.push(url);
			if (url === 'a') throw new Error('offline');
			return url;
		})
	);
	const { signal } = new AbortController();
	const calledOff = new AbortController();
	const failed = expect(fetchInTurn('a', signal)).rejects.toThrow('offline');
	const skipped = expect(fetchInTurn('b', calledOff.signal)).rejects.toThrow();
	const answered = fetchInTurn('c', signal);
	calledOff.abort();

	await vi.advanceTimersByTimeAsync(0);
	expect(asked).toEqual(['a']);
	await vi.runAllTimersAsync();
	await Promise.all([failed, skipped]);
	expect(await answered).toBe('c');
	expect(asked).toEqual(['a', 'c']);
});

it('moves on from one that is never answered', async () => {
	const asked: string[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn((url: string) => {
			asked.push(url);
			return url === 'stuck' ? Promise.race([]) : Promise.resolve(url);
		})
	);
	const { signal } = new AbortController();
	fetchInTurn('stuck', signal);
	const answered = fetchInTurn('next', signal);

	await vi.advanceTimersByTimeAsync(5000);
	expect(asked).toEqual(['stuck']);
	await vi.advanceTimersByTimeAsync(6000);
	expect(await answered).toBe('next');
});
