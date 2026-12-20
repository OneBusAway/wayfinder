/**
 * Get today's date in YYYY-MM-DD format for date input
 *
 * @param timeZone - IANA timezone (e.g. "America/Los_Angeles"). Defaults to browser's local timezone.
 * @returns Today's date in YYYY-MM-DD format
 */
export function getTodayDateForInput(timeZone?: string): string {
	try {
		return Temporal.Now.plainDateISO(timeZone).toJSON();
	} catch (err) {
		if (err instanceof RangeError) {
			console.error(`getTodayDateForInput: invalid timezone "${timeZone}", falling back to local`);
			return Temporal.Now.plainDateISO().toJSON();
		}
		throw err;
	}
}

/**
 * Get current time in HH:MM format for time input
 *
 * @param timeZone - IANA timezone (e.g. "America/Los_Angeles"). Defaults to browser's local timezone.
 * @returns Current time in HH:MM format
 */
export function getCurrentTimeForInput(timeZone?: string): string {
	let now;
	try {
		now = Temporal.Now.plainTimeISO(timeZone);
	} catch (err) {
		if (err instanceof RangeError) {
			console.error(
				`getCurrentTimeForInput: invalid timezone "${timeZone}", falling back to local`
			);
			now = Temporal.Now.plainTimeISO();
		} else {
			throw err;
		}
	}
	const hours = String(now.hour).padStart(2, '0');
	const minutes = String(now.minute).padStart(2, '0');
	return `${hours}:${minutes}`;
}

/**
 * Check whether a date and time from date and time inputs have already passed
 *
 * @param date - Date in YYYY-MM-DD format. A missing date means today.
 * @param time - Time in HH:MM format. Without one, only the day is compared.
 * @param timeZone - IANA timezone (e.g. "America/Los_Angeles"). Defaults to browser's local timezone.
 * @returns True if the date and time are in the past
 */
export function isPastDateTimeInput(
	date: string | null | undefined,
	time: string | null | undefined,
	timeZone?: string
): boolean {
	const today = getTodayDateForInput(timeZone);
	if (date && date !== today) return date < today;
	return !!time && time < getCurrentTimeForInput(timeZone);
}
