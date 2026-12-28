import { expect, test } from 'vitest';
import { ArrowUp, CornerUpLeft, CornerUpRight } from '@lucide/svelte';
import { walkStepIcon } from '../walkStepIcon';

test('points the way a step turns, or straight ahead', () => {
	expect(walkStepIcon({ distance: 10, relativeDirection: 'LEFT' })).toBe(CornerUpLeft);
	expect(walkStepIcon({ distance: 10, relativeDirection: 'RIGHT' })).toBe(CornerUpRight);
	expect(walkStepIcon({ distance: 10, relativeDirection: 'DEPART' })).toBe(ArrowUp);
	expect(walkStepIcon({ distance: 10, relativeDirection: 'SOMETHING_NEW' })).toBe(ArrowUp);
	expect(walkStepIcon({ distance: 10 })).toBe(ArrowUp);
});
