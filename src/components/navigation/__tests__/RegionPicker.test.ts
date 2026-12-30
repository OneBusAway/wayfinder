import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { goto } from '$app/navigation';
import { resetCurrentRegionForTesting, setCurrentRegion } from '$lib/pocket/currentRegion.svelte';
import { resetRegionListForTesting } from '$lib/pocket/regionList';
import type { PocketRegionSummary } from '$lib/pocket/types';
import RegionPicker from '../RegionPicker.svelte';
import {
	AMERICAN,
	clearRegionCookie,
	regionResponse,
	SEATTLE,
	TAMPA,
	WORLDWIDE
} from '../../../tests/lib/pocket/fixtures';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
const navigating = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('$app/stores', () => ({
	page: { subscribe: (run: (value: unknown) => void) => (run({ data: {} }), vi.fn()) },
	navigating: {
		subscribe: (run: (value: unknown) => void) => (run(navigating.current), vi.fn())
	}
}));
vi.mock('$env/dynamic/public', async () => ({
	env: (await import('../../../tests/lib/pocket/fixtures')).POCKET_ENV
}));

const fetchMock = vi.fn();
let onRegionChosen: ((event: Event) => void) | null = null;

function serve(
	region: () => Promise<Response> | Response,
	regions: PocketRegionSummary[] = [SEATTLE, TAMPA]
) {
	fetchMock.mockImplementation(async (url: string) =>
		url.startsWith('/api/pocket/regions') ? { ok: true, json: async () => ({ regions }) } : region()
	);
}

async function openPicker() {
	const user = userEvent.setup();
	render(RegionPicker);
	await user.click(screen.getByRole('button', { name: /Seattle/ }));
	await screen.findByRole('button', { name: /Tampa Bay/ });
	return user;
}

beforeEach(() => {
	vi.mocked(goto).mockReset();
	navigating.current = null;
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	clearRegionCookie();
	resetRegionListForTesting();
	resetCurrentRegionForTesting();
	setCurrentRegion(SEATTLE);
	serve(() => regionResponse(TAMPA));
});

afterEach(() => {
	if (onRegionChosen) window.removeEventListener('regionChosen', onRegionChosen);
	onRegionChosen = null;
	vi.unstubAllGlobals();
});

// Or its list can't be scrolled on iOS: dialog-content.svelte says why.
test("doesn't fade in from transparent, for its search field gets the focus at once", async () => {
	await openPicker();
	const startOpacity = screen.getByRole('dialog').className.match(/:fade-in-(\d+)/)?.[1];
	expect(Number(startOpacity)).toBeGreaterThanOrEqual(5);
});

test('lists regions with their agencies and marks the current one', async () => {
	await openPicker();
	expect(screen.getByText('Hillsborough Area Regional Transit')).toBeInTheDocument();
	const current = document.querySelector('[aria-current="true"]');
	expect(current).toHaveTextContent('Seattle');
});

test('filters as the rider types', async () => {
	const user = await openPicker();
	const search = screen.getByLabelText('regions.search');
	await user.type(search, 'hillsborough');
	expect(screen.getByRole('button', { name: /Tampa Bay/ })).toBeInTheDocument();
	expect(document.querySelector('[aria-current="true"]')).toBeNull();
	await user.type(search, 'zzz');
	expect(screen.getByText('regions.no_matches')).toBeInTheDocument();
});

