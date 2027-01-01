import { render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { userLocation } from '$src/stores/userLocationStore';
import type { HomeMemory } from '$lib/homeMemory';
import NearbyStops from '../NearbyStops.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

let memory: HomeMemory | undefined;
vi.mock('$lib/homeMemory', () => ({ useHomeMemory: () => memory }));

const stopAt = (id: string, lat: number) => ({
	id,
	name: `Pine ${id}`,
	lat,
	lon: -122,
	routeIds: []
});
const list = [stopAt('d', 47.004), stopAt('b', 47.002), stopAt('a', 47.001), stopAt('c', 47.003)];
const nearbyCalls = () =>
	vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('stops-for-location'));
const names = () => screen.queryAllByText(/^Pine [a-d]\s*$/).map((el) => el.textContent?.trim());

beforeEach(() => {
	memory = undefined;
	userLocation.set({ lat: null, lng: null });
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => ({
			ok: true,
			json: async () =>
				url.includes('stops-for-location')
					? { data: { list: url.includes('lat=10') ? [] : list, references: { routes: [] } } }
					: { data: null }
		}))
	);
});
afterEach(() => vi.unstubAllGlobals());

const props = { mapCenter: { lat: 47, lng: -122 }, excludedIds: ['b'], onStopClick: vi.fn() };

test('lists the closest three to the middle of the map, but not those already listed', async () => {
	render(NearbyStops, { props });
	await waitFor(() => expect(names()).toEqual(['Pine a', 'Pine c', 'Pine d']));
	// How far they are from the middle of the map means nothing to a rider.
	expect(screen.queryByText(/ (ft|m)$/)).not.toBeInTheDocument();
});

test('says how far they are from the rider, and stays with them as the map moves', async () => {
	userLocation.set({ lat: 47, lng: -122 });
	const { rerender } = render(NearbyStops, { props });
	await waitFor(() => expect(names()).toHaveLength(3));
	expect(screen.getAllByText(/ (ft|m|mile|miles|km)\s*$/)).toHaveLength(3);
	await rerender({ ...props, mapCenter: { lat: 48, lng: -122 } });
	expect(nearbyCalls()).toHaveLength(1);
});

test('goes by the map when there are no stops around the rider', async () => {
	userLocation.set({ lat: 10, lng: 10 });
	render(NearbyStops, { props });
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
	expect(nearbyCalls().map(([url]) => String(url).match(/radius=\d+/)![0])).toEqual([
		'radius=400',
		'radius=1600',
		'radius=400'
	]);
});

test('goes by the map once it settles, when there are no stops around the rider', async () => {
	userLocation.set({ lat: 10, lng: 10 });
	const { rerender } = render(NearbyStops, { props: { ...props, mapCenter: null } });
	await waitFor(() => expect(nearbyCalls()).toHaveLength(2), { timeout: 3000 });
	await new Promise((resolve) => setTimeout(resolve, 20));
	await rerender(props);
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
});

test('is not there without a place to go by', () => {
	render(NearbyStops, { props: { ...props, mapCenter: null } });
	expect(screen.queryByRole('heading')).not.toBeInTheDocument();
});

test('drops the list of the last place once the map is zoomed out, with none around the rider', async () => {
	userLocation.set({ lat: 10, lng: 10 });
	const { rerender } = render(NearbyStops, { props });
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
	await rerender({ ...props, mapCenter: null });
	await waitFor(() => expect(names()).toEqual([]));
});

test('ignores an answer that comes once the map is zoomed out', async () => {
	const answer = vi.mocked(fetch).getMockImplementation()!;
	let release: () => void;
	const held = new Promise<void>((resolve) => (release = resolve));
	vi.mocked(fetch).mockImplementation(async (...args) => {
		await held;
		return answer(...args);
	});
	const { rerender } = render(NearbyStops, { props });
	await waitFor(() => expect(nearbyCalls()).toHaveLength(1));
	await rerender({ ...props, mapCenter: null });
	release!();
	await new Promise((resolve) => setTimeout(resolve, 50));
	expect(names()).toEqual([]);
});

