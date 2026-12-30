const isLeaving = (element: Element) => element.closest('[inert]') !== null;
/** Whether it can have the focus: something hidden or disabled ignores being given it. */
const isAvailable = (element: Element) =>
	!isLeaving(element) &&
	!element.matches(':disabled') &&
	// Older browsers and jsdom don't have it.
	(element.checkVisibility?.({ visibilityProperty: true }) ?? true);

function firstAvailable(selector: string) {
	return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(isAvailable);
}

/**
 * Moves the focus to the panel that has just opened, which also has a screen reader say
 * what it is. Going back, that's to what had opened the panel now closed, if it can
 * have it. What opens a panel says so in `data-opens`.
 */
export function focusPanel(closedId: string) {
	const active = document.activeElement;
	// A dialog has the focus for itself, and a panel can have put it somewhere already.
	if (active?.closest('[role="dialog"]')) return;
	if (active?.closest('[data-panel]') && !isLeaving(active)) return;
	const target =
		firstAvailable(`[data-opens="${CSS.escape(closedId)}"]`) ??
		firstAvailable('[data-panel-heading]');
	target?.focus({ preventScroll: true });
}
