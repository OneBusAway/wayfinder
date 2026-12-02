import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import LegDetails from '../LegDetails.svelte';
import type { ItineraryLeg, ItineraryStep } from '$lib/types';

// The setup file's i18n mock echoes message ids. These tests read the sentences
// a rider sees, so the component gets the real svelte-i18n with the English strings.
vi.mock('svelte-i18n', async (importOriginal) => {
	const i18n = await importOriginal<typeof import('svelte-i18n')>();
	const { default: en } = await import('../../../locales/en.json');
	i18n.addMessages('en', en);
	i18n.init({ fallbackLocale: 'en', initialLocale: 'en' });
	return i18n;
});

function walkingLeg(steps: ItineraryStep[]): ItineraryLeg {
	return { distance: 420, duration: 300, mode: 'WALK', steps };
}

function renderExpanded(steps: ItineraryStep[]) {
	return render(LegDetails, {
		props: { expandedSteps: { 0: true }, index: 0, leg: walkingLeg(steps), toggleSteps: vi.fn() }
	});
}

describe('LegDetails walking steps', () => {
	test('shows the steps once Show Steps is clicked', async () => {
		const toggleSteps = vi.fn();
		const leg = walkingLeg([
			{
				absoluteDirection: 'SOUTHWEST',
				distance: 60,
				relativeDirection: 'DEPART',
				streetName: 'Pike Place'
			}
		]);
		const { rerender } = render(LegDetails, {
			props: { expandedSteps: {}, index: 0, leg, toggleSteps }
		});
		expect(screen.queryByText('Start on Pike Place')).not.toBeInTheDocument();

		await userEvent.click(screen.getByRole('button', { name: 'Show Steps' }));
		expect(toggleSteps).toHaveBeenCalledWith(0);

		// The itinerary that owns the legs keeps which ones are open.
		await rerender({ expandedSteps: { 0: true } });
		expect(screen.getByRole('button', { name: 'Hide Steps' })).toBeInTheDocument();
		expect(screen.getByText('Start on Pike Place')).toBeInTheDocument();
		expect(screen.getByText('Southwest')).toBeInTheDocument();
	});

	test('writes each step as a sentence with its compass heading', () => {
		renderExpanded([
			{
				absoluteDirection: 'SOUTHWEST',
				distance: 60,
				relativeDirection: 'DEPART',
				streetName: 'Pike Place'
			},
			{
				absoluteDirection: 'NORTHWEST',
				distance: 240,
				relativeDirection: 'HARD_RIGHT',
				streetName: 'Pike Street'
			},
			{ absoluteDirection: 'NORTH', distance: 8, relativeDirection: 'ELEVATOR', streetName: '2' }
		]);

		expect(screen.getByText('Start on Pike Place')).toBeInTheDocument();
		expect(screen.getByText('Southwest')).toBeInTheDocument();
		expect(screen.getByText('Turn sharp right on Pike Street')).toBeInTheDocument();
		expect(screen.getByText('Northwest')).toBeInTheDocument();
		expect(screen.getByText('Take the elevator to 2')).toBeInTheDocument();
		// None of OpenTripPlanner's enum values reach the page.
		expect(
			screen.queryByText(/DEPART|HARD_RIGHT|ELEVATOR|SOUTHWEST|NORTHWEST|NORTH\b/)
		).not.toBeInTheDocument();
	});

	test('leaves out a street name OpenTripPlanner made up', () => {
		renderExpanded([
			// OTP 1.x leaves the first step out of the origin unflagged.
			{ absoluteDirection: 'NORTH', distance: 3, relativeDirection: 'DEPART', streetName: 'path' },
			{
				absoluteDirection: 'EAST',
				bogusName: true,
				distance: 35,
				relativeDirection: 'RIGHT',
				streetName: 'sidewalk'
			}
		]);

		expect(screen.getByText('Start')).toBeInTheDocument();
		expect(screen.getByText('Turn right')).toBeInTheDocument();
		expect(screen.queryByText(/path|sidewalk/)).not.toBeInTheDocument();
	});

	test('shows values it does not recognise as OpenTripPlanner sent them', () => {
		renderExpanded([
			{
				absoluteDirection: 'UP',
				distance: 12,
				relativeDirection: 'TELEPORT',
				streetName: 'Pike Street'
			}
		]);

		expect(screen.getByText('TELEPORT')).toBeInTheDocument();
		expect(screen.getByText('UP')).toBeInTheDocument();
	});
});
