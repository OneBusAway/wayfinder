import { describe, it, expect, vi } from 'vitest';

vi.mock('$env/dynamic/public', () => ({ env: {} }));

import {
	createVehicleIconSvg,
	vehicleGlyph,
	vehicleGlyphInks,
	vehicleIconOptions,
	vehicleIconSize
} from '$lib/MapHelpers/vehicleIcon';
import { contrastRatio, mapContrastColor } from '$lib/colorUtils.js';
import { COLORS, ROUTE_FALLBACK_PALETTE } from '$lib/colors';
import { RouteType } from '$config/routeConfig';

const ORANGE = '#ffb74d';
const DARK_BLUE = '#003366';

function draw(options: Partial<Parameters<typeof createVehicleIconSvg>[0]> = {}, dark = false) {
	const markup = createVehicleIconSvg(
		{ orientation: 90, color: ORANGE, routeType: RouteType.BUS, ...options },
		dark
	);
	const svg = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement;
	const part = (name: string) => svg.querySelector(`[data-part="${name}"]`);
	return { svg, part };
}

describe('vehicleGlyphInks', () => {
	it('draws a dark gray vehicle with light windows on a light route color', () => {
		expect(vehicleGlyphInks(ORANGE)).toEqual({ body: ['#50575e', '#24282c'], windows: '#f7f8f9' });
	});

	it('draws a pale vehicle with dark windows on a dark route color', () => {
		expect(vehicleGlyphInks(DARK_BLUE)).toEqual({
			body: ['#ffffff', '#cdd3d8'],
			windows: '#33383d'
		});
	});

	it.each([false, true])('stands out from every color the map draws (dark=%s)', (dark) => {
		const colors = [
			...ROUTE_FALLBACK_PALETTE.map((pair) => pair[dark ? 'dark' : 'light']),
			...['#000000', '#003366', '#007BFF', '#fdb71a', '#ffffff', '#ffff00'].map(
				(color) => mapContrastColor(color, { dark })!
			)
		];
		for (const color of colors) {
			const { body, windows } = vehicleGlyphInks(color);
			const middle = body[0] === '#ffffff' ? '#e6e9eb' : '#3a4046';
			expect(contrastRatio(middle, color), color).toBeGreaterThanOrEqual(2.8);
			expect(contrastRatio(middle, windows), color).toBeGreaterThanOrEqual(4.5);
		}
	});
});

describe('vehicleGlyph', () => {
	it.each([RouteType.BUS, RouteType.LIGHT_RAIL, RouteType.RAIL, RouteType.FERRY])(
		'separates the body of route type %s from its windows',
		(type) => {
			const { body, windows } = vehicleGlyph(type);
			expect(body).toMatch(/^m/i);
			expect(windows).toMatch(/^m/i);
			expect(windows.length).toBeLessThan(body.length);
		}
	);

	it('falls back to a bus for an unknown type', () => {
		expect(vehicleGlyph(undefined)).toEqual(vehicleGlyph(RouteType.BUS));
	});
});

describe('createVehicleIconSvg', () => {
	it('fills a pointed disc with the route color', () => {
		const { part } = draw();
		expect(part('body')!.getAttribute('fill')).toBe(ORANGE);
		expect(part('body')!.getAttribute('d')).toContain('-22.5');
	});

	it.each([
		[0, 90],
		[90, 0],
		[180, 270],
		[45, 45],
		[100, 350]
	])('points along the exact heading for orientation %s', (orientation, heading) => {
		expect(draw({ orientation }).part('heading')!.getAttribute('transform')).toBe(
			`rotate(${heading})`
		);
	});

	it.each([null, undefined, Number.NaN, Infinity])(
		'is a plain disc when the heading is %s',
		(orientation) => {
			expect(draw({ orientation }).part('body')!.getAttribute('d')).not.toContain('-22.5');
		}
	);

	it('rings the disc so it stands out from a dark and a light map', () => {
		const dark = draw({}, true);
		expect(dark.part('body')!.getAttribute('stroke')).toBe('#ffffff');
		expect(dark.part('casing')!.getAttribute('stroke')).toBe('#16191c');
		const light = draw();
		expect(light.part('body')!.getAttribute('stroke')).toBe('#14181a');
		expect(light.part('casing')!.getAttribute('stroke')).toBe('#ffffff');
	});

	it.each([false, true])(
		'is hollow, with no heading, once its signal is lost (dark=%s)',
		(dark) => {
			const { part } = draw({ isStale: true }, dark);
			expect(part('body')!.getAttribute('d')).not.toContain('-22.5');
			expect(part('body')!.getAttribute('fill')).toBe(dark ? '#16191c' : '#ffffff');
			expect(part('body')!.getAttribute('stroke')).toBe(ORANGE);
			expect(part('glyph')!.getAttribute('fill')).toBe(ORANGE);
			expect(part('windows')).toBeNull();
		}
	);

	it('pulses in the route color only while selected', () => {
		expect(draw().part('pulse')).toBeNull();
		expect(draw({ emphasis: 'pointed' }).part('pulse')).toBeNull();
		const pulse = draw({ emphasis: 'selected' }).part('pulse')!;
		expect(pulse.getAttribute('fill')).toBe(ORANGE);
		expect(draw({ emphasis: 'selected' }).svg.querySelector('style')!.textContent).toContain(
			'prefers-reduced-motion'
		);
	});

	it('fades only while another vehicle is selected', () => {
		expect(draw().part('vehicle')!.getAttribute('opacity')).toBe('1');
		expect(draw({ emphasis: 'faded' }).part('vehicle')!.getAttribute('opacity')).toBe('0.6');
	});
});

describe('vehicleIconSize', () => {
	it('grows for the pointed and selected vehicle and shrinks for the others', () => {
		const [faded, normal, pointed, selected] = (
			['faded', 'normal', 'pointed', 'selected'] as const
		).map((emphasis) => vehicleIconSize(emphasis));
		expect(faded).toBeLessThan(normal);
		expect(normal).toBeLessThan(pointed);
		expect(pointed).toBeLessThan(selected);
	});

	it('is the size the SVG draws at', () => {
		const { svg } = draw({ emphasis: 'selected' });
		expect(svg.getAttribute('width')).toBe(String(vehicleIconSize('selected')));
	});
});

describe('vehicleIconOptions', () => {
	const now = Date.now();

	it('grays out a vehicle without real-time data', () => {
		expect(vehicleIconOptions({ predicted: false }, RouteType.BUS, 'normal', ORANGE).color).toBe(
			COLORS.VEHICLE_REAL_TIME_OFF
		);
	});

	it('marks a vehicle that stopped reporting as stale', () => {
		const status = { predicted: true, lastUpdateTime: now - 10 * 60_000 };
		expect(vehicleIconOptions(status, RouteType.BUS, 'normal', ORANGE)).toMatchObject({
			color: ORANGE,
			isStale: true
		});
	});
});
