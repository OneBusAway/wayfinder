import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

interface MapViewProps {
	mapProvider: object;
	onMapShown: () => void;
	onMapFailed: (reloadStreets?: () => void) => void;
}

const { mapViews, createMapProvider } = vi.hoisted(() => ({
	mapViews: [] as MapViewProps[],
	createMapProvider: vi.fn(() => ({}))
}));
vi.mock('$components/map/MapView.svelte', () => ({
	default: (_anchor: unknown, props: MapViewProps) => {
		mapViews.push(props);
		return {};
	}
}));
vi.mock('$lib/mapProviderFactory.js', () => ({ createMapProvider }));

import MapContainer from '$components/MapContainer.svelte';

const reload = vi.fn();

beforeEach(() => {
	mapViews.length = 0;
	vi.clearAllMocks();
	vi.stubGlobal('location', { ...window.location, reload });
	vi.stubGlobal('navigator', { onLine: true });
});

function renderMap(props = {}) {
	return render(MapContainer, { props: { handleStopMarkerSelect: vi.fn(), ...props } });
}

test('keeps the map out of sight until there is something to see', async () => {
	renderMap();
	expect(screen.getByTestId('map')).toHaveClass('invisible');
	expect(screen.getByText('map.loading_slow').parentElement).toHaveClass('shown-when-slow');

	mapViews[0].onMapShown();
	expect(await screen.findByText('map.loaded')).toBeInTheDocument();
	expect(screen.getByTestId('map')).not.toHaveClass('invisible');
	expect(screen.queryByText('map.loading_slow')).toBeNull();
});

test('offers to reload a page that is slow', async () => {
	renderMap();
	await fireEvent.click(screen.getByText('map.reload'));
	expect(reload).toHaveBeenCalledOnce();
});

test('asks again for only the streets when they are all that is missing', async () => {
	renderMap();
	const reloadStreets = vi.fn();
	for (let attempt = 1; attempt <= 3; attempt++) {
		mapViews[0].onMapFailed(reloadStreets);
		expect(await screen.findByRole('alert')).toHaveTextContent('map.load_failed');
		await fireEvent.click(screen.getByText('search.retry'));
		expect(reloadStreets).toHaveBeenCalledTimes(attempt);
		expect(screen.queryByRole('alert')).toBeNull();
	}
	mapViews[0].onMapShown();
	expect(await screen.findByText('map.loaded')).toBeInTheDocument();
	expect(mapViews).toHaveLength(1);
	expect(createMapProvider).toHaveBeenCalledOnce();
	expect(reload).not.toHaveBeenCalled();
});

test('reloads the page for a map that never started', async () => {
	renderMap();
	mapViews[0].onMapFailed();
	await fireEvent.click(await screen.findByText('search.retry'));
	expect(reload).toHaveBeenCalledOnce();
});

test('never leaves the page while offline', async () => {
	vi.stubGlobal('navigator', { onLine: false });
	renderMap();
	mapViews[0].onMapFailed();
	await fireEvent.click(await screen.findByText('search.retry'));
	expect(screen.queryByRole('alert')).toBeNull();
	expect(await screen.findByRole('alert')).toHaveTextContent('map.load_failed');
	expect(reload).not.toHaveBeenCalled();
});
