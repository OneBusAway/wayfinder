import { env } from '$env/dynamic/public';
import { contrastRatio } from '$lib/colorUtils.js';
import { COLORS } from '$lib/colors';
import { toDirection } from '$lib/mathUtils';
import { isStaleVehicle } from '$lib/vehicleFreshness';
import { prioritizedRouteTypeForDisplay, RouteType } from '$config/routeConfig';

/**
 * How much a vehicle stands out: `pointed` while the rider points at it or its
 * arrival, `selected` once they pick it, and `faded` while another one is.
 */
export type VehicleEmphasis = 'normal' | 'pointed' | 'selected' | 'faded';

export interface VehicleIconOptions {
	/** As OneBusAway gives it: degrees counterclockwise from east. */
	orientation?: number | null;
	color?: string;
	routeType?: number;
	emphasis?: VehicleEmphasis;
	/** It has stopped reporting, so this is only where it was last seen. */
	isStale?: boolean;
}

interface VehicleStatus {
	orientation?: number;
	predicted?: boolean;
	lastUpdateTime?: number;
}

const DEFAULT_COLOR = '#007BFF';

/** The disc is 15 in radius. This leaves room for its point, rings and pulse. */
const HALF = 28;
const GLYPH_WIDTH = 17;

const SCALE: Record<VehicleEmphasis, number> = {
	faded: 0.8,
	normal: 1,
	pointed: 1.18,
	selected: 1.3
};
const FADED_OPACITY = 0.6;

const DISC = 'M0 -15A15 15 0 1 1 0 15A15 15 0 1 1 0 -15Z';
/** The disc, drawn out to a small point at the top. */
const POINTED_DISC =
	'M0 -22.5C1.1 -22.5 1.6 -21.8 2.2 -20.7L6 -13.75A15 15 0 1 1 -6 -13.75L-2.2 -20.7C-1.6 -21.8 -1.1 -22.5 0 -22.5Z';

/** A ring in one shade and a casing in the other, to show on any map. */
const EDGES = {
	light: { ring: '#14181a', casing: '#ffffff' },
	dark: { ring: '#ffffff', casing: '#16191c' }
};

export interface GlyphInks {
	/** Top and bottom of a vertical gradient. */
	body: [string, string];
	windows: string;
}

const DARK_INKS: GlyphInks = { body: ['#50575e', '#24282c'], windows: '#f7f8f9' };
const PALE_INKS: GlyphInks = { body: ['#ffffff', '#cdd3d8'], windows: '#33383d' };
const DARK_INK_MIDDLE = '#3a4046';
const MIN_GLYPH_CONTRAST = 2.8;

/** The colors of the vehicle drawn on a route color: dark, unless it would be lost there. */
export function vehicleGlyphInks(routeColor: string): GlyphInks {
	return contrastRatio(DARK_INK_MIDDLE, routeColor) >= MIN_GLYPH_CONTRAST ? DARK_INKS : PALE_INKS;
}

export interface VehicleGlyph {
	width: number;
	height: number;
	body: string;
	/** What shows through the holes in the body: windows and headlights. */
	windows: string;
}

/** The ferry's cabin isn't a hole of its own in the icon, so its window is drawn. */
const FERRY_WINDOW = 'M128 192l0 96 320 0 0-96z';

export function vehicleGlyph(routeType?: number): VehicleGlyph {
	const [width, height, , , path] = prioritizedRouteTypeForDisplay(routeType as number).icon;
	const body = Array.isArray(path) ? path.join('') : path;
	const windows =
		routeType === RouteType.FERRY ? FERRY_WINDOW : body.slice(body.search(/z/i) + 1).trim();
	return { width, height, body, windows };
}

/** How wide and high the marker's picture is, in pixels. */
export function vehicleIconSize(emphasis: VehicleEmphasis = 'normal'): number {
	return Math.round(HALF * 2 * SCALE[emphasis]);
}

/**
 * How a vehicle should look, whichever map draws it. Everything but the theme,
 * so a marker can keep this and be redrawn when the theme changes.
 */
export function vehicleIconOptions(
	status: VehicleStatus,
	routeType: number | undefined,
	emphasis: VehicleEmphasis = 'normal',
	routeColor?: string | null
): VehicleIconOptions {
	return {
		orientation: status.orientation,
		color: status.predicted ? routeColor || undefined : COLORS.VEHICLE_REAL_TIME_OFF,
		routeType,
		emphasis,
		isStale: isStaleVehicle(status)
	};
}

/** The icon for `vehicleIconOptions`, as an image URL. */
export function vehicleIconUrl(options: VehicleIconOptions, dark: boolean): string {
	return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(createVehicleIconSvg(options, dark))}`;
}

export function createVehicleIconSvg(
	{
		orientation,
		color = DEFAULT_COLOR,
		routeType,
		emphasis = 'normal',
		isStale = false
	}: VehicleIconOptions,
	dark: boolean
): string {
	const edges = EDGES[dark ? 'dark' : 'light'];
	const heading = isStale ? null : toDirection(orientation);
	const shape = heading === null ? DISC : POINTED_DISC;
	// A vehicle that went quiet is a hollow ring, so it can't pass for a live one.
	const [fill, ring] = isStale ? [edges.casing, color] : [color, edges.ring];
	const size = vehicleIconSize(emphasis);
	const isSelected = emphasis === 'selected';

	return `<svg width="${size}" height="${size}" viewBox="${-HALF} ${-HALF} ${HALF * 2} ${HALF * 2}" xmlns="http://www.w3.org/2000/svg">
		${isSelected ? pulse(env.PUBLIC_COLOR_VEHICLE_HIGHLIGHT || color) : ''}
		<g data-part="vehicle" opacity="${emphasis === 'faded' ? FADED_OPACITY : 1}">
			<g data-part="heading" transform="rotate(${heading ?? 0})" stroke-linejoin="round">
				<path data-part="casing" d="${shape}" fill="none" stroke="${edges.casing}" stroke-width="8"/>
				<path data-part="body" d="${shape}" fill="${fill}" stroke="${ring}" stroke-width="4.5" paint-order="stroke"/>
			</g>
			${glyph(routeType, isStale ? null : vehicleGlyphInks(color), color)}
		</g>
	</svg>`;
}

function pulse(color: string): string {
	return `<style>
			@keyframes pulse { 50% { transform: scale(1.22); opacity: 0.16; } }
			[data-part='pulse'] { animation: pulse 2.4s ease-in-out infinite; }
			@media (prefers-reduced-motion: reduce) { [data-part='pulse'] { animation: none; } }
		</style>
		<circle data-part="pulse" r="22" fill="${color}" opacity="0.32"/>`;
}

function glyph(routeType: number | undefined, inks: GlyphInks | null, flatColor: string): string {
	const { width, height, body, windows } = vehicleGlyph(routeType);
	const scale = GLYPH_WIDTH / width;
	const place = `translate(${-GLYPH_WIDTH / 2} ${(-height * scale) / 2}) scale(${scale})`;
	if (!inks) {
		return `<path data-part="glyph" transform="${place}" d="${body}" fill="${flatColor}"/>`;
	}
	// The outline closes the hairline gap between a window and the body around it.
	return `<defs><linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="${inks.body[0]}"/><stop offset="1" stop-color="${inks.body[1]}"/>
			</linearGradient></defs>
			<g transform="${place}">
				<path data-part="windows" d="${windows}" fill="${inks.windows}" stroke="${inks.windows}" stroke-width="14"/>
				<path data-part="glyph" d="${body}" fill="url(#body)"/>
			</g>`;
}
