import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);
vi.mock('$lib/pocket/mode', async (original) => ({
	...(await original<typeof import('$lib/pocket/mode')>()),
	pocketModeEnabled: () => true
}));

import StopPane from '../StopPane.svelte';

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const departure = (routeId: string, tripId: string, inMinutes = 10) => {
	const time = Date.now() + inMinutes * 60_000;
	return {
		routeId,
		tripId,
		stopId: 'wa-seattle_p1',
		serviceDate: 0,
		stopSequence: 3,
		totalStopsInTrip: 9,
		routeShortName: tripId,
		tripHeadsign: 'Downtown',
		predicted: false,
		scheduledArrivalTime: time,
		scheduledDepartureTime: time,
		predictedArrivalTime: 0,
		predictedDepartureTime: 0,
		arrivalEnabled: true,
		departureEnabled: true
	};
};

const problem = (feed: string, name: string) => ({
	feed,
	name,
	code: 'live_empty',
	effect: 'scheduled_times',
	text: 'In English.'
});

/** @param emptyWindows - how many times the arrivals come back empty first */
async function open(routeId: string | null, emptyWindows = 0) {
	const calls: string[] = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: string) => {
			calls.push(input.split('?')[0]);
			if (input.startsWith('/api/pocket/problems')) {
				return Response.json({
					problems: [problem('kcm', 'Metro Transit'), problem('st', 'Sound Transit')]
				});
			}
			const arrivalsAndDepartures =
				emptyWindows-- > 0
					? []
					: [departure('wa-seattle_kcm_100', '7'), departure('wa-seattle_st_1', '1')];
			return Response.json({
				currentTime: Date.now(),
				data: {
					entry: { stopId: 'wa-seattle_p1', arrivalsAndDepartures },
					references: { routes: [], situations: [] }
				}
			});
		})
	);
	const { findByTestId } = render(StopPane, {
		stop: {
			id: 'wa-seattle_p1',
			name: 'Pine St',
			lat: 47.6,
			lon: -122.3,
			routeIds: ['wa-seattle_kcm_100', 'wa-seattle_st_1']
		},
		routeId
	} as never);
	const list = await findByTestId('feed-problems');
	return { calls, list };
}

test('says why the arrivals listed are not live, once they are fetched', async () => {
	const { calls, list } = await open(null);
	expect(list.textContent).toContain('Metro Transit');
	expect(list.textContent).toContain('Sound Transit');
	expect(calls.indexOf('/api/pocket/problems')).toBeGreaterThan(
		calls.indexOf('/api/oba/arrivals-and-departures-for-stop/wa-seattle_p1')
	);
});

test('asks once when the arrivals take several fetches to find', async () => {
	const { calls } = await open(null, 3);
	const arrivals = '/api/oba/arrivals-and-departures-for-stop/wa-seattle_p1';
	expect(calls.filter((call) => call === arrivals)).toHaveLength(4);
	expect(calls.filter((call) => call === '/api/pocket/problems')).toHaveLength(1);
	expect(calls.indexOf('/api/pocket/problems')).toBeGreaterThan(calls.lastIndexOf(arrivals));
});

test('speaks only of the picked route', async () => {
	const { list } = await open('wa-seattle_st_1');
	await waitFor(() => expect(list.textContent).toContain('Sound Transit'));
	expect(list.textContent).not.toContain('Metro Transit');
});

test.each(['a refresh', 'Load more'])(
	'finds nothing new in an old answer when %s fails',
	async (what) => {
		// Late in a minute, as minutes away are counted by the clock's.
		vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 20, 0, 55) });
		const failed = async () => new Response(null, { status: 500 });
		const answers: Record<string, () => Promise<Response>> = {
			'/api/pocket/problems': async () =>
				Response.json({ problems: [problem('kcm', 'Metro Transit')] }),
			// Not due yet, so nothing is wrong with having no live time.
			'/api/oba/arrivals-and-departures-for-stop/wa-seattle_p1': async () =>
				Response.json({
					currentTime: Date.now(),
					data: {
						entry: {
							stopId: 'wa-seattle_p1',
							arrivalsAndDepartures: [
								departure('wa-seattle_kcm_100', '7', what === 'Load more' ? 30.7 : 34)
							]
						},
						references: { routes: [], situations: [] }
					}
				})
		};
		const request = vi.fn((input: string) => (answers[input.split('?')[0]] ?? failed)());
		vi.stubGlobal('fetch', request);
		render(StopPane, {
			stop: {
				id: 'wa-seattle_p1',
				name: 'Pine St',
				lat: 47.6,
				lon: -122.3,
				routeIds: ['wa-seattle_kcm_100']
			}
		} as never);
		await vi.advanceTimersByTimeAsync(1_000);
		expect(request.mock.calls.map(([input]) => input)).toContain(
			'/api/pocket/problems?region=wa-seattle'
		);
		expect(screen.queryByTestId('feed-problems')).toBeNull();

		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		answers['/api/oba/arrivals-and-departures-for-stop/wa-seattle_p1'] = failed;
		if (what === 'Load more') {
			// The bus comes within 30 minutes before the next refresh.
			await vi.advanceTimersByTimeAsync(5_000);
			await fireEvent.click(screen.getByRole('button', { name: 'Load more arrivals' }));
			await vi.advanceTimersByTimeAsync(20_000);
		} else {
			await vi.advanceTimersByTimeAsync(10 * 60_000);
		}
		expect(screen.getByRole('alert')).toBeTruthy();
		expect(screen.queryByTestId('feed-problems')).toBeNull();
	}
);
