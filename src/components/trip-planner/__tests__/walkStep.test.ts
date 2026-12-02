import { describe, expect, test, vi } from 'vitest';
import { get } from 'svelte/store';
import { addMessages, init, t as format } from 'svelte-i18n';
import en from '../../../locales/en.json';
import type { ItineraryStep } from '$lib/types';
import { walkStepHeading, walkStepInstruction } from '../walkStep';

// The setup file replaces svelte-i18n with a mock that echoes message ids. These
// helpers exist to produce the right sentence, so they run against the real
// library and the real English strings instead.
vi.unmock('svelte-i18n');
addMessages('en', en);
init({ fallbackLocale: 'en', initialLocale: 'en' });

const t = (id: string, options?: { default?: string; values?: Record<string, string> }) =>
	get(format)(id, options);

function step(overrides: Partial<ItineraryStep> = {}): ItineraryStep {
	return {
		absoluteDirection: 'SOUTHWEST',
		distance: 120,
		relativeDirection: 'LEFT',
		streetName: 'Pike Street',
		...overrides
	};
}

describe('walkStepInstruction', () => {
	// Every RelativeDirection value OpenTripPlanner documents: thirteen from
	// OTP 1.x, then the three OTP 2.x added. The name is what OTP puts in
	// `streetName` for that kind of step, which is not always a street.
	test.each([
		['DEPART', 'Pike Street', 'Start on Pike Street', 'Start'],
		['HARD_LEFT', 'Pike Street', 'Turn sharp left on Pike Street', 'Turn sharp left'],
		['LEFT', 'Pike Street', 'Turn left on Pike Street', 'Turn left'],
		['SLIGHTLY_LEFT', 'Pike Street', 'Turn slightly left on Pike Street', 'Turn slightly left'],
		['CONTINUE', 'Pike Street', 'Continue on Pike Street', 'Continue'],
		['SLIGHTLY_RIGHT', 'Pike Street', 'Turn slightly right on Pike Street', 'Turn slightly right'],
		['RIGHT', 'Pike Street', 'Turn right on Pike Street', 'Turn right'],
		['HARD_RIGHT', 'Pike Street', 'Turn sharp right on Pike Street', 'Turn sharp right'],
		[
			'CIRCLE_CLOCKWISE',
			'Pike Street',
			'Go clockwise around the roundabout on Pike Street',
			'Go clockwise around the roundabout'
		],
		[
			'CIRCLE_COUNTERCLOCKWISE',
			'Pike Street',
			'Go counterclockwise around the roundabout on Pike Street',
			'Go counterclockwise around the roundabout'
		],
		['ELEVATOR', '2', 'Take the elevator to 2', 'Take the elevator'],
		['UTURN_LEFT', 'Pike Street', 'Make a left U-turn on Pike Street', 'Make a left U-turn'],
		['UTURN_RIGHT', 'Pike Street', 'Make a right U-turn on Pike Street', 'Make a right U-turn'],
		[
			'ENTER_STATION',
			'Pine Street Entrance',
			'Enter the station at Pine Street Entrance',
			'Enter the station'
		],
		[
			'EXIT_STATION',
			'Pine Street Entrance',
			'Exit the station at Pine Street Entrance',
			'Exit the station'
		],
		['FOLLOW_SIGNS', 'Platform 1', 'Follow the signs to Platform 1', 'Follow the signs']
	])('writes %s as a sentence', (relativeDirection, streetName, named, unnamed) => {
		expect(walkStepInstruction(step({ relativeDirection, streetName }), t)).toBe(named);
		expect(walkStepInstruction(step({ relativeDirection, streetName: null }), t)).toBe(unnamed);
	});

	test('lets each message decide its own word order', () => {
		const streetFirst = (id: string, options?: { values?: Record<string, string> }) =>
			id === 'trip-planner.step.left' ? `${options?.values?.street}: links abbiegen` : id;

		expect(walkStepInstruction(step(), streetFirst)).toBe('Pike Street: links abbiegen');
	});

	test.each([["O'Brien Street"], ['{Main} Street'], ['A & B <b>Road</b>'], ['شارع الملك']])(
		'puts the street name "%s" in as it is',
		(streetName) => {
			expect(walkStepInstruction(step({ streetName }), t)).toBe(`Turn left on ${streetName}`);
		}
	);

	test('shows a direction it has no sentence for as OpenTripPlanner sent it', () => {
		expect(walkStepInstruction(step({ relativeDirection: 'TELEPORT' }), t)).toBe('TELEPORT');
		expect(walkStepInstruction(step({ relativeDirection: 'TELEPORT', streetName: null }), t)).toBe(
			'TELEPORT'
		);
	});

	test('leaves out a street name OpenTripPlanner flags as made up', () => {
		const flagged = step({ bogusName: true, streetName: 'Unnamed Way 12' });

		expect(walkStepInstruction(flagged, t)).toBe('Turn left');
	});

	// OTP 1.x does not flag the connectors at the very start and end of a walk.
	test.each([['path'], ['sidewalk'], ['steps'], ['service road'], ['escalator']])(
		'leaves out the generated name "%s" even when it is not flagged',
		(streetName) => {
			const origin = step({ bogusName: false, relativeDirection: 'DEPART', streetName });

			expect(walkStepInstruction(origin, t)).toBe('Start');
		}
	);

	// For these steps the name is a sign, a floor or an entrance, never a way
	// OpenTripPlanner had to name, so it is kept even when it matches a generated one.
	test.each([
		['FOLLOW_SIGNS', 'platform', 'Follow the signs to platform'],
		['ELEVATOR', 'platform', 'Take the elevator to platform'],
		['ENTER_STATION', 'underpass', 'Enter the station at underpass'],
		['EXIT_STATION', 'footbridge', 'Exit the station at footbridge']
	])('keeps the name of a %s step that reads "%s"', (relativeDirection, streetName, expected) => {
		expect(walkStepInstruction(step({ relativeDirection, streetName }), t)).toBe(expected);
	});

	test('still leaves out a flagged name on those steps', () => {
		const flagged = step({ bogusName: true, relativeDirection: 'FOLLOW_SIGNS', streetName: 'x' });

		expect(walkStepInstruction(flagged, t)).toBe('Follow the signs');
	});

	test('keeps a real street name when bogusName is false or missing', () => {
		expect(walkStepInstruction(step({ bogusName: false }), t)).toBe('Turn left on Pike Street');
		expect(walkStepInstruction(step({ bogusName: null }), t)).toBe('Turn left on Pike Street');
	});

	test('keeps a real street name that contains a generated one', () => {
		expect(walkStepInstruction(step({ streetName: 'Post Alley' }), t)).toBe(
			'Turn left on Post Alley'
		);
	});

	test.each([[null], [undefined], ['']])(
		'gives the direction alone for a %j street name',
		(streetName) => {
			expect(walkStepInstruction(step({ streetName }), t)).toBe('Turn left');
		}
	);

	test('gives the street name alone when there is no direction', () => {
		expect(walkStepInstruction(step({ relativeDirection: null }), t)).toBe('Pike Street');
	});

	test('falls back to a made-up street name rather than an empty line', () => {
		const unnamed = step({ bogusName: true, relativeDirection: null, streetName: 'path' });

		expect(walkStepInstruction(unnamed, t)).toBe('path');
	});

	test('is empty for a step with neither a direction nor a street name', () => {
		expect(walkStepInstruction(step({ relativeDirection: null, streetName: null }), t)).toBe('');
	});
});

describe('walkStepHeading', () => {
	test.each([
		['NORTH', 'North'],
		['NORTHEAST', 'Northeast'],
		['EAST', 'East'],
		['SOUTHEAST', 'Southeast'],
		['SOUTH', 'South'],
		['SOUTHWEST', 'Southwest'],
		['WEST', 'West'],
		['NORTHWEST', 'Northwest']
	])('names %s as a compass point', (absoluteDirection, expected) => {
		expect(walkStepHeading(step({ absoluteDirection }), t)).toBe(expected);
	});

	test('shows a heading it has no message for as OpenTripPlanner sent it', () => {
		expect(walkStepHeading(step({ absoluteDirection: 'UP' }), t)).toBe('UP');
	});

	test.each([[null], [undefined], ['']])('is null for a %j heading', (absoluteDirection) => {
		expect(walkStepHeading(step({ absoluteDirection }), t)).toBe(null);
	});
});
