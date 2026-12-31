/**
 * Service days. OneBusAway writes one as the epoch milliseconds of its
 * start, which GTFS defines as local noon minus twelve hours (midnight, but
 * for the days clocks change). The Pocket module writes `20261130`.
 */

const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;

function toNumber(date: Temporal.PlainDate): number {
	return date.year * 10_000 + date.month * 100 + date.day;
}

function toPlainDate(serviceDate: number): Temporal.PlainDate {
	return Temporal.PlainDate.from(
		{
			year: Math.floor(serviceDate / 10_000),
			month: Math.floor(serviceDate / 100) % 100,
			day: serviceDate % 100
		},
		{ overflow: 'reject' }
	);
}

/** `20261130` in `America/Los_Angeles` is 1796025600000. */
export function serviceDateToMs(serviceDate: number, timeZone: string): number {
	const noon = toPlainDate(serviceDate).toZonedDateTime({ timeZone, plainTime: '12:00' });
	return noon.epochMilliseconds - TWELVE_HOURS_MS;
}

/** The inverse of {@link serviceDateToMs}. */
export function serviceDateFromMs(ms: number, timeZone: string): number {
	return toNumber(
		Temporal.Instant.fromEpochMilliseconds(ms + TWELVE_HOURS_MS)
			.toZonedDateTimeISO(timeZone)
			.toPlainDate()
	);
}

/** 20261130 is `2026-11-30`. */
export function toIsoDate(serviceDate: number): string {
	return toPlainDate(serviceDate).toString();
}

/** `2026-11-30` is 20261130; null for anything that isn't a date. */
export function serviceDateFromIso(date: string): number | null {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
	try {
		return toNumber(Temporal.PlainDate.from(date));
	} catch {
		return null;
	}
}

/** The calendar day of a unix time (seconds). */
export function serviceDateAt(unixSeconds: number, timeZone: string): number {
	return toNumber(
		Temporal.Instant.fromEpochMilliseconds(unixSeconds * 1000)
			.toZonedDateTimeISO(timeZone)
			.toPlainDate()
	);
}

export function addDays(serviceDate: number, days: number): number {
	return toNumber(toPlainDate(serviceDate).add({ days }));
}
