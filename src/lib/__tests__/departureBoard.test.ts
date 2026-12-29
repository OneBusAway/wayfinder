import { describe, expect, it } from 'vitest';
import { dayParts, departuresOf, minutesIntoServiceDay } from '$lib/departureBoard';

const at = (...minutes: number[]) =>
	minutes.map((minute) => ({ minute, destination: 'Downtown', isShortLine: false }));
const every = (gap: number, from: number, to: number) =>
	at(...Array.from({ length: Math.ceil((to - from) / gap) }, (_, i) => from + i * gap));
const HOUR = 60;

describe('departuresOf', () => {
	it('puts the hours in order, counting on past midnight', () => {
		const time = (arrivalMinute: number) => ({
			arrivalMinute,
			destination: 'Downtown',
			isShortLine: false
		});
		const departures = departuresOf({
			headsign: 'Downtown',
			route: { id: '1_8', name: '8' },
			stopTimes: { 24: [time(18)], 5: [time(22), time(5)] }
		});

		expect(departures.map(({ minute }) => minute)).toEqual([305, 322, 1458]);
	});
});

describe('dayParts', () => {
	it('splits the day at noon, 5 PM and 9 PM', () => {
		const parts = dayParts(
			at(0, 12 * HOUR - 1, 12 * HOUR, 17 * HOUR - 1, 17 * HOUR, 21 * HOUR - 1, 21 * HOUR, 27 * HOUR)
		);

		expect(parts.map(({ name, departures }) => [name, departures.map((d) => d.minute)])).toEqual([
			['morning', [0, 719]],
			['afternoon', [720, 1019]],
			['evening', [1020, 1259]],
			['night', [1260, 1620]]
		]);
	});

	it('has every part on a day with no departures', () => {
		expect(dayParts([]).map(({ frequency }) => frequency)).toEqual(
			Array(4).fill({ kind: 'count', count: 0 })
		);
	});

	it('gives each hour its own line', () => {
		const [morning] = dayParts(at(305, 322, 367));

		expect(morning.hours.map(({ hour, departures }) => [hour, departures.length])).toEqual([
			[5, 2],
			[6, 1]
		]);
	});

	it('describes a steady gap, whatever the odd one out', () => {
		const [morning] = dayParts([...at(4 * HOUR), ...every(10, 5 * HOUR, 12 * HOUR)]);

		expect(morning.frequency).toEqual({ kind: 'steady', minutes: 10 });
	});

	it('gives a range for gaps that differ', () => {
		const [morning] = dayParts(at(300, 310, 340, 370, 380));

		expect(morning.frequency).toEqual({ kind: 'range', min: 10, max: 30 });
	});

	it("counts the wait for the next part's first departure", () => {
		const [morning] = dayParts(at(690, 700, 710, 770));

		expect(morning.frequency).toEqual({ kind: 'range', min: 10, max: 60 });
	});

	it('leaves out a break in service before the next part', () => {
		// A commuter route: every half hour from 6 to 7:30 AM, then nothing until 4 PM.
		const [morning] = dayParts([...every(30, 6 * HOUR, 8 * HOUR), ...at(16 * HOUR)]);

		expect(morning.frequency).toEqual({ kind: 'steady', minutes: 30 });
	});

	it('leaves out a break in service within a part', () => {
		const [morning] = dayParts([...every(30, 6 * HOUR, 8 * HOUR), ...at(11 * HOUR + 30)]);

		expect(morning.frequency).toEqual({ kind: 'steady', minutes: 30 });
	});

	it('only counts departures when breaks leave a single gap', () => {
		const [morning] = dayParts(at(6 * HOUR, 11 * HOUR, 11 * HOUR + 30));

		expect(morning.frequency).toEqual({ kind: 'count', count: 3 });
	});

	it('only counts departures too few to have a pattern, or all at once', () => {
		expect(dayParts(at(300, 310))[0].frequency).toEqual({ kind: 'count', count: 2 });
		expect(dayParts(at(300, 300, 300))[0].frequency).toEqual({ kind: 'count', count: 3 });
	});
});

describe('minutesIntoServiceDay', () => {
	const zone = 'America/Los_Angeles';
	const now = (time: string) => new Date(`${time}-08:00`).getTime();

	it.each([
		['during the day', '2026-12-28T22:24', 22 * HOUR + 24],
		['past midnight, on the day before', '2026-12-29T00:30', 24 * HOUR + 30],
		['before the day', '2026-12-27T22:24', null],
		// The 12:48 AM still to come belongs to the day before.
		['so early that the day before is still running', '2026-12-28T00:30', null]
	])('%s', (_label, time, expected) => {
		expect(minutesIntoServiceDay('2026-12-28', now(time), zone)).toBe(expected);
	});
});
