import { describe, expect, test } from 'vitest';
import {
	faBicycle,
	faBus,
	faPlane,
	faRoute,
	faTrainSubway
} from '@fortawesome/free-solid-svg-icons';
import { getLegModeIcon } from '../legModeIcon';

describe('getLegModeIcon', () => {
	test.each([
		['TROLLEYBUS', faBus],
		['COACH', faBus],
		['MONORAIL', faTrainSubway],
		['AIRPLANE', faPlane],
		['BICYCLE', faBicycle]
	])('returns the icon for %s', (mode, icon) => {
		expect(getLegModeIcon(mode)).toBe(icon);
	});

	test('falls back to a generic icon for an unknown mode', () => {
		expect(getLegModeIcon('HOVERCRAFT')).toBe(faRoute);
	});
});
