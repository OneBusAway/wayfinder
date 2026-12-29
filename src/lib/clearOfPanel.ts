const DESKTOP_MIN_WIDTH_PX = 768;
/** As wide as `--panel-width` in app.css. */
const PANEL_WIDTH_PX = 400;
/** How much of a phone's height a half-open sheet takes, near enough. */
const SHEET_SHARE = 0.5;
/** Room left around what is fitted. */
const MARGIN_PX = 48;

export const isPhone = () => window.innerWidth < DESKTOP_MIN_WIDTH_PX;
const isPanelOnRight = () => document.documentElement.dir === 'rtl';

/**
 * Where `flyTo` should put a place so that the panel or sheet doesn't cover it. For
 * use before that's on the page; `sheetFitPadding` measures one that is.
 */
export function clearOfPanel(): { offsetX: number } | { offsetY: number } {
	if (isPhone()) return { offsetY: SHEET_SHARE / 2 };
	const offsetX = PANEL_WIDTH_PX / 2 / window.innerWidth;
	return { offsetX: isPanelOnRight() ? -offsetX : offsetX };
}

/** The same for the `fitTo` methods. */
export function clearOfPanelPadding() {
	const padding = { top: MARGIN_PX, right: MARGIN_PX, bottom: MARGIN_PX, left: MARGIN_PX };
	if (isPhone()) padding.bottom += window.innerHeight * SHEET_SHARE;
	else padding[isPanelOnRight() ? 'right' : 'left'] += PANEL_WIDTH_PX;
	return padding;
}
