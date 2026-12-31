/**
 * What is wrong with agencies' schedules and real-time feeds, as the relay
 * tells it (`GET /v1/regions/{id}/problems`), and which of it matters at a stop.
 */
import { getArrivalTimes, minutesUntil, type ArrivalTimeFields } from '$lib/arrivalTimes';
import { feedOf } from './ids';

export interface FeedProblem {
	/** The agency's key in the region's bundle, e.g. `kcm`. */
	feed: string;
	/** Who publishes the feed, to name to riders. */
	name: string;
	/** What is wrong. The relay can add codes, so any string. */
	code: string;
	/** What riders see because of it. Any string, as `code`. */
	effect: string;
	/** All of it in English, for a code or an effect this version has no words for. */
	text: string;
}

/** The problems this version words itself: `feed_problems.<code>` in every language. */
const WORDED_CODES: ReadonlySet<string> = new Set([
	'live_empty',
	'live_down',
	'live_outdated',
	'live_no_access',
	'schedule_unreachable',
	'schedule_errors',
	'schedule_ended',
	'our_problem'
]);
/** Likewise what riders see because of one: `feed_problems.<effect>`. */
const WORDED_EFFECTS: ReadonlySet<string> = new Set([
	'scheduled_times',
	'old_schedule',
	'no_schedule'
]);

/** A departure this many minutes away should have a live time by now. */
const LIVE_EXPECTED_WITHIN_MINUTES = 30;

const FIELDS = ['feed', 'name', 'code', 'effect', 'text'] as const;

function isProblem(value: unknown): value is FeedProblem {
	return (
		typeof value === 'object' &&
		value !== null &&
		FIELDS.every((field) => typeof (value as Record<string, unknown>)[field] === 'string')
	);
}

/** The problems in the relay's answer, without any that can't be read. */
export function readProblems(body: unknown): FeedProblem[] {
	const problems = (body as { problems?: unknown } | null | undefined)?.problems;
	if (!Array.isArray(problems)) return [];
	return problems
		.filter(isProblem)
		.map(({ feed, name, code, effect, text }) => ({ feed, name, code, effect, text }));
}

export interface ArrivalNow extends ArrivalTimeFields {
	routeId: string;
	tripStatus?: { status?: string } | null;
}

interface StopNow {
	/** The routes that serve the stop, or the one the rider picked. */
	routeIds: readonly string[];
	arrivals: readonly ArrivalNow[];
	/** In ms. */
	now: number;
}

/**
 * The problems to tell a rider at a stop: those of the agencies that serve it.
 * One that only takes away live times is told where departures are due soon and
 * none listed is live, however far off. A canceled one has no live time to miss.
 * The relay knows no timetable, so to it a feed that is empty because nothing
 * runs at night looks like one that is broken. Nor does it know which bundle is
 * open here: that an agency's departures can't be shown is told only where none
 * are listed, since a newer schedule can be here before the relay hears of it.
 */
export function problemsAtStop(
	problems: readonly FeedProblem[],
	{ routeIds, arrivals, now }: StopNow
): FeedProblem[] {
	const feeds = new Set([...routeIds, ...arrivals.map(({ routeId }) => routeId)].map(feedOf));

	const lacksLiveTimes = (feed: string) => {
		const times = arrivals
			.filter(
				({ routeId, tripStatus }) => feedOf(routeId) === feed && tripStatus?.status !== 'CANCELED'
			)
			.map((arrival) => getArrivalTimes(arrival, now));
		const isDue = times.some(({ displayTime }) => {
			const minutes = minutesUntil(displayTime, now);
			return minutes >= 0 && minutes <= LIVE_EXPECTED_WITHIN_MINUTES;
		});
		return isDue && !times.some(({ isPredicted }) => isPredicted);
	};

	const holdsHere = ({ feed, effect }: FeedProblem) => {
		if (effect === 'scheduled_times') return lacksLiveTimes(feed);
		if (effect === 'no_schedule') return !arrivals.some(({ routeId }) => feedOf(routeId) === feed);
		return true;
	};

	return problems.filter((problem) => feeds.has(problem.feed) && holdsHere(problem));
}

/**
 * The messages that tell a problem in the rider's language, each with a
 * `{name}` for the agency's, or null when only the relay's `text` can.
 */
export function messagesFor({ code, effect }: FeedProblem): string[] | null {
	if (!WORDED_CODES.has(code)) return null;
	if (effect === 'none') return [`feed_problems.${code}`];
	if (!WORDED_EFFECTS.has(effect)) return null;
	return [`feed_problems.${code}`, `feed_problems.${effect}`];
}
