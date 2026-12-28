import {
	ArrowUp,
	ArrowUpDown,
	ArrowUpLeft,
	ArrowUpRight,
	CornerUpLeft,
	CornerUpRight,
	LogIn,
	LogOut,
	Redo2,
	RotateCcw,
	RotateCw,
	Signpost,
	Undo2
} from '@lucide/svelte';
import type { ItineraryStep } from '$lib/types';

/** Left is left in every language, so none of these turn around in right-to-left ones. */
const ICONS = new Map([
	['HARD_LEFT', CornerUpLeft],
	['LEFT', CornerUpLeft],
	['SLIGHTLY_LEFT', ArrowUpLeft],
	['SLIGHTLY_RIGHT', ArrowUpRight],
	['RIGHT', CornerUpRight],
	['HARD_RIGHT', CornerUpRight],
	['CIRCLE_CLOCKWISE', RotateCw],
	['CIRCLE_COUNTERCLOCKWISE', RotateCcw],
	['ELEVATOR', ArrowUpDown],
	['UTURN_LEFT', Undo2],
	['UTURN_RIGHT', Redo2],
	['ENTER_STATION', LogIn],
	['EXIT_STATION', LogOut],
	['FOLLOW_SIGNS', Signpost]
]);

/** The turn a walking step takes; straight ahead when it takes none. */
export function walkStepIcon(step: ItineraryStep) {
	return ICONS.get(step.relativeDirection ?? '') ?? ArrowUp;
}
