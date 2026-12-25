/* eslint-disable no-restricted-syntax */
import { describe, it, expect, vi } from 'vitest';
import * as navigation from '$app/navigation';
import * as environment from '$app/environment';
import {
	formatCoord,
	parseCoord,
	parseTripParams,
	parseTripOptions,
	applyTripParams,
	removeTripParams,
	hasTripParams,
	clearTripUrl
} from '../urlState';

vi.mock('$app/navigation', () => ({
	replaceState: vi.fn()
}));

describe('formatCoord', () => {
	it('rounds to 5 decimal places', () => {
		expect(formatCoord({ lat: 32.715739, lng: -117.161084 })).toBe('32.71574,-117.16108');
	});

	it('keeps the equator and prime meridian (0 values)', () => {
		expect(formatCoord({ lat: 0, lng: 0 })).toBe('0,0');
	});

	it('returns null for missing or invalid coords', () => {
		expect(formatCoord(null)).toBeNull();
		expect(formatCoord(undefined)).toBeNull();
		expect(formatCoord({ lat: 91, lng: 0 })).toBeNull();
		expect(formatCoord({ lat: 0, lng: 181 })).toBeNull();
		expect(formatCoord({ lat: NaN, lng: 0 })).toBeNull();
		expect(formatCoord({ lat: 'x', lng: 0 })).toBeNull();
	});
});

describe('parseCoord', () => {
	it('parses a valid "lat,lng" string', () => {
		expect(parseCoord('32.71574,-117.16108')).toEqual({ lat: 32.71574, lng: -117.16108 });
	});

	it('returns null for malformed input', () => {
		expect(parseCoord('')).toBeNull();
		expect(parseCoord(null)).toBeNull();
		expect(parseCoord('32.71574')).toBeNull();
		expect(parseCoord('32.71574,-117,5')).toBeNull();
		expect(parseCoord('abc,def')).toBeNull();
	});

	it('returns null for out-of-range coordinates', () => {
		expect(parseCoord('200,0')).toBeNull();
		expect(parseCoord('0,200')).toBeNull();
	});

	it('rejects trailing garbage instead of truncating it like parseFloat would', () => {
		// parseFloat('47.6xyz') === 47.6, which would silently reinterpret a
		// corrupted-but-in-range link as valid. Number() must reject it outright.
		expect(parseCoord('47.6xyz,-122.3junk')).toBeNull();
		expect(parseCoord('47.6,-122.3 ')).toEqual({ lat: 47.6, lng: -122.3 });
	});

	it('rejects a missing endpoint around the comma', () => {
		expect(parseCoord(',-117.1')).toBeNull();
		expect(parseCoord('32.7,')).toBeNull();
		expect(parseCoord(' , ')).toBeNull();
	});
});

describe('parseTripParams', () => {
	it('returns a restored trip when from and to are present', () => {
		const params = new URLSearchParams('from=32.7,-117.1&to=32.8,-117.2&fromName=Home&toName=Work');
		expect(parseTripParams(params)).toEqual({
			selectedFrom: { lat: 32.7, lng: -117.1 },
			selectedTo: { lat: 32.8, lng: -117.2 },
			fromPlace: 'Home',
			toPlace: 'Work'
		});
	});

	it('falls back to the formatted coord when names are missing', () => {
		const params = new URLSearchParams('from=32.7,-117.1&to=32.8,-117.2');
		const result = parseTripParams(params);
		expect(result.fromPlace).toBe('32.7,-117.1');
		expect(result.toPlace).toBe('32.8,-117.2');
	});

	it('returns null when either endpoint is missing or invalid', () => {
		expect(parseTripParams(new URLSearchParams('from=32.7,-117.1'))).toBeNull();
		expect(parseTripParams(new URLSearchParams('to=32.8,-117.2'))).toBeNull();
		expect(parseTripParams(new URLSearchParams('from=bad&to=32.8,-117.2'))).toBeNull();
		expect(parseTripParams(new URLSearchParams())).toBeNull();
		expect(parseTripParams(null)).toBeNull();
	});
});