test('tries again when the server turns it away', async () => {
	// Let the last test's turn in the queue end on the real clock.
	await new Promise((resolve) => setTimeout(resolve, 350));
	vi.useFakeTimers({ shouldAdvanceTime: true });
	vi.spyOn(console, 'warn').mockReturnValue(undefined);
	const answer = vi.mocked(fetch).getMockImplementation()!;
	vi.mocked(fetch)
		.mockImplementationOnce(async () => ({ ok: false, status: 502 }) as Response)
		.mockImplementation(answer);
	render(NearbyStops, { props });
	await vi.advanceTimersByTimeAsync(1000);
	expect(names()).toEqual([]);
	await vi.advanceTimersByTimeAsync(6000);
	expect(names()).toHaveLength(3);
	vi.useRealTimers();
});

const MAP_HEADING = 'Near the center of the map';

test('says the list is of the map, and has that marked there until it goes', async () => {
	const onFromMapChange = vi.fn();
	const { unmount } = render(NearbyStops, { props: { ...props, onFromMapChange } });
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
	expect(screen.getByRole('heading', { name: MAP_HEADING })).toBeInTheDocument();
	expect(onFromMapChange).toHaveBeenLastCalledWith(true);
	unmount();
	expect(onFromMapChange).toHaveBeenLastCalledWith(false);
});

test('says the list is of the rider, with nothing to mark on the map', async () => {
	userLocation.set({ lat: 47, lng: -122 });
	const onFromMapChange = vi.fn();
	render(NearbyStops, { props: { ...props, onFromMapChange } });
	expect(screen.getByRole('heading', { name: 'Near you' })).toBeInTheDocument();
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
	expect(screen.getByRole('heading', { name: 'Near you' })).toBeInTheDocument();
	expect(onFromMapChange).not.toHaveBeenCalledWith(true);
});

test('says so when it went by the map for want of stops around the rider', async () => {
	userLocation.set({ lat: 10, lng: 10 });
	render(NearbyStops, { props });
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
	expect(screen.getByRole('heading', { name: MAP_HEADING })).toBeInTheDocument();
});

test('goes by where the mark is now, also after a move too short to ask again', async () => {
	const at = (lat: number) => ({ ...props, excludedIds: [], mapCenter: { lat, lng: -122 } });
	const { rerender } = render(NearbyStops, { props: at(47.0012) });
	await waitFor(() => expect(names()).toEqual(['Pine a', 'Pine b', 'Pine c']), { timeout: 3000 });
	await rerender(at(47.0018));
	expect(names()).toEqual(['Pine b', 'Pine a', 'Pine c']);
	expect(nearbyCalls()).toHaveLength(1);
});

test.each([0, 1])('keeps the focus on a row when the list is put in another order', async (row) => {
	const at = (lat: number) => ({ ...props, excludedIds: [], mapCenter: { lat, lng: -122 } });
	const { rerender } = render(NearbyStops, { props: at(47.0012) });
	await waitFor(() => expect(names()).toEqual(['Pine a', 'Pine b', 'Pine c']), { timeout: 3000 });
	const button = screen.getAllByRole('button')[row];
	button.focus();
	await rerender(at(47.0018));
	expect(names()).toEqual(['Pine b', 'Pine a', 'Pine c']);
	await waitFor(() => expect(button).toHaveFocus());
});

test('keeps the list and its mark while finding that there are no stops around the rider', async () => {
	const onFromMapChange = vi.fn();
	render(NearbyStops, { props: { ...props, onFromMapChange } });
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
	onFromMapChange.mockClear();
	userLocation.set({ lat: 10, lng: 10 });
	await waitFor(() => expect(nearbyCalls()).toHaveLength(4), { timeout: 3000 });
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(names()).toHaveLength(3);
	expect(onFromMapChange).not.toHaveBeenCalled();
});

