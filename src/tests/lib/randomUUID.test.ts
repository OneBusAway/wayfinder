import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from '$lib/randomUUID';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('randomUUID', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('returns a v4 UUID', () => {
		expect(randomUUID()).toMatch(V4);
	});

	it('works over plain HTTP, where crypto.randomUUID does not exist', () => {
		const { crypto } = globalThis;
		vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });

		const ids = new Set(Array.from({ length: 50 }, () => randomUUID()));

		expect(ids.size).toBe(50);
		for (const id of ids) expect(id).toMatch(V4);
	});
});
