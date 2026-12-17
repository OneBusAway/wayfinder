import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import LocationButton from '../LocationButton.svelte';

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
});
