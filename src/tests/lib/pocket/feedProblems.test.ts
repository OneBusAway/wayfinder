import { describe, expect, it } from 'vitest';
import { problemsAtStop, readProblems, type FeedProblem } from '$lib/pocket/feedProblems';

const NOW = 1_796_076_000_000;
const minutes = (count: number) => NOW + count * 60_000;

const problem = (overrides: Partial<FeedProblem> = {}): FeedProblem => ({
	feed: 'kcm',
	name: 'Metro Transit',
	code: 'live_empty',
	effect: 'scheduled_times',
	text: 'In English.',
	...overrides
});

const arrival = (routeId: string, inMinutes: number, live = false) => ({
	routeId,
	stopSequence: 3,
	predicted: live,
	scheduledArrivalTime: minutes(inMinutes),
	predictedArrivalTime: live ? minutes(inMinutes) : 0
});

const shown = (
	problems: FeedProblem[],
	arrivals: ReturnType<typeof arrival>[] = [],
	routeIds = ['wa-seattle_kcm_100']
) => problemsAtStop(problems, { routeIds, arrivals, now: NOW });

describe('problemsAtStop', () => {
	const noLiveTimes = problem();

	it('says why there are no live times when departures are due', () => {
		expect(shown([noLiveTimes], [arrival('wa-seattle_kcm_100', 10)])).toEqual([noLiveTimes]);
	});

	it('says nothing of live times when none would be expected', () => {
		// Nothing runs, or not soon: an empty feed is as it should be.
		expect(shown([noLiveTimes])).toEqual([]);
		expect(shown([noLiveTimes], [arrival('wa-seattle_kcm_100', 50)])).toEqual([]);
		// Already gone.
		expect(shown([noLiveTimes], [arrival('wa-seattle_kcm_100', -5)])).toEqual([]);
	});

	it('says nothing of live times while any of the feed is live', () => {
		for (const inMinutes of [9, 33]) {
			const live = arrival('wa-seattle_kcm_101', inMinutes, true);
			expect(shown([noLiveTimes], [arrival('wa-seattle_kcm_100', 5), live])).toEqual([]);
		}
	});

	it('expects no live time of a canceled departure', () => {
		const canceled = { ...arrival('wa-seattle_kcm_100', 5), tripStatus: { status: 'CANCELED' } };
		expect(shown([noLiveTimes], [canceled])).toEqual([]);
	});

	it('judges each agency by its own departures', () => {
		const st = problem({ feed: 'st', name: 'Sound Transit' });
		const arrivals = [arrival('wa-seattle_kcm_100', 5, true), arrival('wa-seattle_st_1', 5)];
		const routeIds = ['wa-seattle_kcm_100', 'wa-seattle_st_1'];
		expect(shown([noLiveTimes, st], arrivals, routeIds)).toEqual([st]);
	});

	it('leaves out agencies that do not serve the stop', () => {
		const elsewhere = problem({ feed: 'kc', code: 'schedule_errors', effect: 'old_schedule' });
		expect(shown([elsewhere])).toEqual([]);
	});

	it('shows a schedule problem whether or not anything is due', () => {
		for (const effect of ['old_schedule', 'no_schedule', 'none', 'one_added_later']) {
			const found = problem({ code: 'schedule_errors', effect });
			expect(shown([found])).toEqual([found]);
		}
	});

	it("does not say that departures can't be shown while some are listed", () => {
		const ended = problem({ code: 'schedule_ended', effect: 'no_schedule' });
		const routeIds = ['wa-seattle_kcm_100', 'wa-seattle_st_1'];
		expect(shown([ended], [arrival('wa-seattle_kcm_100', 50)], routeIds)).toEqual([]);
		// Another agency's departures say nothing of this one's.
		expect(shown([ended], [arrival('wa-seattle_st_1', 5)], routeIds)).toEqual([ended]);
	});

	it("judges a picked route's agency by all its departures at the stop", () => {
		const pickedRouteId = 'wa-seattle_kcm_100';
		const ended = problem({ code: 'schedule_ended', effect: 'no_schedule' });
		const st = problem({ feed: 'st', name: 'Sound Transit' });
		const at = (...arrivals: ReturnType<typeof arrival>[]) =>
			problemsAtStop([noLiveTimes, ended, st], {
				routeIds: [pickedRouteId, 'wa-seattle_kcm_101', 'wa-seattle_st_1'],
				pickedRouteId,
				arrivals: [...arrivals, arrival('wa-seattle_st_1', 5)],
				now: NOW
			});

		expect(at(arrival(pickedRouteId, 5))).toEqual([noLiveTimes]);
		// The agency's other route is live, or is all that is listed of it.
		expect(at(arrival(pickedRouteId, 5), arrival('wa-seattle_kcm_101', 9, true))).toEqual([]);
		expect(at(arrival('wa-seattle_kcm_101', 9))).toEqual([]);
		expect(at()).toEqual([ended]);
	});

	it('goes by the routes of the arrivals when the stop does not list its own', () => {
		expect(shown([noLiveTimes], [arrival('wa-seattle_kcm_100', 5)], [])).toEqual([noLiveTimes]);
	});
});

describe('readProblems', () => {
	it('keeps what a rider needs of each problem', () => {
		const body = {
			region: 'wa-seattle',
			problems: [{ ...problem(), with: 'agency', since: '2026-12-28' }]
		};
		expect(readProblems(body)).toEqual([problem()]);
	});

	it('leaves out what it cannot read', () => {
		expect(readProblems({ problems: [null, 'x', { feed: 'kcm' }, problem()] })).toEqual([
			problem()
		]);
		for (const body of [null, undefined, 'x', {}, { problems: {} }]) {
			expect(readProblems(body)).toEqual([]);
		}
	});
});
