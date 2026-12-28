import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import StopRow from '../StopRow.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const MIN = 60_000;
const stop = { id: '1_575', name: '3rd Ave & Pike St', code: '575', direction: 'NW' };

function answerWith(arrival: Record<string, unknown>) {
	const arrivals = [
		{
			tripId: 't',
			serviceDate: 1,
			stopSequence: 2,
			totalStopsInTrip: 9,
			routeShortName: '40',
			...arrival
		}
	];
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => ({
			ok: true,
			json: async () => ({
				data: {
					entry: { arrivalsAndDepartures: arrivals },
					references: {
						stops: [{ id: '1_575', routeIds: ['1_40', '1_5'] }],
						routes: [
							{ id: '1_40', shortName: '40', type: 3 },
							{ id: '1_5', shortName: '5', type: 3 },
							{ id: '1_99', shortName: '99', type: 3 }
						]
					}
				}
			})
		}))
	);
}

let isOnScreen = true;

beforeEach(() => {
	isOnScreen = true;
	vi.stubGlobal(
		'IntersectionObserver',
		class {
			constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {}
			observe() {
				this.callback([{ isIntersecting: isOnScreen }]);
			}
			disconnect = vi.fn();
		}
	);
	vi.spyOn(console, 'warn').mockReturnValue(undefined);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

test('shows the next arrival with how late it is, and that it is live', async () => {
	const scheduled = Date.now() + 5 * MIN;
	answerWith({
		predicted: true,
		scheduledArrivalTime: scheduled,
		predictedArrivalTime: scheduled + 3 * MIN
	});
	render(StopRow, { props: { stop, distance: '300 ft', onclick: vi.fn() } });
	const next = within(await screen.findByTestId('next-arrival'));
	expect(next.getByText('8 min')).toBeInTheDocument();
	expect(next.getByText('3 min late')).toHaveClass('text-late');
	expect(next.getByText('Route 40')).toBeInTheDocument();
	expect(next.getByRole('img', { name: 'Live' })).toBeInTheDocument();
	expect(screen.getByText(/Stop 575, northwestbound, 300 ft/)).toBeInTheDocument();
});

test('does not call a trip that runs every so often late', async () => {
	const scheduled = Date.now() + 5 * MIN;
	answerWith({
		predicted: true,
		scheduledArrivalTime: scheduled,
		predictedArrivalTime: scheduled + 3 * MIN,
		frequency: { headway: 600 }
	});
	render(StopRow, { props: { stop, onclick: vi.fn() } });
	const next = await screen.findByTestId('next-arrival');
	expect(next.querySelector('.text-late')).toBeNull();
	expect(within(next).queryByText(/late/)).not.toBeInTheDocument();
});

test('every language can say a time is only scheduled', () => {
	const locales = import.meta.glob<{ status: { scheduled?: string } }>('/src/locales/*.json', {
		eager: true,
		import: 'default'
	});
	expect(Object.keys(locales).length).toBeGreaterThan(20);
	for (const { status } of Object.values(locales)) expect(status.scheduled).toBeTruthy();
});

test('says when it only knows the schedule', async () => {
	answerWith({ predicted: false, scheduledArrivalTime: Date.now() + 5 * MIN });
	render(StopRow, { props: { stop, onclick: vi.fn() } });
	const next = within(await screen.findByTestId('next-arrival'));
	expect(next.getByRole('img', { name: 'scheduled' })).toBeInTheDocument();
	expect(next.queryByRole('img', { name: 'Live' })).not.toBeInTheDocument();
});

test('finds the routes of a saved stop with its arrivals', async () => {
	answerWith({ predicted: false, scheduledArrivalTime: Date.now() + 5 * MIN });
	render(StopRow, { props: { stop, onclick: vi.fn() } });
	const badges = await screen.findAllByTestId('route-badge');
	expect(badges.map((badge) => badge.textContent)).toEqual(['5', '40']);
});

test('still opens the stop when its arrivals cannot be loaded', async () => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => ({ ok: false, status: 500 }))
	);
	const onclick = vi.fn();
	render(StopRow, { props: { stop, onclick } });
	await userEvent.click(screen.getByRole('button', { name: /3rd Ave & Pike St/ }));
	expect(onclick).toHaveBeenCalledWith(stop);
	expect(screen.queryByTestId('next-arrival')).not.toBeInTheDocument();
});

test('waits for a slow answer instead of asking again', async () => {
	// Let the last test's turn in the queue end on the real clock.
	await new Promise((resolve) => setTimeout(resolve, 350));
	vi.useFakeTimers();
	const signals: AbortSignal[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn((_url: string, { signal }: { signal: AbortSignal }) => {
			signals.push(signal);
			return new Promise((_, reject) => signal.addEventListener('abort', reject));
		})
	);
	const { unmount } = render(StopRow, { props: { stop, onclick: vi.fn() } });
	await vi.advanceTimersByTimeAsync(2 * MIN);
	expect(signals.map(({ aborted }) => aborted)).toEqual([false]);
	unmount();
});

test('catches up as soon as the rider comes back to the page', async () => {
	vi.useFakeTimers({ shouldAdvanceTime: true });
	answerWith({ predicted: false, scheduledArrivalTime: Date.now() + 60 * MIN });
	render(StopRow, { props: { stop, onclick: vi.fn() } });
	await screen.findByTestId('next-arrival');
	const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
	await vi.advanceTimersByTimeAsync(5 * MIN);
	expect(fetch).toHaveBeenCalledTimes(1);
	expect(screen.queryByTestId('next-arrival')).not.toBeInTheDocument();
	hidden.mockReturnValue(false);
	document.dispatchEvent(new Event('visibilitychange'));
	await vi.advanceTimersByTimeAsync(1000);
	expect(fetch).toHaveBeenCalledTimes(2);
	expect(screen.getByTestId('next-arrival')).toBeInTheDocument();
});

test('drops times it can no longer refresh', async () => {
	vi.useFakeTimers({ shouldAdvanceTime: true });
	answerWith({
		predicted: true,
		scheduledArrivalTime: Date.now() + 20 * MIN,
		predictedArrivalTime: Date.now() + 20 * MIN
	});
	render(StopRow, { props: { stop, onclick: vi.fn() } });
	await screen.findByTestId('next-arrival');
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => ({ ok: false, status: 500 }))
	);
	await vi.advanceTimersByTimeAsync(4 * MIN);
	expect(screen.queryByTestId('next-arrival')).not.toBeInTheDocument();
});

test.each([
	['off screen', false, false],
	['waiting for the map', true, true]
])('asks for nothing while it is %s', async (_, onScreen, isWaiting) => {
	isOnScreen = onScreen;
	answerWith({ predicted: false, scheduledArrivalTime: Date.now() + 5 * MIN });
	render(StopRow, { props: { stop, isWaiting, onclick: vi.fn() } });
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(fetch).not.toHaveBeenCalled();
});
