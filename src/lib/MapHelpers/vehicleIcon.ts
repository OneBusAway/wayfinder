import { env } from '$env/dynamic/public';
import { contrastRatio, darkenColor, lightenColor, readableOn } from '$lib/colorUtils.js';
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

/** The cone reaches this far from the middle, so the picture is much larger than the disc. */
const HALF = 48;
const DISC_RADIUS = 14;
const RING_WIDTH = 3;
const CONE_LENGTH = 46;
/** Degrees to either side of the way it's heading. */
const CONE_SPREAD = 33;
const GLYPH_SIZE = 15.5;

const SCALE: Record<VehicleEmphasis, number> = {
	faded: 0.8,
	normal: 1,
	pointed: 1.18,
	selected: 1.3
};
const FADED_OPACITY = 0.6;

/** The ground the route's line fades into under the cone, and the paper of a hollow disc. */
const THEMES = {
	light: { ground: '#f2f3f0', paper: '#ffffff' },
	dark: { ground: '#1d2125', paper: '#16191c' }
};
/** Black on a disc is this dark gray, as in the app's text. */
const DARK_INK = '#16191c';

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
 * How far from its middle a vehicle can be pressed: its disc, but not the cone,
 * which lies over the stops and streets ahead of it.
 */
export function vehicleHitRadius(emphasis: VehicleEmphasis = 'normal'): number {
	return Math.round((DISC_RADIUS + RING_WIDTH) * SCALE[emphasis]);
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
	const { ground, paper } = THEMES[dark ? 'dark' : 'light'];
	const heading = isStale ? null : toDirection(orientation);
	// A vehicle that went quiet is a hollow ring, so it can't pass for a live one.
	const [fill, ring, ink] = isStale ? [paper, color, color] : [color, '#ffffff', inkOn(color)];
	const size = vehicleIconSize(emphasis);

	return `<svg width="${size}" height="${size}" viewBox="${-HALF} ${-HALF} ${HALF * 2} ${HALF * 2}" xmlns="http://www.w3.org/2000/svg">
		${emphasis === 'selected' ? pulse(env.PUBLIC_COLOR_VEHICLE_HIGHLIGHT || color) : ''}
		<g data-part="vehicle" opacity="${emphasis === 'faded' ? FADED_OPACITY : 1}">
			${heading === null ? '' : cone(heading, color, ground, dark)}
			<circle cy="1" r="${DISC_RADIUS + RING_WIDTH + 1.2}" fill="#000000" opacity="0.12"/>
			<circle cy="0.5" r="${DISC_RADIUS + RING_WIDTH + 0.6}" fill="#000000" opacity="0.2"/>
			<circle data-part="ring" r="${DISC_RADIUS + RING_WIDTH}" fill="${ring}"/>
			<circle data-part="body" r="${DISC_RADIUS}" fill="${fill}"/>
			${glyph(routeType, ink)}
		</g>
	</svg>`;
}

const inkOn = (color: string) => (readableOn(color) === '#ffffff' ? '#ffffff' : DARK_INK);

/**
 * A beam of light showing which way it's heading. The vehicle sits on a line of its
 * own color, so the line fades into the ground beneath the beam, and the beam is a
 * deeper shade, or on a dark map a paler one.
 */
function cone(heading: number, color: string, ground: string, dark: boolean): string {
	const angle = (CONE_SPREAD * Math.PI) / 180;
	const x = (CONE_LENGTH * Math.sin(angle)).toFixed(2);
	const y = (-CONE_LENGTH * Math.cos(angle)).toFixed(2);
	const shape = `M0 0L-${x} ${y}A${CONE_LENGTH} ${CONE_LENGTH} 0 0 1 ${x} ${y}Z`;
	const beam = dark ? lightenColor(color, 0.55) : darkenColor(color, 0.36);
	const gradient = (id: string, stops: string) =>
		`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${CONE_LENGTH}">${stops}</radialGradient>`;
	const stop = (offset: number, fill: string, opacity: number) =>
		`<stop offset="${offset}" stop-color="${fill}" stop-opacity="${opacity}"/>`;
	return `<defs>
				${gradient('ground', stop(0.7, ground, 0.94) + stop(1, ground, 0))}
				${gradient('beam', stop(0.34, beam, 0.95) + stop(0.65, beam, 0.62) + stop(1, beam, 0))}
			</defs>
			<g data-part="heading" transform="rotate(${heading})">
				<path d="${shape}" fill="url(#ground)"/>
				<path data-part="cone" d="${shape}" fill="url(#beam)"/>
			</g>`;
}

function pulse(color: string): string {
	return `<style>
			@keyframes pulse { 50% { transform: scale(1.2); opacity: 0.16; } }
			[data-part='pulse'] { animation: pulse 2.4s ease-in-out infinite; }
			@media (prefers-reduced-motion: reduce) { [data-part='pulse'] { animation: none; } }
		</style>
		<circle data-part="pulse" r="25" fill="${color}" opacity="0.3"/>`;
}

function glyph(routeType: number | undefined, ink: string): string {
	const { width, height, body } = vehicleGlyph(routeType);
	const scale = GLYPH_SIZE / Math.max(width, height * 0.94);
	return `<path data-part="glyph" transform="translate(${(-width * scale) / 2} ${(-height * scale) / 2}) scale(${scale})" d="${body}" fill="${ink}"/>`;
}
