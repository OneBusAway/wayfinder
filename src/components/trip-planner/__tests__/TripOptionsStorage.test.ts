import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { get } from 'svelte/store';
import TripOptionsModal from '../TripOptionsModal.svelte';
import { tripOptions, DEFAULT_TRIP_OPTIONS } from '$stores/tripOptionsStore';
import { notifications } from '$stores/notificationStore';

vi.mock('$app/environment', () => ({ browser: true }));

describe('trip options persistence feedback', () => {
	beforeEach(() => {
		vi.mocked(localStorage.setItem).mockReset();
		vi.mocked(localStorage.removeItem).mockReset();
		tripOptions.set({ ...DEFAULT_TRIP_OPTIONS });
		notifications.dismiss();
		vi.spyOn(console, 'error').mockImplementation(() => {
			// Storage errors are expected in these scenarios.
		});
	});

	afterEach(() => {
		cleanup();
		notifications.dismiss();
		vi.restoreAllMocks();
	});

	it('closes without a warning when all preferences are saved', async () => {
		const user = userEvent.setup();
		render(TripOptionsModal, { open: true });
		await user.click(screen.getByRole('button', { name: 'trip-planner.done' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(get(notifications)).toBeNull();
	});

	it('warns once and applies every option in memory when a write fails', async () => {
		const user = userEvent.setup();
		vi.mocked(localStorage.setItem).mockImplementation(() => {
			throw new DOMException('Storage full', 'QuotaExceededError');
		});
		const show = vi.spyOn(notifications, 'show');
		render(TripOptionsModal, { open: true });
		await user.click(screen.getByRole('switch', { name: 'trip-planner.wheelchair_accessible' }));
		await user.click(screen.getByText('trip-planner.fewest_transfers'));
		await user.click(screen.getByRole('button', { name: 'trip-planner.done' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		expect(get(tripOptions)).toMatchObject({ wheelchair: true, optimize: 'fewestTransfers' });
		expect(localStorage.setItem).toHaveBeenCalledWith('tripOptions_optimize', 'fewestTransfers');
		expect(localStorage.removeItem).toHaveBeenCalledWith('tripOptions_distanceUnit');
		expect(show).toHaveBeenCalledTimes(1);
		expect(get(notifications)).toMatchObject({
			message: 'trip-planner.options_save_failed',
			variant: 'warning'
		});
	});

	it('warns when resetting a saved preference cannot remove its storage key', async () => {
		const user = userEvent.setup();
		tripOptions.set({ ...DEFAULT_TRIP_OPTIONS, wheelchair: true });
		vi.mocked(localStorage.removeItem).mockImplementation(() => {
			throw new DOMException('Storage access denied', 'SecurityError');
		});
		render(TripOptionsModal, { open: true });
		await user.click(screen.getByRole('switch', { name: 'trip-planner.wheelchair_accessible' }));
		await user.click(screen.getByRole('button', { name: 'trip-planner.done' }));
		expect(get(tripOptions).wheelchair).toBe(false);
		expect(get(notifications)?.variant).toBe('warning');
	});
});
