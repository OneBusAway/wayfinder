import type { ItineraryStep } from '$lib/types';
import { directionLabel } from '$lib/utils';

/** The part of svelte-i18n's `$t` these helpers use. */
type Translate = (
	id: string,
	options?: { default?: string; values?: Record<string, string> }
) => string;

/**
 * OpenTripPlanner's `RelativeDirection` values and the name each one has in the
 * `trip-planner.step.*` messages. OTP 1.x sends the first thirteen; the last
 * three were added in OTP 2.x.
 *
 * @see https://docs.opentripplanner.org/api/dev-2.x/graphql-gtfs/types/RelativeDirection
 */
const STEP_MESSAGES = new Map([
	['DEPART', 'depart'],
	['HARD_LEFT', 'hard_left'],
	['LEFT', 'left'],
	['SLIGHTLY_LEFT', 'slightly_left'],
	['CONTINUE', 'continue'],
	['SLIGHTLY_RIGHT', 'slightly_right'],
	['RIGHT', 'right'],
	['HARD_RIGHT', 'hard_right'],
	['CIRCLE_CLOCKWISE', 'circle_clockwise'],
	['CIRCLE_COUNTERCLOCKWISE', 'circle_counterclockwise'],
	['ELEVATOR', 'elevator'],
	['UTURN_LEFT', 'uturn_left'],
	['UTURN_RIGHT', 'uturn_right'],
	['ENTER_STATION', 'enter_station'],
	['EXIT_STATION', 'exit_station'],
	['FOLLOW_SIGNS', 'follow_signs']
]);

/**
 * The compass code `directionLabel` expects for each of OpenTripPlanner's
 * `AbsoluteDirection` values.
 *
 * @see https://docs.opentripplanner.org/api/dev-2.x/graphql-gtfs/types/AbsoluteDirection
 */
const COMPASS_CODES = new Map([
	['NORTH', 'N'],
	['NORTHEAST', 'NE'],
	['EAST', 'E'],
	['SOUTHEAST', 'SE'],
	['SOUTH', 'S'],
	['SOUTHWEST', 'SW'],
	['WEST', 'W'],
	['NORTHWEST', 'NW']
]);

/**
 * The names OpenTripPlanner gives ways that have none. It flags them with
 * `bogusName`, but OTP 1.x leaves the flag off the short connectors at the very
 * start and end of a walk, which is how walking directions came to open with
 * "DEPART on path". We send OTP no locale, so they arrive in English.
 *
 * @see https://github.com/opentripplanner/OpenTripPlanner/blob/dev-1.x/src/main/resources/WayProperties.properties
 * @see https://github.com/opentripplanner/OpenTripPlanner/blob/v2.6.0/src/main/resources/WayProperties.properties
 */
const GENERATED_STREET_NAMES = new Set([
	'alley',
	'bike path',
	'bridleway',
	'byway',
	'escalator',
	'footbridge',
	'link',
	'open area',
	'parking aisle',
	'path',
	'platform',
	'ramp',
	'road',
	'service road',
	'sidewalk',
	'steps',
	'track',
	'underpass'
]);

/**
 * The steps whose `streetName` is not the name of a way: it is the floor an
 * elevator stops at, a station entrance, or the text on a sign. OpenTripPlanner
 * never has to generate those, so a sign that really says "platform" is kept.
 */
const NOT_NAMED_AFTER_A_WAY = new Set([
	'ELEVATOR',
	'ENTER_STATION',
	'EXIT_STATION',
	'FOLLOW_SIGNS'
]);

/**
 * The name a step should mention, or null when OpenTripPlanner has no real one.
 */
function realStreetName(step: ItineraryStep): string | null {
	const name = step.streetName;
	if (!name || step.bogusName) {
		return null;
	}
	const namedAfterAWay = !NOT_NAMED_AFTER_A_WAY.has(step.relativeDirection ?? '');
	if (namedAfterAWay && GENERATED_STREET_NAMES.has(name)) {
		return null;
	}
	return name;
}

/**
 * The instruction line of a walking step, e.g. "Turn left on Pike Street".
 *
 * Every kind of step has its own complete sentence, so each locale decides the
 * word order and the preposition that suits it. A name OpenTripPlanner made up
 * for a way that has none ("path", "sidewalk") is left out, so the step reads
 * "Turn left" instead of "Turn left on path".
 *
 * @param step A step of a walking leg
 * @param translate svelte-i18n's `$t`
 * @returns The instruction, or an empty string for a step with nothing to say
 */
export function walkStepInstruction(step: ItineraryStep, translate: Translate): string {
	const street = realStreetName(step);
	const message = step.relativeDirection ? STEP_MESSAGES.get(step.relativeDirection) : undefined;

	if (!message) {
		// A direction we have no sentence for (say, one a newer OTP added) is shown
		// as it arrived rather than dropped, so the step never renders blank.
		return step.relativeDirection || street || step.streetName || '';
	}
	return street
		? translate(`trip-planner.step.${message}`, { values: { street } })
		: translate(`trip-planner.step_no_street.${message}`);
}

/**
 * The compass heading of a walking step, e.g. "Southwest". A heading
 * OpenTripPlanner sends that is not one of its eight is shown as it arrived.
 *
 * @param step A step of a walking leg
 * @param translate svelte-i18n's `$t`
 * @returns The localized heading, or null when the step has none
 */
export function walkStepHeading(step: ItineraryStep, translate: Translate): string | null {
	const heading = step.absoluteDirection;
	if (!heading) {
		return null;
	}
	return directionLabel(COMPASS_CODES.get(heading) ?? heading, translate);
}
