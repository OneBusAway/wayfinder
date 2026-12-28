import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

interface MapViewProps {
	mapProvider: object;
	onMapShown: () => void;
	onMapFailed: () => void;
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

test('starts a failed map over in place, then with a fresh page', async () => {
	const onRetry = vi.fn();
	renderMap({ onRetry });
	mapViews[0].onMapFailed();
	expect(await screen.findByRole('alert')).toHaveTextContent('map.load_failed');

	await fireEvent.click(screen.getByText('search.retry'));
	expect(onRetry).toHaveBeenCalledOnce();
	expect(createMapProvider).toHaveBeenCalledTimes(2);
	expect(screen.queryByRole('alert')).toBeNull();
	expect(reload).not.toHaveBeenCalled();

	mapViews.at(-1)?.onMapFailed();
	await fireEvent.click(await screen.findByText('search.retry'));
	expect(reload).toHaveBeenCalledOnce();
});

test('never leaves the page while offline', async () => {
	vi.stubGlobal('navigator', { onLine: false });
	renderMap();
	for (let attempt = 0; attempt < 2; attempt++) {
		mapViews.at(-1)?.onMapFailed();
		await fireEvent.click(await screen.findByText('search.retry'));
	}
	expect(createMapProvider).toHaveBeenCalledTimes(3);
	expect(reload).not.toHaveBeenCalled();
});
