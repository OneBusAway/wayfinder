import { describe, it, expect, vi } from 'vitest';

vi.mock('$env/dynamic/public', () => ({
	env: { PUBLIC_COLOR_VEHICLE_HIGHLIGHT: '#FF0000' }
}));

import { createVehicleIconSvg } from '$lib/MapHelpers/vehicleIcon';

describe('createVehicleIconSvg with a configured highlight color', () => {
	it('pulses in PUBLIC_COLOR_VEHICLE_HIGHLIGHT', () => {
		const svg = createVehicleIconSvg({ color: '#007BFF', emphasis: 'selected' }, false);
		expect(svg).toContain('data-part="pulse" r="25" fill="#FF0000"');
	});
});