test('drops the last list of the rider once there are no stops around them, and goes by where the map is by then', async () => {
	userLocation.set({ lat: 47, lng: -122 });
	const { rerender } = render(NearbyStops, { props });
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });

	// Finding the rider moves the map too, which settles while they are asked about.
	userLocation.set({ lat: 10, lng: 10 });
	await waitFor(() => expect(nearbyCalls()).toHaveLength(2), { timeout: 3000 });
	await rerender({ ...props, mapCenter: { lat: 10, lng: 10.01 } });
	await waitFor(() => expect(names()).toHaveLength(0), { timeout: 3000 });
	await waitFor(() => expect(nearbyCalls().at(-1)![0]).toContain('lng=10.01&radius=1600'), {
		timeout: 3000
	});
	expect(nearbyCalls().filter(([url]) => String(url).includes('lat=47'))).toHaveLength(1);
});

test('does not bring back that list when the panel closed before the map was answered for', async () => {
	memory = { nearby: null, alerts: new Map(), arrivals: new Map() };
	userLocation.set({ lat: 47, lng: -122 });
	const { unmount } = render(NearbyStops, { props });
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });

	const answer = vi.mocked(fetch).getMockImplementation()!;
	vi.mocked(fetch).mockImplementation((url, init) =>
		String(url).includes('lat=47') ? new Promise(vi.fn()) : answer(url, init)
	);
	userLocation.set({ lat: 10, lng: 10 });
	await waitFor(() => expect(names()).toHaveLength(0), { timeout: 3000 });
	unmount();

	vi.mocked(fetch).mockImplementation(answer);
	render(NearbyStops, { props });
	expect(screen.queryByRole('heading', { name: 'Near you' })).not.toBeInTheDocument();
	expect(names()).toHaveLength(0);
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
	expect(screen.getByRole('heading', { name: MAP_HEADING })).toBeInTheDocument();
});

test('drops the list of the map once it is zoomed out, also while the rider is asked about', async () => {
	const onFromMapChange = vi.fn();
	const { rerender } = render(NearbyStops, { props: { ...props, onFromMapChange } });
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
	// Never answers, but can be called off, or it would hold up the next test's requests.
	vi.mocked(fetch).mockImplementation(
		(_, init) =>
			new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject()))
	);
	userLocation.set({ lat: 10, lng: 10 });
	await waitFor(() => expect(nearbyCalls()).toHaveLength(2), { timeout: 3000 });
	expect(names()).toHaveLength(3);
	await rerender({ ...props, onFromMapChange, mapCenter: null });
	expect(names()).toHaveLength(0);
	expect(onFromMapChange).toHaveBeenLastCalledWith(false);
});

test('lists the stops around the map again once zoomed back in right by the rider', async () => {
	// Close enough to the rider to pass for the same place, but with stops in reach.
	const byRider = { ...props, mapCenter: { lat: 9.9995, lng: 10 } };
	userLocation.set({ lat: 10, lng: 10 });
	const { rerender } = render(NearbyStops, { props: byRider });
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
	await rerender({ ...props, mapCenter: null });
	expect(names()).toHaveLength(0);
	await rerender(byRider);
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
});

test.each([
	['with the rider asked about', { lat: 10, lng: 10 }],
	['without knowing where the rider is', { lat: null, lng: null }]
])('does not bring back a list dropped by zooming out, %s', async (_, rider) => {
	memory = { nearby: null, alerts: new Map(), arrivals: new Map() };
	const { rerender, unmount } = render(NearbyStops, { props });
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
	userLocation.set(rider);
	await rerender({ ...props, mapCenter: null });
	expect(names()).toHaveLength(0);
	unmount();

	// Opening a stop has zoomed the map in somewhere else since.
	render(NearbyStops, { props: { ...props, mapCenter: { lat: 48, lng: -122 } } });
	expect(names()).toHaveLength(0);
	await waitFor(() => expect(names()).toHaveLength(3), { timeout: 3000 });
});