test('choosing a region switches to it and hands it to the map', async () => {
	const chosen = vi.fn();
	onRegionChosen = (event) => {
		event.preventDefault();
		chosen((event as CustomEvent).detail.region.id);
	};
	window.addEventListener('regionChosen', onRegionChosen);

	const user = await openPicker();
	await user.type(screen.getByLabelText('regions.search'), 'tampa');
	await user.keyboard('{ArrowDown}{Enter}');

	await waitFor(() => expect(chosen).toHaveBeenCalledWith('fl-tampa'));
	expect(document.cookie).toContain('wf_region=fl-tampa');
	expect(goto).not.toHaveBeenCalled();
	await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('with no map on the page, choosing a region goes to it', async () => {
	const user = await openPicker();
	await user.click(screen.getByRole('button', { name: /Tampa Bay/ }));
	await waitFor(() => expect(goto).toHaveBeenCalledWith('/'));
});

test('choosing a region stops the page that was still on its way', async () => {
	navigating.current = { to: { url: new URL('https://example.com/map/stops/wa-seattle_1') } };
	onRegionChosen = (event) => event.preventDefault();
	window.addEventListener('regionChosen', onRegionChosen);
	const user = await openPicker();
	await user.click(screen.getByRole('button', { name: /Tampa Bay/ }));
	await waitFor(() => expect(goto).toHaveBeenCalledWith('/'));
});

test('a region that cannot be opened says so and keeps the list', async () => {
	serve(() => ({ ok: false, status: 503 }) as Response);
	const user = await openPicker();
	await user.click(screen.getByRole('button', { name: /Tampa Bay/ }));
	expect(await screen.findByText('regions.choose_failed')).toBeInTheDocument();
	expect(document.cookie).toContain('wf_region=wa-seattle');
});

test('offers to load the list again when it fails', async () => {
	fetchMock.mockResolvedValueOnce({ ok: false, status: 500 });
	const user = userEvent.setup();
	render(RegionPicker, { showName: false });
	await user.click(screen.getByRole('button', { name: /Seattle/ }));
	await user.click(await screen.findByRole('button', { name: 'search.retry' }));
	expect(await screen.findByRole('button', { name: /Tampa Bay/ })).toBeInTheDocument();
});

describe('by state and country', () => {
	const path = () => within(screen.getByRole('navigation', { name: 'regions.path' }));
	const row = (name: RegExp) => screen.getByRole('button', { name });
	const headings = () => screen.queryAllByRole('heading', { level: 3 }).map((h) => h.textContent);

	async function openWith(regions: PocketRegionSummary[]) {
		serve(() => regionResponse(TAMPA), regions);
		const user = userEvent.setup();
		render(RegionPicker);
		await user.click(screen.getByRole('button', { name: /Seattle/ }));
		await screen.findByRole('navigation', { name: 'regions.path' });
		return user;
	}

	test('opens on the states of the country, with where the rider is in the path', async () => {
		await openWith(AMERICAN);
		expect(headings()).toEqual(['Oregon', 'Washington']);
		expect(path().getByText('Washington')).toHaveAttribute('aria-current', 'location');
		expect(row(/^Yakima /)).toBeInTheDocument();
		// Portland is in both, and says where it is under the other's heading.
		expect(row(/^Portland TriMet/)).toBeInTheDocument();
		expect(row(/^Portland, OR TriMet/)).toBeInTheDocument();
		// There is nothing to go out to from the only country.
		expect(path().queryByText('regions.countries')).not.toBeInTheDocument();
	});

	test('steps out to the states and the countries, and into another', async () => {
		const user = await openWith(WORLDWIDE);
		await user.click(path().getByRole('button', { name: 'United States' }));
		expect(row(/^Washington/)).toHaveAttribute('aria-current', 'true');
		expect(row(/^Washington/)).toHaveFocus();
		expect(row(/^Oregon/)).not.toHaveAttribute('aria-current');

		await user.click(path().getByRole('button', { name: 'regions.countries' }));
		expect(row(/^United States/)).toHaveFocus();

		// A country opens on its states, and a state on its regions.
		await user.click(row(/^Canada/));
		expect(path().getByText('Canada')).toHaveAttribute('aria-current', 'location');
		await user.click(row(/^Ontario/));
		expect(row(/^Toronto/)).toHaveFocus();
		expect(path().getByText('Ontario')).toHaveAttribute('aria-current', 'location');

		// One without states, on its regions.
		await user.click(path().getByRole('button', { name: 'regions.countries' }));
		await user.click(row(/^New Zealand/));
		expect(row(/^Auckland/)).toBeInTheDocument();
		expect(headings()).toEqual([]);
	});

	test('a search finds regions everywhere, and Escape clears it', async () => {
		const user = await openWith(WORLDWIDE);
		await user.click(path().getByRole('button', { name: 'United States' }));
		await user.type(screen.getByLabelText('regions.search'), 'toronto');
		expect(headings()).toEqual(['Ontario, Canada']);
		expect(screen.getByRole('status')).toHaveTextContent('regions.found');

		await user.keyboard('{Escape}');
		expect(screen.getByLabelText('regions.search')).toHaveValue('');
		expect(row(/^Washington/)).toBeInTheDocument();
		await user.keyboard('{Escape}');
		await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
	});

	test('the arrow keys go into the list at the state it is on', async () => {
		const user = await openWith(AMERICAN);
		await user.click(screen.getByLabelText('regions.search'));
		await user.keyboard('{ArrowDown}');
		expect(row(/^Portland, OR/)).toHaveFocus();
		await user.keyboard('{ArrowUp}');
		expect(row(/^Portland TriMet/)).toHaveFocus();
		await user.keyboard('{ArrowUp}{ArrowUp}');
		expect(screen.getByLabelText('regions.search')).toHaveFocus();
	});

	test('no country is marked when the list lacks the region the rider is in', async () => {
		const elsewhere = { ...TAMPA, place: undefined };
		const others = WORLDWIDE.filter(({ id }) => id !== SEATTLE.id);
		const user = await openWith([...others, elsewhere]);
		await user.click(path().getByRole('button', { name: 'regions.countries' }));
		expect(row(/^regions\.elsewhere/)).not.toHaveAttribute('aria-current');
	});

	test('a region that cannot be opened says so in the row that was chosen', async () => {
		const user = await openWith(AMERICAN);
		serve(() => ({ ok: false, status: 503 }) as Response, AMERICAN);
		await user.click(row(/^Portland, OR/));
		expect(await screen.findAllByText('regions.choose_failed')).toHaveLength(1);
	});
});
