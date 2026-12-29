import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import RouteItem from '../RouteItem.svelte';

vi.mock('svelte-i18n', async () => (await import('../../tests/helpers/i18n')).englishI18n);

const agencyInfo = { id: '1', name: 'Metro' };

describe('RouteItem', () => {
	test.each([
		['a long name', { shortName: '44', longName: 'Ballard' }, '44', 'Ballard'],
		[
			'a description, without a long name',
			{ shortName: '8', description: 'Mt Baker' },
			'8',
			'Mt Baker'
		],
		['blank details', { shortName: ' 1_40 ', longName: ' ', description: null }, '40', 'Route 40'],
		['a trailing underscore', { shortName: '40_' }, '40_', 'Route 40_']
	])('shows %s beside the badge', (_case, route, badge, name) => {
		render(RouteItem, { route: { id: '1_1', ...route }, onclick: vi.fn() });
		expect(screen.getByTestId('route-badge')).toHaveTextContent(badge);
		expect(screen.getByText(name)).toBeVisible();
	});

	test('writes out a name that is too long for the badge', () => {
		render(RouteItem, {
			route: { id: '1_1', shortName: 'Swift Blue', longName: 'Everett' },
			onclick: vi.fn()
		});
		expect(screen.getByText('Swift Blue - Everett')).toBeVisible();
	});

	test('says who runs a route that has no short name', () => {
		render(RouteItem, {
			route: { id: '1_1', shortName: '', longName: 'Vashon Island', type: 4, agencyInfo },
			onclick: vi.fn()
		});
		expect(screen.getByRole('button', { name: 'Vashon Island Metro' })).toBeVisible();
	});

	test.each([
		['1_40_North', 'Route 40_North'],
		['40', 'Route 40']
	])('falls back to the ID %s', (id, name) => {
		render(RouteItem, { route: { id }, onclick: vi.fn() });
		expect(screen.getByText(name)).toBeVisible();
	});

	test('hands back the route from a click or the keyboard', async () => {
		const user = userEvent.setup();
		const route = { id: '1_1', shortName: '44' };
		const onclick = vi.fn();
		render(RouteItem, { route, onclick });
		await user.click(screen.getByRole('button'));
		await user.keyboard('{Enter}');
		expect(onclick.mock.calls).toEqual([[route], [route]]);
	});
});
