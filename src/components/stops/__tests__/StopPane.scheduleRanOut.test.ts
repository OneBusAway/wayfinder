import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

import StopPane from '../StopPane.svelte';

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 31, 20) });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

function open(scheduleRanOutOn: string | null, seeded = false) {
	const answer = {
		currentTime: Date.now(),
		data: {
			entry: { stopId: 'ca-yuba_1', arrivalsAndDepartures: [], scheduleRanOutOn },
			references: { routes: [], situations: [] }
		}
	};
	const request = vi.fn(async (input: string) =>
		input.startsWith('/api/oba/arrivals') ? Response.json(answer) : Response.json({})
	);
	vi.stubGlobal('fetch', request);
	const { rerender } = render(StopPane, {
		stop: { id: 'ca-yuba_1', name: 'B St', lat: 39.1, lon: -121.6, routeIds: ['ca-yuba_r1'] },
		arrivalsAndDeparturesResponse: seeded ? answer : null
	} as never);
	const fetches = () =>
		request.mock.calls.filter(([input]) => input.startsWith('/api/oba/arrivals')).length;
	return { fetches, rerender };
}

test('says when the schedule ran out, and looks further ahead only when asked', async () => {
	const { fetches } = open('2026-01-30');
	expect(await screen.findByText('The schedule ran out on January 30.')).toBeTruthy();
	expect(fetches()).toBe(1);
	expect(screen.queryByText(/No arrivals/)).toBeNull();
	expect(screen.queryByText('Check the schedule for later service.')).toBeNull();
	// The agency can still add a bus to its live times.
	await fireEvent.click(screen.getByRole('button', { name: 'Load more arrivals' }));
	expect(await screen.findByText('No arrivals found in the next 65 minutes')).toBeTruthy();
	expect(screen.getByText('The schedule ran out on January 30.')).toBeTruthy();
	expect(fetches()).toBe(2);
});

test('says so at once on a page that came with its arrivals', () => {
	open('2025-12-31', true);
	expect(screen.getByText('The schedule ran out on December 31, 2025.')).toBeTruthy();
});

test('goes on saying so when a route is picked', async () => {
	const { rerender } = open('2026-01-30');
	await screen.findByText('The schedule ran out on January 30.');
	await rerender({ routeId: 'ca-yuba_r1' } as never);
	expect(screen.getByText('The schedule ran out on January 30.')).toBeTruthy();
});

test('looks further ahead while the schedule goes on', async () => {
	const { fetches } = open(null);
	await waitFor(() => expect(fetches()).toBeGreaterThan(1));
	expect(await screen.findByRole('button', { name: 'Load more arrivals' })).toBeTruthy();
	expect(screen.queryByText(/ran out/)).toBeNull();
});
