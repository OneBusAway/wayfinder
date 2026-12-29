import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import VehicleCard from '../VehicleCard.svelte';

const NOW = new Date('2026-10-20T12:00:00Z').getTime();

const bus = {
	nextDestination: 'Othello Station',
	lastUpdateTime: NOW - 12_000,
	predicted: true,
	routeShortName: '36',
	color: '#81c784',
	routeType: 3,
	scheduleDeviation: 0,
	nextStopName: 'Beacon Hill'
};
/** The same bus on its way to the stop the rider has open. */
const arrival = {
	arrivalTime: NOW + 61_000,
	scheduledArrivalTime: NOW + 61_000 - 2 * 60_000
};

const renderCard = (props = {}) => render(VehicleCard, { props: { ...bus, ...props } });

describe('VehicleCard', () => {
	beforeEach(() => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		vi.setSystemTime(NOW);
	});
	afterEach(() => vi.useRealTimers());

	test('names the route in the color its line has on the map', () => {
		renderCard();
		expect(screen.getByText('36').closest('[style]')).toHaveStyle({ backgroundColor: '#81c784' });
		expect(screen.getByRole('heading', { name: 'Othello Station' })).toBeInTheDocument();
	});

	test('writes out a route name too long for the badge', () => {
		renderCard({ routeShortName: 'Swift Blue' });
		expect(screen.getByText('Swift Blue', { selector: 'p' })).toBeInTheDocument();
	});

	test('says how far off and how late it is for the open stop', () => {
		renderCard(arrival);
		expect(screen.getByText('vehicle.minutes_away')).toBeInTheDocument();
		expect(screen.getByText('vehicle.min_late')).toBeInTheDocument();
		expect(screen.queryByText('Beacon Hill')).not.toBeInTheDocument();
	});

	test('says it is arriving within the last minute', () => {
		renderCard({ ...arrival, arrivalTime: NOW + 20_000 });
		expect(screen.getByText('vehicle.arriving_now')).toBeInTheDocument();
	});

	test('with no stop open, gives the next stop instead', () => {
		renderCard();
		expect(screen.getByText('Beacon Hill')).toBeInTheDocument();
		expect(screen.getByText('vehicle.on_time')).toBeInTheDocument();
	});

	test('says how fresh its position is, and keeps counting', async () => {
		renderCard();
		expect(screen.getByText('12 time.secs time.ago')).toBeInTheDocument();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(screen.getByText('22 time.secs time.ago')).toBeInTheDocument();
	});

	test('once it goes quiet, says when it was last seen and drops its status', async () => {
		renderCard(arrival);
		await vi.advanceTimersByTimeAsync(3 * 60_000);
		expect(screen.getByText('vehicle.last_seen')).toBeInTheDocument();
		expect(screen.queryByText('vehicle.min_late')).not.toBeInTheDocument();
	});

	test('says when the position only comes from the schedule', () => {
		renderCard({ predicted: false });
		expect(screen.getByText('vehicle.scheduled')).toBeInTheDocument();
		expect(screen.queryByText('vehicle.on_time')).not.toBeInTheDocument();
	});

	test('closes from its own button', async () => {
		const onClose = vi.fn();
		renderCard({ onClose });
		await userEvent.click(screen.getByRole('button', { name: 'sheet.close' }));
		expect(onClose).toHaveBeenCalledOnce();
	});

	test('stops the clock when unmounted', () => {
		const { unmount } = renderCard();
		const running = vi.getTimerCount();
		unmount();
		expect(vi.getTimerCount()).toBe(running - 1);
	});
});