describe('applyTripParams', () => {
	it('writes from, to, and names', () => {
		const url = new URL('https://example.com/');
		applyTripParams(url, {
			selectedFrom: { lat: 32.7, lng: -117.1 },
			selectedTo: { lat: 32.8, lng: -117.2 },
			fromPlace: 'Home',
			toPlace: 'Work'
		});
		expect(url.searchParams.get('from')).toBe('32.7,-117.1');
		expect(url.searchParams.get('to')).toBe('32.8,-117.2');
		expect(url.searchParams.get('fromName')).toBe('Home');
		expect(url.searchParams.get('toName')).toBe('Work');
	});

	it('round-trips through parseTripParams, rounding to 5 decimal places on write', () => {
		const url = new URL('https://example.com/');
		// Deliberately un-rounded (6+ decimal places) input, so this actually
		// exercises applyTripParams's rounding instead of asserting a
		// losslessness that only holds for already-rounded coordinates.
		applyTripParams(url, {
			selectedFrom: { lat: 32.715739, lng: -117.161084 },
			selectedTo: { lat: 32.800001, lng: -117.200009 },
			fromPlace: 'A',
			toPlace: 'B'
		});
		expect(parseTripParams(url.searchParams)).toEqual({
			selectedFrom: { lat: 32.71574, lng: -117.16108 },
			selectedTo: { lat: 32.8, lng: -117.20001 },
			fromPlace: 'A',
			toPlace: 'B'
		});
	});

	it('does not write anything when coordinates are invalid', () => {
		const url = new URL('https://example.com/');
		applyTripParams(url, { selectedFrom: null, selectedTo: { lat: 32.8, lng: -117.2 } });
		expect(url.searchParams.has('from')).toBe(false);
		expect(url.searchParams.has('to')).toBe(false);
	});

	it('clears name params when labels are absent', () => {
		const url = new URL('https://example.com/?fromName=Old&toName=Stale');
		applyTripParams(url, {
			selectedFrom: { lat: 32.7, lng: -117.1 },
			selectedTo: { lat: 32.8, lng: -117.2 }
		});
		expect(url.searchParams.has('fromName')).toBe(false);
		expect(url.searchParams.has('toName')).toBe(false);
	});
});

