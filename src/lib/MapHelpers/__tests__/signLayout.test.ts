import { faBus } from '@fortawesome/free-solid-svg-icons';
import { expect, it } from 'vitest';
import type { Stop } from '$lib/types';
import { SignLayout } from '$lib/MapHelpers/signLayout';
import { ROOMY } from '$lib/MapHelpers/signPlacement';

const marker = (id: string) => ({
	props: {
		stop: { id, lat: 47.6, lon: -122.3, name: id, routes: [{}] } as unknown as Stop,
		icon: faBus,
		placement: ROOMY
	}
});

it('places signs once after a batch of markers, and again on another zoom level', async () => {
	let zoom = 17;
	let layouts = 0;
	const markers = [marker('a'), marker('b')];
	const layout = new SignLayout(
		() => {
			layouts += 1;
			return markers;
		},
		() => zoom
	);
	layout.request();
	layout.request();
	await Promise.resolve();
	expect(layouts).toBe(1);
	expect(markers.map(({ props }) => props.placement.rise)).not.toEqual([0, 0]);

	zoom = 17.2;
	layout.zoomChanged();
	expect(layouts).toBe(1);
	zoom = 14;
	layout.zoomChanged();
	expect(layouts).toBe(2);
	expect(markers.map(({ props }) => props.placement.rise)).toEqual([null, null]);
});
