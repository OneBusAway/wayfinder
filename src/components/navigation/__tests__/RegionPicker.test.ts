import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { goto } from '$app/navigation';
import { resetCurrentRegionForTesting, setCurrentRegion } from '$lib/pocket/currentRegion.svelte';
import { resetRegionListForTesting } from '$lib/pocket/regionList';
import RegionPicker from '../RegionPicker.svelte';
import {
	clearRegionCookie,
	regionResponse,
	SEATTLE,
	TAMPA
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

function serve(region: () => Promise<Response> | Response) {
	fetchMock.mockImplementation(async (url: string) =>
		url.startsWith('/api/pocket/regions')
			? { ok: true, json: async () => ({ regions: [SEATTLE, TAMPA] }) }
			: region()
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
