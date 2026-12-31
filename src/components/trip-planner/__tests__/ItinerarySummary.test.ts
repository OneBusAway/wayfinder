import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { ItineraryLeg } from '$lib/types';
import ItinerarySummary from '../ItinerarySummary.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);
vi.mock('$env/dynamic/public', () => ({ env: { PUBLIC_OBA_TIMEZONE: 'America/Los_Angeles' } }));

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
function whenItRuns(searchDate: string | undefined, start: string, end: string) {
	const { container } = render(ItinerarySummary, {
		itinerary: { startTime: Date.parse(start), endTime: Date.parse(end), duration: 600, legs: [] },
		searchDate
	});
	return container
		.querySelector('p')!
		.textContent!.replace(/[\u2068\u2069]/g, '')
		.trim();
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

	test.each([
		[
			'none on the day searched for',
			['2026-12-28', '2026-12-28T17:43-08:00', '2026-12-28T20:05-08:00'],
			'5:43 PM to 8:05 PM'
		],
		[
			'the next day once, when it starts and ends then',
			['2026-12-28', '2026-12-29T05:43-08:00', '2026-12-29T08:05-08:00'],
			'Tue, Dec 29, 5:43 AM to 8:05 AM'
		],
		[
			'the evening before, for a trip that arrives on the day searched for',
			['2026-12-29', '2026-12-28T23:33-08:00', '2026-12-29T00:30-08:00'],
			'Mon, Dec 28, 11:33 PM to 12:30 AM'
		],
		[
			'the day it ends, when that is past midnight',
			['2026-12-28', '2026-12-28T23:50-08:00', '2026-12-29T00:20-08:00'],
			'11:50 PM to Tue, Dec 29, 12:20 AM'
		],
		[
			'both days, when neither was searched for',
			['2026-12-28', '2026-12-29T23:50-08:00', '2026-12-30T00:20-08:00'],
			'Tue, Dec 29, 11:50 PM to Wed, Dec 30, 12:20 AM'
		]
	] as [string, [string, string, string], string][])('gives %s', (_, trip, expected) => {
		expect(whenItRuns(...trip)).toBe(expected);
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
