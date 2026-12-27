import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { get } from 'svelte/store';
import { notifications } from '$stores/notificationStore';
import LocationButton from '../LocationButton.svelte';

vi.mock('$app/environment', () => ({ browser: true }));

describe('LocationButton', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('reports the coordinates when clicked', async () => {
		const user = userEvent.setup();
		const handleLocationObtained = vi.fn();
		vi.spyOn(navigator.geolocation, 'getCurrentPosition').mockImplementation((onSuccess) =>
			onSuccess({ coords: { latitude: 47.6, longitude: -122.3 } } as GeolocationPosition)
		);
		render(LocationButton, { handleLocationObtained });

		await user.click(screen.getByRole('button', { name: 'map.find_my_location' }));

		expect(handleLocationObtained).toHaveBeenCalledWith(47.6, -122.3);
	});

	it('drops a position that arrives after the rider picked a region', async () => {
		const user = userEvent.setup();
		const handleLocationObtained = vi.fn();
		const arrive: PositionCallback[] = [];
		vi.spyOn(navigator.geolocation, 'getCurrentPosition').mockImplementation((onSuccess) => {
			arrive.push(onSuccess);
		});
		render(LocationButton, { handleLocationObtained });
		const button = screen.getByRole('button', { name: 'map.find_my_location' });
		const position = { coords: { latitude: 47.6, longitude: -122.3 } } as GeolocationPosition;

		await user.click(button);
		window.dispatchEvent(new CustomEvent('regionChosen'));
		arrive[0](position);
		expect(handleLocationObtained).not.toHaveBeenCalled();

		await user.click(button);
		arrive[1](position);
		expect(handleLocationObtained).toHaveBeenCalledWith(47.6, -122.3);
	});

	it('says so when the rider cannot be found, instead of raising an alert', async () => {
		const user = userEvent.setup();
		const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
		vi.spyOn(navigator.geolocation, 'getCurrentPosition').mockImplementation((_, onError) =>
			onError?.({ code: 1 } as GeolocationPositionError)
		);
		render(LocationButton, { handleLocationObtained: vi.fn() });

		await user.click(screen.getByRole('button', { name: 'map.find_my_location' }));

		expect(get(notifications)?.message).toBe('map.location_failed');
		expect(alert).not.toHaveBeenCalled();
	});
});
