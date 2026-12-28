/* eslint-disable no-restricted-syntax */
import { writable } from 'svelte/store';

/**
 * @typedef {Object} ClearRecentSearchesDialogState
 * @property {boolean} open
 * @property {(() => void) | null} onConfirm
 * @property {HTMLElement | null} returnFocusTo
 */

/** @type {ClearRecentSearchesDialogState} */
const closedState = {
	open: false,
	onConfirm: null,
	returnFocusTo: null
};

export const clearRecentSearchesDialog = writable(closedState);

export function openClearRecentSearchesDialog({ onConfirm, returnFocusTo }) {
	clearRecentSearchesDialog.set({
		open: true,
		onConfirm,
		returnFocusTo
	});
}

export function closeClearRecentSearchesDialog() {
	/** @type {HTMLElement | null} */
	let returnFocusTo = null;
	clearRecentSearchesDialog.update((state) => {
		returnFocusTo = state.returnFocusTo;
		return closedState;
	});
	return returnFocusTo;
}
