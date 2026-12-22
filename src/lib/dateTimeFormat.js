/* eslint-disable no-restricted-syntax */
export function getLocalTimeZone() {
	return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Convert a Temporal.PlainTime to a local Date object.
 * This lets us pass the result to Intl.DateTimeFormat.format() without relying
 * on the temporal-polyfill's Intl patch, which breaks when the browser ships
 * native Temporal but not native Intl–Temporal integration.
 *
 * Uses local time (not UTC) so the formatted output matches the PlainTime's
 * hour/minute when used with formatters that have no timeZone specified.
 * WARNING: Do not pass the result to a formatter with timeZone: 'UTC' — the
 * local-time Date will be re-interpreted in UTC, shifting the displayed hour
 * by the local UTC offset. For UTC formatters, use Date.UTC() directly instead
 * (see formatSecondsFromMidnight for an example).
 *
 * @param {Temporal.PlainTime} plainTime
 * @returns {Date}
 */
export function plainTimeToDate(plainTime) {
	return new Date(
		1970,
		0,
		1,
		plainTime.hour,
		plainTime.minute,
		plainTime.second,
		plainTime.millisecond
	);
}

// Time formats
export const utcTimeFormat = new Intl.DateTimeFormat(undefined, {
	hour: 'numeric',
	minute: '2-digit',
	hour12: true,
	timeZone: 'UTC'
});

export const localTimeFormat = new Intl.DateTimeFormat(undefined, {
	hour: 'numeric',
	minute: '2-digit',
	hour12: true
});

export const fourDigitTimeFormat = new Intl.DateTimeFormat(undefined, {
	hour: '2-digit',
	minute: '2-digit',
	hour12: true
});

// Date formats
export const apiDateFormat = new Intl.DateTimeFormat('en-US', {
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});

export const apiTimeFormat = new Intl.DateTimeFormat('en-US', {
	hour: 'numeric',
	minute: '2-digit',
	hour12: true
});

/**
 * The wall-clock date and time of milliseconds since Unix epoch in a given time zone
 *
 * @param {number} ms - Milliseconds since Unix epoch
 * @param {string} [timeZone=getLocalTimeZone()] - IANA timezone; an invalid one falls back to local
 * @returns {Temporal.PlainDateTime}
 */
export function msToPlainDateTime(ms, timeZone = getLocalTimeZone()) {
	const instant = Temporal.Instant.fromEpochMilliseconds(ms);
	try {
		return instant.toZonedDateTimeISO(timeZone).toPlainDateTime();
	} catch (err) {
		if (err instanceof RangeError) {
			console.error(`msToPlainDateTime: invalid timezone "${timeZone}", falling back to local`);
			return instant.toZonedDateTimeISO(getLocalTimeZone()).toPlainDateTime();
		}
		throw err;
	}
}

/**
 * The wall-clock time of milliseconds since Unix epoch in a given time zone
 *
 * @param {number} ms - Milliseconds since Unix epoch
 * @param {string} [timeZone=getLocalTimeZone()] - IANA timezone; an invalid one falls back to local
 * @returns {Temporal.PlainTime}
 */
export function msToPlainTime(ms, timeZone = getLocalTimeZone()) {
	return msToPlainDateTime(ms, timeZone).toPlainTime();
}

/**
 * Format milliseconds since Unix epoch to a given time zone and format
 *
 * @example
 * msToTimeString(1705395900000)  // Returns '1:05 AM' assuming the local timezone is America/Los_Angeles
 * msToTimeString(1705395900000, 'UTC')  // Returns '9:05 AM'
 * msToTimeString(1705395900000, 'America/New_York')  // Returns '4:05 AM'
 * msToTimeString(1705395900000, 'America/New_York', fourDigitTimeFormat)  // Returns '04:05 AM'
 *
 * @param {number} ms - Milliseconds since Unix epoch
 * @param {string} [timeZone=getLocalTimeZone()] - IANA timezone
 * @param {Intl.DateTimeFormat} [dateTimeFormat=localTimeFormat] - Intl.DateTimeFormat to use for formatting
 * @returns {string} Time in the given format
 */
export function msToTimeString(
	ms,
	timeZone = getLocalTimeZone(),
	dateTimeFormat = localTimeFormat
) {
	if (!Number.isFinite(ms)) return 'N/A';
	return dateTimeFormat.format(plainTimeToDate(msToPlainTime(ms, timeZone)));
}

/**
 * Format milliseconds since Unix epoch to "HH:mm AM/PM" format
 * Dates are in local timezone
 *
 * @example
 * (Assuming the local timezone is America/Los_Angeles)
 * msToLocalArrivalDepartureTimeString(1705425300000)  // Returns '09:15 AM'
 *
 * @param {number} ms - Milliseconds since Unix epoch
 * @returns {string} Time in "HH:mm AM/PM" format
 */
export function msToLocalArrivalDepartureTimeString(ms, timeZone = getLocalTimeZone()) {
	return msToTimeString(ms, timeZone || getLocalTimeZone(), fourDigitTimeFormat);
}

/**
 * Show the time in "h:mm AM/PM" format for a given number of seconds since midnight.
 *
 * @param {number} secondsSinceMidnight - Number of seconds since midnight
 * @returns {string} Time in "h:mm AM/PM" format
 *
 * @example
 * formatSecondsFromMidnight(38280)  // Returns '10:38 AM'
 */
export function formatSecondsFromMidnight(secondsSinceMidnight) {
	if (!Number.isFinite(secondsSinceMidnight)) return '';

	const midnight = new Temporal.PlainTime();
	const time = midnight.add({ seconds: secondsSinceMidnight });

	// Use Date.UTC so the hour/minute values survive unchanged when
	// utcTimeFormat (timeZone: 'UTC') re-interprets the timestamp in UTC
	return utcTimeFormat.format(new Date(Date.UTC(1970, 0, 1, time.hour, time.minute, time.second)));
}

/**
 * Format a scheduled stop time (seconds into a service day) as "HH:mm AM/PM"
 * in the given time zone.
 *
 * OBA defines a schedule time as an offset from the start of the service day,
 * and `serviceDate` is that start instant. Adding the offset to it yields the
 * same epoch OBA reports for arrivals, including on DST-change days where the
 * service day is 23 or 25 hours long, so scheduled and live times line up.
 *
 * @example
 * // Service day starting 2026-10-27 00:00 America/Los_Angeles, 4:07 AM stop
 * formatScheduleTimeFromSeconds(14820, 1793084400000, 'America/Los_Angeles')  // Returns '04:07 AM'
 *
 * @param {number} secondsSinceMidnight - Offset from the start of the service day
 * @param {number | null | undefined} serviceDate - Service day start, ms since Unix epoch
 * @param {string} [timeZone] - IANA timezone to display in (the region's); defaults to local
 * @returns {string} Time in "HH:mm AM/PM" format, or '' when the offset is not a number
 */
export function formatScheduleTimeFromSeconds(secondsSinceMidnight, serviceDate, timeZone) {
	if (!Number.isFinite(secondsSinceMidnight)) return '';
	if (!Number.isFinite(serviceDate)) return formatSecondsFromMidnight(secondsSinceMidnight);

	return msToLocalArrivalDepartureTimeString(serviceDate + secondsSinceMidnight * 1000, timeZone);
}

/**
 * Helper to format departure time for pill display
 * Accepts an optional translator function for i18n support
 * @param {Object} opts - Options object containing departureType, departureTime, and departureDate
 * @param {string} [opts.departureType] - Departure type ('departAt' | 'arriveBy' | 'now')
 * @param {string} [opts.departureTime] - Departure time in 'HH:mm' format
 * @param {string} [opts.departureDate] - Departure date in 'YYYY-MM-DD' format
 * @param {Function} [translator] - Optional translator function for i18n support
 * @param {string} [timeZone] - IANA timezone (e.g. "America/Los_Angeles") for Today/Tomorrow logic. Defaults to browser's local timezone.
 * @returns {string|null} Formatted departure time string, or null if departureType is 'now'
 *
 * @example
 * formatDepartureDisplay({ departureType: 'departAt', departureTime: '09:00', departureDate: null })  // Returns 'Depart 9:00 AM'
 * formatDepartureDisplay({ departureType: 'arriveBy', departureTime: '17:00', departureDate: '2025-06-15' }, translator)  // Returns 'Arrive 5:00 PM, Today' (assuming today is 2025-06-15)
 */
export function formatDepartureDisplay(opts, translator = null, timeZone = undefined) {
	if (opts.departureType === 'now') return null;

	const timeStr = opts.departureTime || '';
	const dateStr = opts.departureDate || '';

	// Use translator if provided, otherwise fall back to English
	const prefix =
		opts.departureType === 'arriveBy'
			? translator
				? translator('trip-planner.arrive')
				: 'Arrive'
			: translator
				? translator('trip-planner.depart')
				: 'Depart';

	if (timeStr) {
		const formattedTime = parseTimeInput(timeStr);
		if (!formattedTime) return prefix;

		let dateSuffix = '';
		if (dateStr) {
			let today;
			try {
				today = Temporal.Now.plainDateISO(timeZone);
			} catch (err) {
				if (err instanceof RangeError) {
					console.error(
						`formatDepartureDisplay: invalid timezone "${timeZone}", falling back to local`
					);
					today = Temporal.Now.plainDateISO();
				} else {
					throw err;
				}
			}
			const tomorrow = today.add({ days: 1 });

			if (dateStr === today.toJSON()) {
				const todayLabel = translator ? translator('trip-planner.today') : 'Today';
				dateSuffix = `, ${todayLabel}`;
			} else if (dateStr === tomorrow.toJSON()) {
				const tomorrowLabel = translator ? translator('trip-planner.tomorrow') : 'Tomorrow';
				dateSuffix = `, ${tomorrowLabel}`;
			} else {
				dateSuffix = `, ${dateStr}`;
			}
		}

		return `${prefix} ${formattedTime}${dateSuffix}`;
	}

	return prefix;
}

/**
 * Parse HTML time input (HH:mm, 24-hour) to OTP format (h:mm AM/PM).
 *
 * Uses Temporal.PlainTime.from to parse the time string to avoid timezone issues.
 * If the time string is already in "h:mm AM/PM" format, it is returned unchanged.
 *
 * @param {string} timeString - Time in "HH:mm" format (24-hour)
 * @returns {string|null} Time in "h:mm AM/PM" format, or null if invalid
 *
 * @example
 * parseTimeInput('14:30')  // Returns '2:30 PM'
 * parseTimeInput('00:00')  // Returns '12:00 AM'
 * parseTimeInput('12:00')  // Returns '12:00 PM'
 * parseTimeInput('09:05')  // Returns '9:05 AM'
 */
export function parseTimeInput(timeString) {
	if (!timeString || typeof timeString !== 'string') {
		return null;
	}

	// Try to parse as already-converted format
	const matchAlreadyConverted = timeString.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
	if (matchAlreadyConverted) {
		const hour = Number(matchAlreadyConverted[1]);
		const minute = Number(matchAlreadyConverted[2]);
		if (hour < 1 || hour > 12 || minute > 59) return null;
		return timeString;
	}

	// Try to parse as 24-hour format
	const match24Hour = timeString.match(/^(\d{2}):(\d{2})$/);
	if (!match24Hour) {
		return null;
	}

	try {
		const time = Temporal.PlainTime.from(timeString);
		return apiTimeFormat.format(plainTimeToDate(time));
	} catch (err) {
		if (err instanceof RangeError) return null;
		throw err;
	}
}

/**
 * Parse HTML date input (YYYY-MM-DD) to OTP format (MM-DD-YYYY).
 *
 * Uses Temporal.PlainDate.from() for validation and parsing.
 *
 * @param {string} dateString - Date in "YYYY-MM-DD" format
 * @returns {string|null} Date in "MM-DD-YYYY" format, or null if invalid
 *
 * @example
 * parseDateInput('2026-01-14')  // Returns '01-14-2026'
 * parseDateInput('2026-12-31')  // Returns '12-31-2026'
 */
export function parseDateInput(dateString) {
	if (!dateString || typeof dateString !== 'string') {
		return null;
	}

	const match = dateString.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (!match) {
		return null;
	}

	try {
		const dateTime = Temporal.PlainDate.from(dateString);
		if (dateTime.year < 2000 || dateTime.year > 2100) {
			return null;
		}
		// Local Date (not UTC) because apiDateFormat has no timeZone specified
		const date = new Date(dateTime.year, dateTime.month - 1, dateTime.day);
		return apiDateFormat.format(date).replaceAll('/', '-');
	} catch (err) {
		if (err instanceof RangeError) return null;
		throw err;
	}
}

/**
 * Format a 24-hour hour to 12-hour format
 *
 * @param {number|string} hour - Hour in 24-hour format (numeric strings are coerced to numbers)
 * @returns {number|null} Hour in 12-hour format, or null if invalid
 *
 * @example
 * convert24HourTo12Hour(0)  // Returns 12
 * convert24HourTo12Hour(12)  // Returns 12
 * convert24HourTo12Hour(14)  // Returns 2
 * convert24HourTo12Hour(23)  // Returns 11
 * convert24HourTo12Hour('14')  // Returns 2
 */
export function convert24HourTo12Hour(hour) {
	const hourNum = typeof hour === 'string' ? Number(hour) : hour;
	if (!Number.isFinite(hourNum)) return null;
	if (hourNum < 0 || hourNum > 23) return null;
	if (hourNum === 0) return 12;
	if (hourNum > 12) return hourNum - 12;
	return hourNum;
}

/**
 * Format a Date object to OTP API time format: "h:mm AM/PM"
 *
 * @param {Date} date - Date object
 * @param {string} [timeZone] - IANA timezone (e.g. "America/Los_Angeles"). Defaults to local.
 * @returns {string} Time in "h:mm AM/PM" format
 *
 * @example
 * formatTimeForOTP(new Date('2026-01-14T14:30:00'))  // Returns '2:30 PM'
 */
export function formatTimeForOTP(date, timeZone) {
	if (timeZone) {
		return new Intl.DateTimeFormat('en-US', {
			hour: 'numeric',
			minute: '2-digit',
			hour12: true,
			timeZone
		}).format(date);
	}
	return apiTimeFormat.format(date);
}

/**
 * Format a Date object to OTP API date format: "MM-DD-YYYY"
 * Used for "Leave Now" mode where we need the current date.
 *
 * @param {Date} date - Date object
 * @param {string} [timeZone] - IANA timezone (e.g. "America/Los_Angeles"). Defaults to local.
 * @returns {string} Date in "MM-DD-YYYY" format
 *
 * @example
 * formatDateForOTP(new Date(2026, 0, 14))  // Returns '01-14-2026'
 */
export function formatDateForOTP(date, timeZone) {
	if (timeZone) {
		return new Intl.DateTimeFormat('en-US', {
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			timeZone
		})
			.format(date)
			.replaceAll('/', '-');
	}
	return apiDateFormat.format(date).replaceAll('/', '-');
}

/**
 * Format a timestamp to a last updated string
 *
 * @param {number} timestamp - Timestamp in milliseconds since Unix epoch
 * @param {Object} translations - Object containing translation strings for minutes, seconds, and ago
 * @param {string} translations.min - Singular translation for minutes
 * @param {string} [translations.mins] - Plural translation for minutes (falls back to min)
 * @param {string} translations.sec - Singular translation for seconds
 * @param {string} [translations.secs] - Plural translation for seconds (falls back to sec)
 * @param {string} translations.ago - Translation string for ago
 * @returns {string} Formatted last updated string
 *
 * @example
 * Note: The actual output of these examples depends on the current time
 * formatLastUpdated(1715894400000, { min: 'min', mins: 'mins', sec: 'sec', secs: 'secs', ago: 'ago' })  // Returns '1 min 30 secs ago'
 * formatLastUpdated(1715894400000, { min: 'minute', mins: 'minutes', sec: 'second', secs: 'seconds', ago: 'ago' })  // Returns '1 minute 30 seconds ago'
 */
export function formatLastUpdated(timestamp, translations) {
	if (!Number.isFinite(timestamp)) return 'N/A';
	const date = Temporal.Instant.fromEpochMilliseconds(timestamp);
	const now = Temporal.Now.instant();
	const elapsed = now.since(date).round({ largestUnit: 'minute' });
	const { minutes, seconds } = elapsed.sign < 0 ? { minutes: 0, seconds: 0 } : elapsed;

	const minutesLabel = minutes === 1 ? translations.min : (translations.mins ?? translations.min);
	const secondsLabel = seconds === 1 ? translations.sec : (translations.secs ?? translations.sec);
	const minutesStr = minutes > 0 ? `${minutes} ${minutesLabel} ` : '';
	return `${minutesStr}${seconds} ${secondsLabel} ${translations.ago}`;
}

/**
 * Convert date ("MM-DD-YYYY") + time ("h:mm AM/PM") to OffsetDateTime
 * ("YYYY-MM-DDThh:mm:ss±HH:MM") as required by OTP 2.x GraphQL API.
 *
 * The timezone is used to compute the correct UTC offset for the target date,
 * handling DST transitions correctly. When timeZone is omitted, falls back to
 * the server process's locale.
 *
 * @param {string} date - Date in "MM-DD-YYYY" format
 * @param {string} time - Time in "h:mm AM/PM" format
 * @param {string} [timeZone] - IANA timezone (e.g. "America/Los_Angeles"). Defaults to server locale.
 * @returns {string|null} OffsetDateTime string, or null if time or date format is invalid
 */
export function convertToISO8601(date, time, timeZone) {
	if (!date || typeof date !== 'string') return null;
	if (!time || typeof time !== 'string') return null;

	const dateMatch = date.match(/^(\d{2})-(\d{2})-(\d{4})$/);
	if (!dateMatch) return null;

	const timeMatch = time.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
	if (!timeMatch) return null;

	const month = parseInt(dateMatch[1], 10);
	const day = parseInt(dateMatch[2], 10);
	const year = parseInt(dateMatch[3], 10);

	let hour = parseInt(timeMatch[1], 10);
	const minute = parseInt(timeMatch[2], 10);
	const period = timeMatch[3].toUpperCase();

	if (hour < 1 || hour > 12) return null;

	if (period === 'AM' && hour === 12) hour = 0;
	else if (period === 'PM' && hour !== 12) hour += 12;

	try {
		const plainDateTime = Temporal.PlainDateTime.from(
			{ year, month, day, hour, minute },
			{ overflow: 'reject' }
		);
		// toZonedDateTime resolves DST correctly for the target date
		const zdt = plainDateTime.toZonedDateTime(timeZone || getLocalTimeZone());

		// Use Temporal-resolved values so DST gaps produce a valid datetime
		// (e.g. 2:30 AM during spring-forward resolves to 3:30 AM)
		const yearStr = String(zdt.year).padStart(4, '0');
		const monthStr = String(zdt.month).padStart(2, '0');
		const dayStr = String(zdt.day).padStart(2, '0');
		const hourStr = String(zdt.hour).padStart(2, '0');
		const minuteStr = String(zdt.minute).padStart(2, '0');

		return `${yearStr}-${monthStr}-${dayStr}T${hourStr}:${minuteStr}:00${zdt.offset}`;
	} catch (err) {
		if (err instanceof RangeError) return null;
		throw err;
	}
}