describe('trip options in the URL', () => {
	const trip = {
		selectedFrom: { lat: 32.7, lng: -117.1 },
		selectedTo: { lat: 32.8, lng: -117.2 },
		fromPlace: 'Home',
		toPlace: 'Work'
	};

	it('writes arrive by, time, date and wheelchair', () => {
		const url = new URL('https://example.com/');
		applyTripParams(url, {
			...trip,
			options: {
				departureType: 'arriveBy',
				departureTime: '09:00',
				departureDate: '2026-12-18',
				wheelchair: true
			}
		});
		expect(url.searchParams.get('timeType')).toBe('arriveBy');
		expect(url.searchParams.get('time')).toBe('09:00');
		expect(url.searchParams.get('date')).toBe('2026-12-18');
		expect(url.searchParams.get('wheelchair')).toBe('true');
	});

	it('writes no time params for "Leave now" and no wheelchair param when it is off', () => {
		const url = new URL(
			'https://example.com/?timeType=arriveBy&time=09:00&date=2026-12-18&wheelchair=true'
		);
		applyTripParams(url, {
			...trip,
			options: { departureType: 'now', departureTime: null, departureDate: null, wheelchair: false }
		});
		for (const key of ['timeType', 'time', 'date', 'wheelchair']) {
			expect(url.searchParams.has(key)).toBe(false);
		}
	});

	it('writes optimize and walking distance, even when they are the defaults', () => {
		const url = new URL('https://example.com/');
		applyTripParams(url, { ...trip, options: { optimize: 'fastest', maxWalkDistance: 1609 } });
		expect(url.searchParams.get('optimize')).toBe('fastest');
		expect(url.searchParams.get('maxWalkDistance')).toBe('1609');
	});

	it('round-trips the options through parseTripParams', () => {
		const url = new URL('https://example.com/');
		const options = {
			departureType: 'departAt',
			departureTime: '17:45',
			departureDate: '2026-12-18',
			wheelchair: true,
			optimize: 'fewestTransfers',
			maxWalkDistance: 805
		};
		applyTripParams(url, { ...trip, options });
		expect(parseTripParams(url.searchParams)).toEqual({ ...trip, options });
	});

	it('leaves options out of a link that has none, so older links work as before', () => {
		const params = new URLSearchParams('from=32.7,-117.1&to=32.8,-117.2');
		expect(parseTripParams(params)).not.toHaveProperty('options');
		expect(parseTripOptions(params)).toBeNull();
	});

	it('drops the departure time when timeType or time is invalid', () => {
		expect(parseTripOptions(new URLSearchParams('timeType=later&time=09:00'))).toBeNull();
		expect(parseTripOptions(new URLSearchParams('timeType=arriveBy&time=25:00'))).toBeNull();
		expect(parseTripOptions(new URLSearchParams('timeType=arriveBy&time=9:00'))).toBeNull();
		expect(parseTripOptions(new URLSearchParams('timeType=arriveBy'))).toBeNull();
	});

	it('keeps a date that has no time, since planning uses the current time on it', () => {
		const url = new URL('https://example.com/');
		const options = {
			departureType: 'arriveBy',
			departureTime: null,
			departureDate: '2026-12-18',
			wheelchair: false
		};
		applyTripParams(url, { ...trip, options });
		expect(url.searchParams.get('timeType')).toBe('arriveBy');
		expect(url.searchParams.has('time')).toBe(false);
		expect(url.searchParams.get('date')).toBe('2026-12-18');
		expect(parseTripOptions(url.searchParams)).toEqual({
			departureType: 'arriveBy',
			departureTime: null,
			departureDate: '2026-12-18'
		});
		expect(
			parseTripOptions(new URLSearchParams('timeType=arriveBy&time=25:00&date=2026-12-18'))
		).toEqual({ departureType: 'arriveBy', departureTime: null, departureDate: '2026-12-18' });
	});

	it('writes no time params for a departure with neither a time nor a date', () => {
		const url = new URL('https://example.com/');
		applyTripParams(url, {
			...trip,
			options: { departureType: 'departAt', departureTime: '', departureDate: '' }
		});
		expect(url.searchParams.has('timeType')).toBe(false);
	});

	it('drops a date that is not a real calendar day but keeps the time', () => {
		for (const date of ['2026-02-30', '2026-13-01', 'tomorrow']) {
			expect(
				parseTripOptions(new URLSearchParams(`timeType=arriveBy&time=09:00&date=${date}`))
			).toEqual({ departureType: 'arriveBy', departureTime: '09:00', departureDate: null });
		}
	});

	it('only reads wheelchair when it is "true"', () => {
		expect(parseTripOptions(new URLSearchParams('wheelchair=true'))).toEqual({ wheelchair: true });
		expect(parseTripOptions(new URLSearchParams('wheelchair=false'))).toBeNull();
		expect(parseTripOptions(new URLSearchParams('wheelchair=1'))).toBeNull();
	});

	it('only reads optimize when it is "fastest" or "fewestTransfers"', () => {
		expect(parseTripOptions(new URLSearchParams('optimize=fewestTransfers'))).toEqual({
			optimize: 'fewestTransfers'
		});
		expect(parseTripOptions(new URLSearchParams('optimize=slowest'))).toBeNull();
	});

	it('only reads a walking distance that Trip Options offers, in either unit', () => {
		expect(parseTripOptions(new URLSearchParams('maxWalkDistance=805'))).toEqual({
			maxWalkDistance: 805
		});
		expect(parseTripOptions(new URLSearchParams('maxWalkDistance=800'))).toEqual({
			maxWalkDistance: 800
		});
		for (const value of ['999999', '-805', '0', 'far', '', '0x325', '8.05e2', '805.0']) {
			expect(parseTripOptions(new URLSearchParams(`maxWalkDistance=${value}`))).toBeNull();
		}
	});
});

