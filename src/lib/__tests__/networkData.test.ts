import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadNetwork } from '$lib/network/networkData';

const fetchMock = vi.fn();

beforeEach(() => {
	vi.useFakeTimers();
	fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ network: null }) });
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('keeps a region for a while, then asks for it again', async () => {
	await loadNetwork('kept');
	await loadNetwork('kept');
	expect(fetchMock).toHaveBeenCalledTimes(1);

	vi.advanceTimersByTime(5 * 60_000);
	await loadNetwork('kept');
	expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('asks again after a failure', async () => {
	fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });
	await expect(loadNetwork('failing')).rejects.toThrow('503');
	await loadNetwork('failing');
	expect(fetchMock).toHaveBeenCalledTimes(2);
});
