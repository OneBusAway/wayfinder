import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { createRawSnippet } from 'svelte';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import StopPage from '../StopPage.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const stop = {
	id: '1_75403',
	name: 'Pine St & 3rd Ave',
	code: '75403',
	direction: 'N',
	lat: 47.6105,
	lon: -122.3363,
	routeIds: ['1_101', '1_102', '1_100']
};

const routes = [
	{ id: '1_100', shortName: '8', color: '28813F', type: 3, description: 'Mt Baker - Uptown' },
	{ id: '1_101', shortName: '10', type: 3, longName: 'Capitol Hill' },
	{
		id: '1_102',
		shortName: 'C Line',
		type: 3,
		longName: 'C-Line Rapid Ride',
		description: 'Westwood Village - Downtown Seattle'
	},
	{ id: '1_999', shortName: '99', type: 3 }
];

const children = createRawSnippet(() => ({ render: () => '<p>Rows</p>' }));

function renderPage(props: Record<string, unknown> = {}) {
	return render(StopPage, { props: { current: 'arrivals', stop, routes, children, ...props } });
}

const routeList = () => screen.getByRole('list', { name: 'Routes' });
const option = (name: RegExp) => within(routeList()).getByRole('link', { name });

describe('StopPage', () => {
	beforeEach(() => {
		localStorage.clear();
	});

	test('names the stop, with its favorite button outside the heading', () => {
		renderPage();

		const heading = screen.getByRole('heading', { level: 1 });
		expect(heading).toHaveAccessibleName('Pine St & 3rd Ave');
		expect(heading).not.toContainElement(screen.getByRole('button', { name: 'Add to favorites' }));
	});

	test.each([
		['its code and direction', {}, 'Stop 75403, northbound'],
		['only its code, without a direction', { direction: '' }, 'Stop 75403'],
		['its ID, without a code', { code: null }, 'Stop 75403, northbound']
	])('describes the stop by %s', (_label, overrides, expected) => {
		renderPage({ stop: { ...stop, ...overrides } });

		expect(screen.getByText(expected)).toBeInTheDocument();
	});

	test.each([
		['1_75403', '/map/stops/1_75403'],
		['40_100 200', '/map/stops/40_100%20200']
	])('goes back to %s on the map', (id, href) => {
		renderPage({ stop: { ...stop, id } });

		expect(screen.getByRole('link', { name: 'Back to Map' })).toHaveAttribute('href', href);
	});

	test('marks the tab of the page being shown', () => {
		renderPage({ current: 'schedule' });

		const tabs = screen.getByRole('navigation', { name: 'Stop Info' });
		expect(within(tabs).getByRole('link', { name: 'Schedule' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		const arrivals = within(tabs).getByRole('link', { name: 'Arrivals' });
		expect(arrivals).toHaveAttribute('href', '/stops/1_75403');
		expect(arrivals).not.toHaveAttribute('aria-current');
	});

	test('keeps the picked route from one tab to the other', () => {
		renderPage({ routeId: '1_100' });

		expect(screen.getByRole('link', { name: 'Schedule' })).toHaveAttribute(
			'href',
			'/stops/1_75403/schedule?route=1_100'
		);
	});

	test("lists the stop's own routes in order, after all of them", () => {
		renderPage();

		const badges = within(routeList())
			.getAllByTestId('route-badge')
			.map((badge) => badge.textContent?.trim());
		expect(badges).toEqual(['8', '10', 'C Line']);
		expect(within(routeList()).getAllByRole('link')[0]).toHaveTextContent('All Routes');
	});

	test('says where a route goes, not its name twice', () => {
		renderPage();

		expect(option(/^8 /)).toHaveTextContent('Mt Baker - Uptown');
		expect(option(/^10 /)).toHaveTextContent('Capitol Hill');
		expect(option(/^C Line/)).toHaveTextContent('Westwood Village - Downtown Seattle');
	});

	test.each([
		['E', 'Eastgate - Downtown'],
		['1', '10th Ave - Downtown']
	])('tells route %s from a long name that only starts alike', (shortName, longName) => {
		const route = { id: '1_100', shortName, longName, description: 'Weekdays only' };
		renderPage({ routes: [route, routes[1]] });

		expect(screen.getByTitle(longName)).toBeInTheDocument();
	});

	test("keeps a name that doesn't fit its badge", () => {
		const swift = {
			id: '1_100',
			shortName: 'Swift Blue',
			longName: 'Swift Blue Line',
			description: 'Everett - Shoreline'
		};
		renderPage({ routes: [swift, routes[1]] });

		expect(screen.getByTitle('Swift Blue - Everett - Shoreline')).toBeInTheDocument();
	});

	test('marks the picked route', () => {
		renderPage({ routeId: '1_100' });

		expect(option(/^8 /)).toHaveAttribute('aria-current', 'true');
		expect(option(/^8 /)).toHaveAttribute('href', '/stops/1_75403?route=1_100');
		expect(option(/All Routes/)).not.toHaveAttribute('aria-current');
		expect(option(/All Routes/)).toHaveAttribute('href', '/stops/1_75403');
	});

	test('on a phone, a button opens the list and picking a route closes it', async () => {
		const user = userEvent.setup();
		renderPage();
		// jsdom can't follow the link.
		routeList().addEventListener('click', (event) => event.preventDefault());
		const button = screen.getByRole('button', { name: /Routes:/ });
		expect(button).toHaveAttribute('aria-expanded', 'false');

		await user.click(button);
		expect(button).toHaveAttribute('aria-expanded', 'true');

		await user.click(option(/^10 /));
		expect(button).toHaveAttribute('aria-expanded', 'false');
		expect(button).toHaveFocus();
	});

	test('has nothing to pick when one route stops here, and shows its badge', () => {
		renderPage({ stop: { ...stop, routeIds: ['1_100'] } });

		expect(screen.queryByRole('list', { name: 'Routes' })).not.toBeInTheDocument();
		expect(screen.getByTestId('route-badge')).toHaveTextContent('8');
	});

	test('labels a route without a short name by its ID', () => {
		renderPage({ stop: { ...stop, routeIds: ['1_555'] }, routes: [{ id: '1_555' }] });

		expect(screen.getByTestId('route-badge')).toHaveTextContent('555');
	});

	test('shows no routes at a stop without any', () => {
		renderPage({ stop: { ...stop, routeIds: undefined } });

		expect(screen.queryByTestId('route-badge')).not.toBeInTheDocument();
	});
});
