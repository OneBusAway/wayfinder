import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

vi.mock('$app/environment', () => ({ browser: true }));

describe('trip options storage failures', () => {
	beforeEach(() => {
		vi.resetModules();
		vi.mocked(localStorage.getItem).mockReset().mockReturnValue(null);
		vi.mocked(localStorage.setItem).mockReset();
		vi.mocked(localStorage.removeItem).mockReset();
		vi.spyOn(console, 'error').mockImplementation(() => {
			// Expected storage errors should not clutter the test output.
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('loads saved preferences when storage is available', async () => {
		vi.mocked(localStorage.getItem).mockImplementation((key) => {
			const saved: Record<string, string> = {
				tripOptions_wheelchair: 'true',
				tripOptions_optimize: 'fewestTransfers',
				tripOptions_maxWalkDistance: '805',
				tripOptions_distanceUnit: 'metric'
			};
			return saved[key] ?? null;
		});
		const { tripOptions } = await import('../tripOptionsStore.js');
		expect(get(tripOptions)).toMatchObject({
			wheelchair: true,
			optimize: 'fewestTransfers',
			maxWalkDistance: 805,
			distanceUnit: 'metric'
		});
	});

	it('initializes with defaults when reading storage is denied', async () => {
		vi.mocked(localStorage.getItem).mockImplementation(() => {
			throw new DOMException('Storage access denied', 'SecurityError');
		});
		const { tripOptions, DEFAULT_TRIP_OPTIONS } = await import('../tripOptionsStore.js');
		expect(get(tripOptions)).toEqual(DEFAULT_TRIP_OPTIONS);
	});

	it('keeps changes in memory and notifies subscribers when saving fails', async () => {
		const { tripOptions } = await import('../tripOptionsStore.js');
		vi.mocked(localStorage.setItem).mockImplementation(() => {
			throw new DOMException('Storage full', 'QuotaExceededError');
		});
		const subscriber = vi.fn();
		const unsubscribe = tripOptions.subscribe(subscriber);
		try {
			expect(tripOptions.setPersisted('wheelchair', true)).toBe(false);
			expect(get(tripOptions).wheelchair).toBe(true);
			expect(subscriber).toHaveBeenLastCalledWith(expect.objectContaining({ wheelchair: true }));
		} finally {
			unsubscribe();
		}
	});

	it('resets to defaults in memory when removing a saved preference fails', async () => {
		const { tripOptions } = await import('../tripOptionsStore.js');
		tripOptions.setPersisted('optimize', 'fewestTransfers');
		vi.mocked(localStorage.removeItem).mockImplementation(() => {
			throw new DOMException('Storage access denied', 'SecurityError');
		});
		expect(tripOptions.setPersisted('optimize', 'fastest')).toBe(false);
		expect(get(tripOptions).optimize).toBe('fastest');
	});

	it('reports successful saves and default-key removals', async () => {
		const { tripOptions } = await import('../tripOptionsStore.js');
		expect(tripOptions.setPersisted('wheelchair', true)).toBe(true);
		expect(tripOptions.setPersisted('wheelchair', false)).toBe(true);
	});
});
