import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { get } from 'svelte/store';
import { DEFAULT_TRIP_OPTIONS, tripOptions } from '$stores/tripOptionsStore';
import TripOptionsView from '../TripOptionsView.svelte';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const pick = (name: string) => userEvent.click(screen.getByRole('radio', { name }));
const walkLabels = () => screen.getAllByRole('option').map((option) => option.textContent!.trim());

function open(props = {}) {
	return render(TripOptionsView, { wheelchair: false, onWheelchairChange: vi.fn(), ...props });
}

describe('TripOptionsView', () => {
	beforeEach(() => tripOptions.set({ ...DEFAULT_TRIP_OPTIONS }));
	afterEach(() => vi.unstubAllGlobals());

	test('shows what is chosen now', () => {
		tripOptions.set({
			...DEFAULT_TRIP_OPTIONS,
			departureType: 'arriveBy',
			departureTime: '09:30',
			departureDate: '2027-01-02',
			optimize: 'fewestTransfers',
			distanceUnit: 'metric',
			maxWalkDistance: 3000
		});
		open({ wheelchair: true });
		for (const name of ['Arrive By', 'Fewest Transfers', 'Metric (km, m)']) {
			expect(screen.getByRole('radio', { name })).toBeChecked();
		}
		expect(screen.getByLabelText('Departure Time', { selector: 'input' })).toHaveValue('09:30');
		expect(screen.getByLabelText('Departure date')).toHaveValue('2027-01-02');
		expect(screen.getByRole('switch', { name: 'Wheelchair accessible' })).toBeChecked();
		expect(screen.getByRole('combobox', { name: 'Maximum walking distance' })).toHaveValue('3000');
	});

	test('every choice counts as soon as it is made', async () => {
		open();
		expect(screen.queryByLabelText('Departure date')).not.toBeInTheDocument();
		await pick('Depart At');
		expect(get(tripOptions)).toMatchObject({
			departureType: 'departAt',
			departureTime: expect.stringMatching(/^\d\d:\d\d$/),
			departureDate: expect.stringMatching(/^\d{4}-\d\d-\d\d$/)
		});
		await pick('Fewest Transfers');
		expect(get(tripOptions).optimize).toBe('fewestTransfers');
		await pick('Leave Now');
		expect(get(tripOptions)).toMatchObject({
			departureType: 'now',
			departureTime: null,
			departureDate: null
		});
	});

	test("reports the wheelchair switch, which a shared trip's link can also set", async () => {
		const onWheelchairChange = vi.fn();
		open({ wheelchair: true, onWheelchairChange });
		await userEvent.click(screen.getByRole('switch', { name: 'Wheelchair accessible' }));
		expect(onWheelchairChange).toHaveBeenCalledWith(false);
	});

	test('changing the unit moves the walking distance to its nearest in the new one', async () => {
		open();
		await pick('Imperial (mi, ft)');
		expect(walkLabels()).toEqual(['¼ mile', '½ mile', '1 mile', '2 miles', '3 miles']);
		await userEvent.selectOptions(screen.getByRole('combobox'), '3219');
		await pick('Metric (km, m)');
		expect(walkLabels()).toEqual(['400 m', '800 m', '1.5 km', '3 km', '5 km']);
		expect(screen.getByRole('combobox')).toHaveValue('3000');
		expect(get(tripOptions)).toMatchObject({ distanceUnit: 'metric', maxWalkDistance: 3000 });
	});

	test('stores the usual distance the same way in either unit', async () => {
		open();
		await pick('Metric (km, m)');
		expect(screen.getByRole('combobox')).toHaveValue('1500');
		await userEvent.selectOptions(screen.getByRole('combobox'), '5000');
		await userEvent.selectOptions(screen.getByRole('combobox'), '1500');
		expect(get(tripOptions).maxWalkDistance).toBe(DEFAULT_TRIP_OPTIONS.maxWalkDistance);
	});

	test('Reset puts everything back and forgets what was saved', async () => {
		tripOptions.set({
			departureType: 'departAt',
			departureTime: '14:30',
			departureDate: '2027-08-01',
			wheelchair: true,
			optimize: 'fewestTransfers',
			maxWalkDistance: 4828,
			distanceUnit: 'metric'
		});
		const onWheelchairChange = vi.fn();
		vi.mocked(localStorage.removeItem).mockClear();
		open({ wheelchair: true, onWheelchairChange });
		await userEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));

		expect(get(tripOptions)).toEqual({ ...DEFAULT_TRIP_OPTIONS, wheelchair: true });
		expect(onWheelchairChange).toHaveBeenCalledWith(false);
		for (const key of ['optimize', 'maxWalkDistance', 'distanceUnit']) {
			expect(localStorage.removeItem).toHaveBeenCalledWith(`tripOptions_${key}`);
		}
	});
});
