import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { get } from 'svelte/store';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import FavoritesSheet from '../FavoritesSheet.svelte';
import { favorites } from '$stores/favoritesStore';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const STOP = {
	type: 'stop',
	id: '1_75403',
	name: 'Pine St',
	code: '75403',
	direction: 'N',
	lat: 47.6,
	lon: -122.3
};
const ROUTE = {
	type: 'route',
	id: '1_10',
	shortName: '10',
	description: 'Capitol Hill',
	routeType: 3,
	color: '0066CC'
};
const closePane = vi.fn();
const onStopClick = vi.fn();
const onRouteClick = vi.fn();
const renderSheet = () => render(FavoritesSheet, { closePane, onStopClick, onRouteClick });

beforeEach(() => {
	vi.clearAllMocks();
	favorites.clearAll();
});

describe('FavoritesSheet', () => {
	test('says how to save something when there is nothing yet', () => {
		renderSheet();
		expect(screen.getByText('No favorites yet')).toBeInTheDocument();
		expect(
			screen.getByText('Tap the star on a stop or route to save it here.')
		).toBeInTheDocument();
	});

	test('opens saved stops and routes', async () => {
		favorites.add(STOP);
		favorites.add(ROUTE);
		const user = userEvent.setup();
		renderSheet();
		expect(screen.getByText('Stop 75403, northbound')).toBeInTheDocument();
		expect(screen.getByTestId('route-badge')).toHaveTextContent('10');
		expect(screen.getByTestId('route-badge')).toHaveStyle('background-color: rgb(0, 102, 204)');
		await user.click(screen.getByRole('button', { name: 'Pine St Stop 75403, northbound' }));
		expect(onStopClick).toHaveBeenCalledWith(expect.objectContaining({ id: '1_75403' }));
		await user.click(screen.getByRole('button', { name: '10 Capitol Hill' }));
		expect(onRouteClick).toHaveBeenCalledWith(expect.objectContaining({ id: '1_10' }));
	});

	test('names a route by its long name, or its ID', () => {
		favorites.add({ type: 'route', id: '95_73', longName: 'Bainbridge Island' });
		favorites.add({ type: 'route', id: '95_74' });
		renderSheet();
		expect(screen.getByRole('button', { name: 'Bainbridge Island' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'Route 74' })).toBeInTheDocument();
	});

	test('takes one off the list with its star, without opening it', async () => {
		favorites.add(STOP);
		renderSheet();
		await userEvent.click(screen.getByRole('button', { name: 'Remove Pine St from favorites' }));
		expect(get(favorites)).toEqual([]);
		expect(onStopClick).not.toHaveBeenCalled();
		expect(screen.getByText('No favorites yet')).toBeInTheDocument();
	});

	test('goes back with its one button', async () => {
		renderSheet();
		await userEvent.click(screen.getByRole('button', { name: 'Back' }));
		expect(closePane).toHaveBeenCalledOnce();
	});
});
