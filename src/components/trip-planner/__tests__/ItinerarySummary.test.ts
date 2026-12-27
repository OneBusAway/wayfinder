import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { ItineraryLeg } from '$lib/types';
import ItinerarySummary from '../ItinerarySummary.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const startTime = Date.UTC(2026, 0, 15, 20, 26);

function renderSummary(...legs: Partial<ItineraryLeg>[]) {
	const { container } = render(ItinerarySummary, {
		itinerary: {
			startTime,
			endTime: startTime + 29 * 60_000,
			duration: 29 * 60,
			legs: legs.map((leg) => ({ distance: 100, duration: 60, mode: 'BUS', ...leg }))
		}
	});
	return container.textContent!.replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ');
}
const badges = () => screen.queryAllByTestId('route-badge').map((el) => el.textContent!.trim());

describe('ItinerarySummary', () => {
	test('gives when it runs, what it takes, how much is on foot, and how long it is', () => {
		const text = renderSummary(
			{ mode: 'WALK', duration: 700 },
			{ routeShortName: 'C Line' },
			{ routeShortName: '40' },
			{ mode: 'WALK', duration: 80 }
		);
		expect(text).toMatch(/\d+:26 [AP]M to \d+:55 [AP]M/);
		expect(text).toContain('13 min walk');
		expect(text).toContain('29 min');
		expect(badges()).toEqual(['C Line', '40']);
	});

	test('leaves out the walk when there is none', () => {
		expect(renderSummary({ routeShortName: '40' })).not.toContain('walk');
	});

	test('has no badge for a trip on foot', () => {
		expect(renderSummary({ mode: 'WALK', duration: 600 })).toContain('10 min walk');
		expect(badges()).toEqual([]);
	});

	test.each([
		['TROLLEYBUS', 'bus'],
		['MONORAIL', 'train-subway'],
		['GONDOLA', 'cable-car'],
		['FERRY', 'ferry'],
		['HOVERCRAFT', 'route']
	])('stands an icon in for the name of a %s route that has only a long one', (mode, icon) => {
		renderSummary({ mode, routeLongName: 'Seattle - Bainbridge Island' });
		const badge = screen.getByTestId('route-badge');
		expect(badge).toHaveTextContent('Seattle - Bainbridge Island');
		expect(badge.querySelector('svg')).toHaveAttribute('data-icon', icon);
	});
});
