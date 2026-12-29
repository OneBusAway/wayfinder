import { expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { Itinerary } from '$lib/types';
import ItineraryDetails from '../ItineraryDetails.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

test('ends with when and where the rider arrives', () => {
	const itinerary = {
		duration: 600,
		startTime: Date.UTC(2026, 0, 15, 20, 30),
		endTime: Date.UTC(2026, 0, 15, 20, 47),
		legs: [{ mode: 'WALK', distance: 400, duration: 600, to: { name: 'Destination' } }]
	} as Itinerary;
	render(ItineraryDetails, {
		itinerary,
		expandedSteps: {},
		toggleSteps: vi.fn(),
		destination: 'Home'
	});

	const rows = screen.getAllByRole('listitem');
	expect(rows).toHaveLength(2);
	expect(rows[1]).toHaveTextContent(/:47 [AP]M\s*Home/);
});
