import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Itinerary, MapProvider, TripPlanResponse } from '$lib/types';
import {
	resetCurrentRegionForTesting,
	setCurrentRegion,
	useCurrentRegion
} from '$lib/pocket/currentRegion.svelte';
import { DEFAULT_TRIP_OPTIONS, tripOptions } from '$stores/tripOptionsStore';
import { clearRegionCookie, SEATTLE, TAMPA } from '../../../tests/lib/pocket/fixtures';
import TripPlanModal from '../TripPlanModal.svelte';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ replaceState: vi.fn() }));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	const { pageData, SEATTLE } = await import('../../../tests/lib/pocket/fixtures');
	const url = new URL('https://example.com/');
	return { page: readable({ data: { pocket: pageData(SEATTLE) }, url }) };
});
vi.mock('$env/dynamic/public', async () => ({
	env: (await import('../../../tests/lib/pocket/fixtures')).POCKET_ENV
}));
vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const place = { lat: 47.6, lng: -122.3 };
const mapProvider = {
	addPinMarker: vi.fn(() => ({})),
	clearAllPolylines: vi.fn(),
	fitToPolylines: vi.fn(async () => true),
	removePinMarker: vi.fn()
} as unknown as MapProvider;

/** Plans a trip that comes back with one from `start` to `end`, and gives its row. */
async function plan(options: Record<string, string> | undefined, start: string, end: string) {
	const itinerary: Itinerary = {
		startTime: Date.parse(start),
		endTime: Date.parse(end),
		duration: 600,
		legs: []
	};
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => ({ ok: true, json: async () => ({ plan: { itineraries: [itinerary] } }) }))
	);
	const { rerender } = render(TripPlanModal, {
		clearTripItineraries: vi.fn(),
		closePane: vi.fn(),
		handleTripPlan: ({ data }: { data: TripPlanResponse }) =>
			rerender({ itineraries: data.plan?.itineraries, tripPlanAttempted: true }),
		itineraries: [],
		mapProvider
	});
	window.dispatchEvent(
		new CustomEvent('loadSharedTrip', {
			detail: { selectedFrom: place, selectedTo: place, fromPlace: 'A', toPlace: 'B', options }
		})
	);
	return screen.findByRole('button', { name: / to .*min$/ });
}
const read = (row: HTMLElement) => row.textContent!.replace(/[\u2068\u2069]/g, '');

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	// Still December 28 in Seattle, but already the 29th in Tampa.
	vi.setSystemTime(new Date('2026-12-28T23:50-08:00'));
	tripOptions.set({ ...DEFAULT_TRIP_OPTIONS });
	clearRegionCookie();
	resetCurrentRegionForTesting();
	useCurrentRegion();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	tripOptions.set({ ...DEFAULT_TRIP_OPTIONS });
});

test('a trip on another day than the one searched for says so, until the next search', async () => {
	const row = await plan(
		{ departureType: 'departAt', departureTime: '23:55', departureDate: '2026-12-28' },
		'2026-12-29T05:43-08:00',
		'2026-12-29T08:05-08:00'
	);
	expect(read(row)).toContain('Tue, Dec 29, 5:43 AM to 8:05 AM');

	// Picked for the next search. These trips are still the last one's.
	tripOptions.setSession('departureDate', '2026-12-29');
	await tick();
	expect(read(row)).toContain('Tue, Dec 29, 5:43 AM to 8:05 AM');
});

test('a trip on the day searched for gives only its times', async () => {
	const row = await plan(
		{ departureType: 'arriveBy', departureTime: '08:30', departureDate: '2026-12-29' },
		'2026-12-29T05:43-08:00',
		'2026-12-29T08:05-08:00'
	);
	expect(read(row)).toMatch(/^\s*5:43 AM to 8:05 AM/);
});

test('leaving now means today where the trip starts, also when that is another region', async () => {
	setCurrentRegion(TAMPA);
	const row = await plan(undefined, '2026-12-29T05:43-08:00', '2026-12-29T08:05-08:00');
	setCurrentRegion(SEATTLE);
	await tick();
	expect(read(row)).toContain('Tue, Dec 29, 5:43 AM to 8:05 AM');
});
