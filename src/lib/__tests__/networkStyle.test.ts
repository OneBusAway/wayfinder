import { describe, expect, it } from 'vitest';
import { networkDot, networkLineStyle, restyledDots } from '$lib/network/style';

const bus = { id: 'r_40', color: '1565C0', isBus: true };
const rail = { id: 'r_1', color: '28813F', isBus: false };
const none = { matched: null, pointed: null };

describe('networkLineStyle', () => {
	it('draws rail heavier and fuller than a bus', () => {
		const busLine = networkLineStyle(bus, none, false);
		const railLine = networkLineStyle(rail, none, false);
		expect(railLine.weight).toBeGreaterThan(busLine.weight);
		expect(railLine.opacity).toBeGreaterThan(busLine.opacity);
		expect(railLine.color).toBe('#28813f');
	});

	it('gives a route without a color one that shows in either theme', () => {
		const light = networkLineStyle({ ...bus, color: null }, none, false);
		const dark = networkLineStyle({ ...bus, color: null }, none, true);
		expect(light.color).toMatch(/^#[0-9a-f]{6}$/);
		expect(dark.color).not.toBe(light.color);
	});

	it('fades what a search leaves out', () => {
		const emphasis = { matched: new Set(['r_1']), pointed: null };
		expect(networkLineStyle(rail, emphasis, false).opacity).toBe(1);
		expect(networkLineStyle(bus, emphasis, false).opacity).toBeLessThan(0.2);
	});

	it('lifts the pointed route over the rest, searched for or not', () => {
		const emphasis = { matched: new Set(['r_1']), pointed: 'r_40' };
		const pointed = networkLineStyle(bus, emphasis, false);
		expect(pointed.opacity).toBe(1);
		expect(pointed.weight).toBeGreaterThan(networkLineStyle(bus, none, false).weight);
		expect(networkLineStyle(rail, emphasis, false).opacity).toBeLessThan(0.2);
	});
});

describe('networkDot', () => {
	it('fades with its route', () => {
		const at = { lat: 47.6, lon: -122.3 };
		const emphasis = { matched: null, pointed: 'r_1' };
		expect(networkDot(at, rail, emphasis, false)).toMatchObject({ ...at, opacity: 1 });
		expect(networkDot(at, bus, emphasis, false).opacity).toBeLessThan(0.2);
	});
});

describe('restyledDots', () => {
	const dot = { lat: 47.6, lon: -122.3, color: '#ff0000', radius: 4, opacity: 1 };
	const other = { ...dot, lat: 47.7 };

	it('finds the dots that only look different', () => {
		expect(restyledDots([dot, other], [dot, { ...other, opacity: 0.1 }])).toEqual([1]);
		expect(restyledDots([dot], [{ ...dot }])).toEqual([]);
	});

	it('has all of them drawn again when any has moved, come or gone', () => {
		expect(restyledDots([dot, other], [dot, { ...other, lon: -122 }])).toBeNull();
		expect(restyledDots([dot], [dot, other])).toBeNull();
		expect(restyledDots([dot], [])).toBeNull();
	});
});
