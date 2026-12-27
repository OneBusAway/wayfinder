import { beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { get } from 'svelte/store';
import { pinnedTrips } from '$stores/pinnedTripsStore';
import { recentTrips } from '$stores/recentTripsStore';
import RecentTripsList from '../RecentTripsList.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const place = (n: number) => ({ lat: 47 + n / 100, lng: -122 - n / 100 });

function addRecent(fromPlace: string, toPlace: string, n: number) {
	recentTrips.addTrip({
		fromPlace,
		toPlace,
		selectedFrom: place(n),
		selectedTo: place(n + 1)
	});
}

const row = (name: RegExp) => screen.getByRole('button', { name });

describe('RecentTripsList', () => {
	beforeEach(() => {
		recentTrips.clearAll();
		pinnedTrips.clearAll();
	});

	test('shows nothing when there is nothing to show', () => {
		render(RecentTripsList, { onSelect: vi.fn() });
		expect(screen.queryByRole('heading')).not.toBeInTheDocument();
		expect(screen.queryByRole('button')).not.toBeInTheDocument();
	});

	test('names a trip by where it goes, then where it starts, and runs it', async () => {
		addRecent('Downtown', 'Ballard', 1);
		const onSelect = vi.fn();
		render(RecentTripsList, { onSelect });

		expect(screen.getByRole('heading', { name: 'Recent Searches' })).toBeInTheDocument();
		await userEvent.click(row(/^Ballard\s+From Downtown/));
		expect(onSelect).toHaveBeenCalledWith(
			expect.objectContaining({ fromPlace: 'Downtown', toPlace: 'Ballard' })
		);
	});

	test('pinning moves a trip to its own list, and unpinning moves it back', async () => {
		addRecent('Downtown', 'Ballard', 1);
		render(RecentTripsList, { onSelect: vi.fn() });
		expect(screen.queryByRole('heading', { name: 'Pinned Trips' })).not.toBeInTheDocument();

		const name = 'Pin trip from Downtown to Ballard';
		await userEvent.click(screen.getByRole('button', { name, pressed: false }));
		expect(screen.getByRole('heading', { name: 'Pinned Trips' })).toBeInTheDocument();
		expect(screen.queryByRole('heading', { name: 'Recent Searches' })).not.toBeInTheDocument();
		expect(screen.getByRole('button', { name, pressed: true })).toHaveFocus();

		await userEvent.click(screen.getByRole('button', { name, pressed: true }));
		expect(get(pinnedTrips)).toEqual([]);
		expect(screen.getByRole('heading', { name: 'Recent Searches' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name, pressed: false })).toHaveFocus();
	});

	test('says so when no more trips can be pinned', async () => {
		for (let n = 0; n < 20; n++) {
			pinnedTrips.togglePin({
				fromPlace: 'A',
				toPlace: `B${n}`,
				fromCoords: place(n + 10),
				toCoords: place(n + 40)
			});
		}
		addRecent('Downtown', 'Ballard', 1);
		render(RecentTripsList, { onSelect: vi.fn() });
		await userEvent.click(
			screen.getByRole('button', { name: 'Pin trip from Downtown to Ballard' })
		);
		expect(screen.getByRole('alert')).toHaveTextContent('You can only pin up to 20 trips.');
	});

	test('removes one trip without running it', async () => {
		addRecent('Downtown', 'Ballard', 1);
		addRecent('Fremont', 'Airport', 5);
		const onSelect = vi.fn();
		render(RecentTripsList, { onSelect });
		await userEvent.click(
			screen.getByRole('button', { name: 'Remove recent trip from Fremont to Airport' })
		);
		expect(screen.queryByText('Airport')).not.toBeInTheDocument();
		expect(screen.getByText('Ballard')).toBeInTheDocument();
		expect(onSelect).not.toHaveBeenCalled();
	});

	describe('Clear All', () => {
		const question = 'Are you sure you want to clear all recent searches?';

		beforeEach(() => {
			addRecent('Downtown', 'Ballard', 1);
			render(RecentTripsList, { onSelect: vi.fn() });
		});

		test('asks first, in the list and not over it', async () => {
			await userEvent.click(screen.getByRole('button', { name: 'Clear All' }));
			expect(screen.getByRole('group', { name: question })).toBeInTheDocument();
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
			expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
			expect(get(recentTrips)).toHaveLength(1);
		});

		test.each([
			['Cancel', () => userEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
			['Escape', () => userEvent.keyboard('{Escape}')]
		])('%s keeps the searches', async (_, cancel) => {
			const onEscape = vi.fn();
			const listener = (event: KeyboardEvent) => {
				if (!event.defaultPrevented) onEscape();
			};
			window.addEventListener('keydown', listener);
			await userEvent.click(screen.getByRole('button', { name: 'Clear All' }));
			onEscape.mockClear();
			await cancel();
			window.removeEventListener('keydown', listener);

			expect(screen.queryByText(question)).not.toBeInTheDocument();
			expect(screen.getByRole('button', { name: 'Clear All' })).toHaveFocus();
			expect(get(recentTrips)).toHaveLength(1);
			// Escape would otherwise close the panel as well.
			expect(onEscape).not.toHaveBeenCalled();
		});

		test('Clear removes them', async () => {
			await userEvent.click(screen.getByRole('button', { name: 'Clear All' }));
			await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
			expect(get(recentTrips)).toEqual([]);
			expect(screen.queryByRole('heading')).not.toBeInTheDocument();
		});
	});
});