describe('removeTripParams', () => {
	it('strips the trip option params too', () => {
		const url = new URL(
			'https://example.com/?from=1,1&to=2,2&timeType=arriveBy&time=09:00&date=2026-12-18&wheelchair=true&optimize=fewestTransfers&maxWalkDistance=805&lat=32'
		);
		removeTripParams(url);
		for (const key of ['timeType', 'time', 'date', 'wheelchair', 'optimize', 'maxWalkDistance']) {
			expect(url.searchParams.has(key)).toBe(false);
		}
		expect(url.searchParams.get('lat')).toBe('32');
	});

	it('strips every trip param but leaves others intact', () => {
		const url = new URL('https://example.com/?from=1,1&to=2,2&fromName=A&toName=B&lat=32&lng=-117');
		removeTripParams(url);
		expect(url.searchParams.has('from')).toBe(false);
		expect(url.searchParams.has('to')).toBe(false);
		expect(url.searchParams.has('fromName')).toBe(false);
		expect(url.searchParams.has('toName')).toBe(false);
		expect(url.searchParams.get('lat')).toBe('32');
		expect(url.searchParams.get('lng')).toBe('-117');
	});
});

describe('hasTripParams', () => {
	it('returns true when from or to is present, even if unparsable', () => {
		expect(hasTripParams(new URLSearchParams('from=bad&to=32.8,-117.2'))).toBe(true);
		expect(hasTripParams(new URLSearchParams('from=1,1'))).toBe(true);
		expect(hasTripParams(new URLSearchParams('to=1,1'))).toBe(true);
	});

	it('returns false when neither is present', () => {
		expect(hasTripParams(new URLSearchParams())).toBe(false);
		expect(hasTripParams(new URLSearchParams('lat=32&lng=-117'))).toBe(false);
		expect(hasTripParams(null)).toBe(false);
	});
});

describe('clearTripUrl', () => {
	it('returns early without calling replaceState when browser is false', () => {
		clearTripUrl('https://example.com/?from=1,1&to=2,2');
		expect(navigation.replaceState).not.toHaveBeenCalled();
	});

	it('removes trip params and calls replaceState when browser is true', () => {
		vi.spyOn(environment, 'browser', 'get').mockReturnValue(true);
		clearTripUrl('https://example.com/?from=1,1&to=2,2&fromName=Home&toName=Work&keep=1');

		expect(navigation.replaceState).toHaveBeenCalled();
		const url = navigation.replaceState.mock.calls.at(-1)[0];
		expect(url.searchParams.has('from')).toBe(false);
		expect(url.searchParams.has('to')).toBe(false);
		expect(url.searchParams.has('fromName')).toBe(false);
		expect(url.searchParams.has('toName')).toBe(false);
		expect(url.searchParams.get('keep')).toBe('1');
	});

	it('defaults to window.location.href when url argument is omitted', () => {
		vi.spyOn(environment, 'browser', 'get').mockReturnValue(true);
		window.history.pushState({}, '', '/stops/42?from=1,1&to=2,2&keep=1');
		clearTripUrl();

		expect(navigation.replaceState).toHaveBeenCalled();
		const url = navigation.replaceState.mock.calls.at(-1)[0];
		expect(url.pathname).toBe('/stops/42');
		expect(url.searchParams.has('from')).toBe(false);
		expect(url.searchParams.has('to')).toBe(false);
		expect(url.searchParams.get('keep')).toBe('1');
	});
});
