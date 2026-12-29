import { afterEach, expect, test, vi } from 'vitest';
import { randomUUID } from '../randomUUID';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => vi.unstubAllGlobals());

test('makes a v4 UUID', () => {
	expect(randomUUID()).toMatch(V4);
});

test('makes one over plain HTTP too, where crypto.randomUUID is missing', () => {
	const { crypto } = globalThis;
	vi.stubGlobal('crypto', {
		getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => crypto.getRandomValues(bytes)
	});
	expect(randomUUID()).toMatch(V4);
	expect(randomUUID()).not.toBe(randomUUID());
});
