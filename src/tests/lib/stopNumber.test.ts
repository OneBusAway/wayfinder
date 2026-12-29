import { beforeEach, expect, test, vi } from 'vitest';
import { routeLabel, stopCode, stopNumber } from '$lib/stopNumber';
import { routeShortNamesForStop, stopSubtitle } from '$lib/utils';
import { POCKET_ENV } from './pocket/fixtures';

const mocks = vi.hoisted(() => ({ env: {} as Record<string, string> }));
vi.mock('$env/dynamic/public', () => ({
	get env() {
		return mocks.env;
	}
}));

beforeEach(() => {
	mocks.env = {};
});

test('is the ID without the agency with a OneBusAway server', () => {
	expect(stopNumber({ id: '1_75403', code: '999' })).toBe('75403');
});

test('is only ever the posted code in Pocket mode', () => {
	mocks.env = POCKET_ENV;
	expect(stopNumber({ id: 'wa-seattle_p167591', code: '101' })).toBe('101');
	expect(stopNumber({ id: 'wa-seattle_p167591' })).toBeNull();
});

test('a stop without a code is listed by its ID only with a OneBusAway server', () => {
	expect(stopCode({ id: '1_75403', code: '999' })).toBe('999');
	expect(stopCode({ id: '1_75403', code: '' })).toBe('75403');
	mocks.env = POCKET_ENV;
	expect(stopCode({ id: 'wa-seattle_p167591', code: '101' })).toBe('101');
	expect(stopCode({ id: 'wa-seattle_p167591', code: '' })).toBeNull();
});

test('a route without a short name goes by its long one, not its ID, in Pocket mode', () => {
	const route = { id: 'tn-kingsport_va-bristol_19153', shortName: '', longName: 'East Bristol' };
	const response = { data: { references: { routes: [route] } } } as never;
	const stop = { routeIds: [route.id] } as never;
	// As before with a OneBusAway server: callers fall back to the ID.
	expect(routeLabel(route)).toBeNull();
	expect(routeShortNamesForStop(response, stop)).toEqual(['va-bristol_19153']);
	mocks.env = POCKET_ENV;
	expect(routeLabel(route)).toBe('East Bristol');
	expect(routeLabel({ ...route, shortName: '7' })).toBe('7');
	expect(routeShortNamesForStop(response, stop)).toEqual(['East Bristol']);
});

test("a stop's subtitle never shows its ID in Pocket mode", () => {
	const translate = (id: string, options?: { values?: { code?: string } }) =>
		({ 'direction.S': 'South', 'stop_subtitle.code': `Stop ${options?.values?.code}` })[id] ?? id;
	mocks.env = POCKET_ENV;
	const stop = { id: 'wa-seattle_p167591', code: '', direction: 'S' };
	expect(stopSubtitle(stop, translate)).toBe('South');
	expect(stopSubtitle({ ...stop, direction: '' }, translate)).toBe('');
	expect(stopSubtitle({ ...stop, direction: '', code: '101' }, translate)).toBe('Stop 101');
});
