import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import type { ItineraryLeg } from '$lib/types';
import { legColors } from '../legColors';
import LegDetails from '../LegDetails.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

function renderLeg(overrides: Partial<ItineraryLeg>, props = {}) {
	const leg: ItineraryLeg = {
		distance: 1200,
		duration: 17 * 60,
		mode: 'BUS',
		startTime: Date.UTC(2026, 0, 15, 20, 38),
		to: { name: 'Alaska Junction' },
		...overrides
	};
	const { container } = render(LegDetails, {
		expandedSteps: {},
		index: 0,
		leg,
		toggleSteps: vi.fn(),
		...props
	});
	return container.textContent!.replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ');
}

describe('LegDetails', () => {
	test('says when to board what, toward where, and how long to stay on', () => {
		const text = renderLeg({ headsign: 'West Seattle', routeShortName: 'C Line' });
		expect(text).toMatch(/\d+:38 [AP]M/);
		expect(screen.getByTestId('route-badge')).toHaveTextContent('C Line');
		expect(text).toContain('Toward West Seattle');
		expect(text).toContain('Ride 17 min to Alaska Junction');
	});

	test('writes out a route name too long for the badge', () => {
		renderLeg({ routeLongName: 'Seattle - Bainbridge Island' });
		expect(screen.getByText('Seattle - Bainbridge Island')).not.toHaveClass('sr-only');
	});

	test('says how long and how far to walk, and to where', () => {
		const text = renderLeg({ mode: 'WALK', duration: 700 });
		expect(text).toContain('Walk 12 min to Alaska Junction');
		expect(text).toMatch(/\d (miles|km|m|ft)/);
		expect(screen.queryByTestId('route-badge')).not.toBeInTheDocument();
	});

	test("ends at the rider's own name for the place", () => {
		// OpenTripPlanner calls every end "Destination".
		const text = renderLeg({ mode: 'WALK', to: { name: 'Destination' } }, { destination: 'Home' });
		expect(text).toContain('to Home');
		expect(text).not.toContain('Destination');
	});

	test('gets by without a headsign, a time or an end', () => {
		const text = renderLeg({ routeShortName: '40', startTime: undefined, to: undefined });
		expect(text).toContain('Ride 17 min');
		expect(text).not.toMatch(/Toward|undefined|null|Ride 17 min to/);
	});

	test("draws a ride in its route's color, with its stops on the line", () => {
		renderLeg(
			{ routeShortName: '40', routeColor: '0055AA', intermediateStops: [{ name: 'Pine St' }] },
			{ expandedSteps: { 0: true } }
		);
		const { line, badgeBg } = legColors(
			{ mode: 'BUS', routeColor: '0055AA' } as ItineraryLeg,
			false
		);
		expect(screen.getByTestId('leg-icon')).toHaveStyle({ backgroundColor: `#${badgeBg}` });
		expect(screen.getByTestId('leg-line')).toHaveStyle({ backgroundColor: line });
		expect(screen.getByTestId('leg-stop')).toHaveStyle({ borderColor: line });
	});

	test('draws a walk as a dotted line', () => {
		renderLeg({ mode: 'WALK' });
		expect(screen.getByTestId('leg-line')).toHaveClass('border-dotted');
	});

	test('says to stay on when the vehicle becomes another route', () => {
		const text = renderLeg(
			{ routeShortName: '40' },
			{ isInterline: true, nextLegRouteName: '5 - Shoreline' }
		);
		expect(text).toContain('This trip continues as Route 5 - Shoreline.');
	});
});
