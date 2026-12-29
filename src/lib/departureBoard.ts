import { msToPlainDateTime } from '$lib/dateTimeFormat.js';
import type { RouteSchedule, ScheduleTableStopTime } from '$lib/scheduleForStop';

/** A departure in minutes since its service day's midnight. After the next midnight it counts on. */
export interface Departure extends Pick<ScheduleTableStopTime, 'destination' | 'isShortLine'> {
	minute: number;
}

export type DayPartName = 'morning' | 'afternoon' | 'evening' | 'night';

export interface DayPart {
	name: DayPartName;
	departures: Departure[];
	frequency: Frequency;
	/** One line of departures for each hour that has any. */
	hours: { hour: number; departures: Departure[] }[];
}

/** How often departures come: a steady gap, a range of gaps, or too few to say. */
export type Frequency =
	| { kind: 'count'; count: number }
	| { kind: 'steady'; minutes: number }
	| { kind: 'range'; min: number; max: number };

const PARTS: { name: DayPartName; from: number; to: number }[] = [
	{ name: 'morning', from: 0, to: 12 },
	{ name: 'afternoon', from: 12, to: 17 },
	{ name: 'evening', from: 17, to: 21 },
	{ name: 'night', from: 21, to: Infinity }
];

/** Fewer departures than this have no pattern worth describing. */
const MIN_DEPARTURES_FOR_FREQUENCY = 3;
/** Gaps this close together read as one steady gap. */
const STEADY_SPREAD_MINUTES = 4;
/** A longer wait than this is a break in service, not a gap between departures. */
const MAX_GAP_MINUTES = 2 * 60;
/** Fewer gaps than this, once the breaks are left out, have no pattern either. */
const MIN_GAPS_FOR_FREQUENCY = 2;

/** Before this hour, buses that left on the previous service day may still be running. */
const PREVIOUS_SERVICE_ENDS_AT_MINUTE = 4 * 60;
const MINUTES_PER_DAY = 24 * 60;

/** A route direction's departures for the day, soonest first. */
export function departuresOf(schedule: RouteSchedule): Departure[] {
	return Object.entries(schedule.stopTimes)
		.flatMap(([hour, times]) =>
			times.map(({ arrivalMinute, destination, isShortLine }) => ({
				minute: Number(hour) * 60 + arrivalMinute,
				destination,
				isShortLine
			}))
		)
		.sort((a, b) => a.minute - b.minute);
}

/** Splits a day's departures, soonest first, into the four parts riders think of a day in. */
export function dayParts(departures: Departure[]): DayPart[] {
	return PARTS.map(({ name, from, to }) => {
		const mine = departures.filter(({ minute }) => minute >= from * 60 && minute < to * 60);
		const following = departures.find(({ minute }) => minute >= to * 60);
		return {
			name,
			departures: mine,
			// The wait after a part's last departure is for the first of the next part.
			frequency: frequencyOf(mine, following),
			hours: byHour(mine)
		};
	});
}

function byHour(departures: Departure[]): DayPart['hours'] {
	const hours: DayPart['hours'] = [];
	for (const departure of departures) {
		const hour = Math.floor(departure.minute / 60);
		const current = hours.at(-1);
		if (current?.hour === hour) current.departures.push(departure);
		else hours.push({ hour, departures: [departure] });
	}
	return hours;
}

function frequencyOf(departures: Departure[], following?: Departure): Frequency {
	const count = departures.length;
	if (count < MIN_DEPARTURES_FOR_FREQUENCY) return { kind: 'count', count };

	const gaps = [...departures.slice(1), ...(following ? [following] : [])]
		.map(({ minute }, index) => minute - departures[index].minute)
		// Two at the same minute aren't a wait, and nobody waits out a break in service.
		.filter((gap) => gap > 0 && gap <= MAX_GAP_MINUTES)
		.sort((a, b) => a - b);
	if (gaps.length < MIN_GAPS_FOR_FREQUENCY) return { kind: 'count', count };

	// One odd gap shouldn't describe the whole part, so leave out the extremes.
	const min = gaps[Math.floor((gaps.length - 1) * 0.1)];
	const max = gaps[Math.ceil((gaps.length - 1) * 0.9)];
	return max - min <= STEADY_SPREAD_MINUTES
		? { kind: 'steady', minutes: gaps[Math.floor(gaps.length / 2)] }
		: { kind: 'range', min, max };
}

/**
 * The time now in minutes since `serviceDay`'s midnight, to compare departures with.
 * Null when that says nothing about the day's departures: the day hasn't begun, or
 * it's so early that what comes next still belongs to the day before.
 */
export function minutesIntoServiceDay(
	serviceDay: string,
	now: number,
	timeZone?: string
): number | null {
	const local = msToPlainDateTime(now, timeZone);
	const days = Temporal.PlainDate.from(serviceDay).until(local.toPlainDate()).days;
	const minute = days * MINUTES_PER_DAY + local.hour * 60 + local.minute;
	return minute >= PREVIOUS_SERVICE_ENDS_AT_MINUTE ? minute : null;
}
