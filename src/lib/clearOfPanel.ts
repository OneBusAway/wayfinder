const DESKTOP_MIN_WIDTH_PX = 768;
/** As wide as the side panel in MapExperience. */
const PANEL_WIDTH_PX = 400;
/** Halfway up the map left above a half-open sheet. */
const PHONE_OFFSET_Y = 0.25;

/** Where `flyTo` should put a place so that the panel or sheet doesn't cover it. */
export function clearOfPanel(): { offsetX: number } | { offsetY: number } {
	if (window.innerWidth < DESKTOP_MIN_WIDTH_PX) return { offsetY: PHONE_OFFSET_Y };
	const offsetX = PANEL_WIDTH_PX / 2 / window.innerWidth;
	return { offsetX: document.documentElement.classList.contains('rtl') ? -offsetX : offsetX };
}
