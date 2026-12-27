import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import RouteModal from '../RouteModal.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const stop = (id: string) => ({ id, name: `Stop ${id}`, code: id, lat: 47.6, lon: -122.3 });
const north = { name: 'Ballard', stops: [stop('1'), stop('2'), stop('3')] };
const south = { name: 'Downtown', stops: [stop('3'), stop('4')] };
const route = {
	id: '1_44',
	shortName: '44',
	longName: 'Ballard - University District',
	description: 'By way of Wallingford',
	type: 3
};
const mapProvider = { flyTo: vi.fn(), openStopMarker: vi.fn() };
const closePane = vi.fn();
const onStopSelect = vi.fn();

function renderRoute(props = {}) {
	return render(RouteModal, {
		selectedRoute: route,
		stops: [...north.stops, stop('4')],
		directions: [north, south],
		mapProvider,
		closePane,
		onStopSelect,
		...props
	} as never);
}

const stopNames = () =>
	within(screen.getByRole('list'))
		.getAllByRole('button')
		.map((button) => button.textContent?.trim());

beforeEach(() => vi.clearAllMocks());

describe('RouteModal', () => {
	test('is headed by the route, with its star', () => {
		renderRoute();
		expect(
			screen.getByRole('heading', { level: 2, name: 'Ballard - University District' })
		).toBeInTheDocument();
		expect(screen.getByTestId('route-badge')).toHaveTextContent('44');
		expect(screen.getByText('By way of Wallingford')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Add to favorites' })).toBeInTheDocument();
	});

	test('goes back with its one button, or Escape', async () => {
		const user = userEvent.setup();
		renderRoute();
		expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Back' }));
		await user.keyboard('{Escape}');
		expect(closePane).toHaveBeenCalledTimes(2);
	});

	test('lists one direction at a time', async () => {
		const user = userEvent.setup();
		renderRoute();
		expect(stopNames()).toEqual(['Stop 1', 'Stop 2', 'Stop 3']);
		const directions = screen.getByRole('group', { name: 'Direction' });
		await user.click(within(directions).getByRole('radio', { name: 'Downtown' }));
		expect(stopNames()).toEqual(['Stop 3', 'Stop 4']);
		// Picking it again must not leave no direction picked.
		await user.click(within(directions).getByRole('radio', { name: 'Downtown' }));
		expect(within(directions).getByRole('radio', { name: 'Downtown' })).toBeChecked();
	});

	test.each([[[]], [[north]]])('lists every stop when there is no choice to make', (directions) => {
		renderRoute({ directions });
		expect(screen.queryByRole('group')).not.toBeInTheDocument();
		expect(stopNames()).toHaveLength(4);
	});

	test('shows a stop on the map first, and then offers its arrivals', async () => {
		const user = userEvent.setup();
		renderRoute();
		expect(screen.queryByRole('button', { name: 'See Arrivals' })).not.toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: 'Stop 2' }));
		expect(mapProvider.flyTo).toHaveBeenCalledWith(47.6, -122.3, 18, {
			animate: false,
			offsetX: expect.any(Number)
		});
		expect(mapProvider.openStopMarker).toHaveBeenCalledWith(expect.objectContaining({ id: '2' }));
		expect(onStopSelect).not.toHaveBeenCalled();
		await user.click(screen.getByRole('button', { name: 'See Arrivals' }));
		expect(onStopSelect).toHaveBeenCalledWith(expect.objectContaining({ id: '2' }));
	});

	test('on a phone, shows the stop above the sheet, with nothing in front of it', async () => {
		vi.stubGlobal('innerWidth', 390);
		renderRoute();
		await userEvent.click(screen.getByRole('button', { name: 'Stop 2' }));
		vi.unstubAllGlobals();
		expect(mapProvider.flyTo).toHaveBeenCalledWith(47.6, -122.3, 18, {
			animate: false,
			offsetY: 0.25
		});
		expect(mapProvider.openStopMarker).not.toHaveBeenCalled();
	});

	test('starts again when another route takes its place', async () => {
		const user = userEvent.setup();
		const { rerender } = renderRoute();
		await user.click(screen.getByRole('radio', { name: 'Downtown' }));
		await user.click(screen.getByRole('button', { name: 'Stop 4' }));
		await rerender({ selectedRoute: { ...route, id: '1_45' } } as never);
		expect(screen.getByRole('radio', { name: 'Ballard' })).toBeChecked();
		expect(screen.queryByRole('button', { name: 'See Arrivals' })).not.toBeInTheDocument();
	});

	test('copes without a route or its details', () => {
		const { unmount } = renderRoute({ selectedRoute: null, stops: null, directions: [] });
		expect(screen.queryByRole('button', { name: 'Add to favorites' })).not.toBeInTheDocument();
		unmount();
		renderRoute({ selectedRoute: { id: '1_44', shortName: '44' } });
		expect(screen.getByRole('heading', { name: 'Route 44' })).toBeInTheDocument();
	});
});
