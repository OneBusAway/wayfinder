/* eslint-disable no-restricted-syntax */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { get } from 'svelte/store';
import TripPlan from '../TripPlan.svelte';
import * as navigation from '$app/navigation';
import { recentTrips } from '$stores/recentTripsStore';
import { tripOptions, DEFAULT_TRIP_OPTIONS } from '$stores/tripOptionsStore';

vi.mock('$app/environment', () => ({
	browser: true,
	dev: false,
	building: false,
	version: '1.0.0'
}));

vi.mock('$app/navigation', () => ({
	replaceState: vi.fn(),
	pushState: vi.fn(),
	goto: vi.fn()
}));

/**
 * Populate the From and To pins by dispatching the same setTripPlanLocation event
 * the map context menu uses. This avoids mocking the geocode fetch and exercises
 * the real marker-creation path. Returns the two markers addPinMarker produced.
 */
async function selectFromAndTo(mapProvider) {
	window.dispatchEvent(
		new CustomEvent('setTripPlanLocation', { detail: { type: 'from', lat: 47.6, lng: -122.3 } })
	);
	window.dispatchEvent(
		new CustomEvent('setTripPlanLocation', { detail: { type: 'to', lat: 47.7, lng: -122.4 } })
	);
	await tick();

	const markers = mapProvider.addPinMarker.mock.results.map((r) => r.value);
	return { fromMarker: markers[0], toMarker: markers[1] };
}

describe('TripPlan pin cleanup', () => {
	let mapProvider;
	let props;

	beforeEach(() => {
		let markerId = 0;
		mapProvider = {
			addPinMarker: vi.fn(() => ({ id: `marker-${++markerId}` })),
			removePinMarker: vi.fn(),
			clearAllPolylines: vi.fn()
		};
		props = {
			handleTripPlan: vi.fn(),
			clearTripItineraries: vi.fn(),
			mapProvider
		};
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	it('removes both pins when the itineraries modal closes, but keeps the form inputs', async () => {
		const { container, unmount } = render(TripPlan, { props });

		const { fromMarker, toMarker } = await selectFromAndTo(mapProvider);
		expect(mapProvider.addPinMarker).toHaveBeenCalledTimes(2);

		window.dispatchEvent(new CustomEvent('tripPlanModalClosed'));
		await tick();

		expect(mapProvider.removePinMarker).toHaveBeenCalledTimes(2);
		expect(mapProvider.removePinMarker).toHaveBeenCalledWith(fromMarker);
		expect(mapProvider.removePinMarker).toHaveBeenCalledWith(toMarker);

		expect(container.querySelector('#from-location-input').value).toBe('47.60000, -122.30000');
		expect(container.querySelector('#to-location-input').value).toBe('47.70000, -122.40000');

		expect(mapProvider.addPinMarker).toHaveBeenCalledTimes(2);

		unmount();
	});

	it('calls an end by its name when it has one', async () => {
		const { container } = render(TripPlan, { props });
		window.dispatchEvent(
			new CustomEvent('setTripPlanLocation', {
				detail: { type: 'from', lat: 47.6, lng: -122.3, name: 'Denny Way & Stewart St' }
			})
		);
		await tick();

		expect(container.querySelector('#from-location-input').value).toBe('Denny Way & Stewart St');
		expect(mapProvider.addPinMarker).toHaveBeenCalledOnce();
	});

	it('removes any active pins when the component unmounts (tab switch safety net)', async () => {
		const { unmount } = render(TripPlan, { props });

		const { fromMarker, toMarker } = await selectFromAndTo(mapProvider);
		expect(mapProvider.addPinMarker).toHaveBeenCalledTimes(2);

		unmount();
		await tick();

		expect(mapProvider.removePinMarker).toHaveBeenCalledTimes(2);
		expect(mapProvider.removePinMarker).toHaveBeenCalledWith(fromMarker);
		expect(mapProvider.removePinMarker).toHaveBeenCalledWith(toMarker);
	});

	it('drops a trip still being planned as soon as the planner closes, before it unmounts', async () => {
		let answer;
		global.fetch = vi.fn(() => new Promise((resolve) => (answer = resolve)));
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);
		await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' }));
		await waitFor(() => expect(global.fetch).toHaveBeenCalled());

		window.dispatchEvent(new CustomEvent('tripPlanModalClosed'));
		answer({ ok: true, json: async () => ({ plan: { itineraries: [{ legs: [] }] } }) });
		await new Promise((resolve) => setTimeout(resolve));

		expect(props.handleTripPlan).not.toHaveBeenCalled();
		unmount();
	});

	it('preserves trip URL query parameters when unmounted (e.g. responsive viewport switch)', async () => {
		const tripUrl = '/?from=47.6%2C-122.3&to=47.7%2C-122.4&fromName=FromPlace&toName=ToPlace';
		window.history.pushState({}, '', tripUrl);
		vi.mocked(navigation.replaceState).mockClear();

		const { unmount } = render(TripPlan, { props });
		unmount();
		await tick();

		expect(navigation.replaceState).not.toHaveBeenCalled();
	});
});

describe('TripPlan walk distance pill', () => {
	afterEach(() => {
		tripOptions.set({ ...DEFAULT_TRIP_OPTIONS });
	});

	it('labels the walk distance with the translated unit', () => {
		tripOptions.set({ ...DEFAULT_TRIP_OPTIONS, maxWalkDistance: 3219, distanceUnit: 'imperial' });

		const { unmount } = render(TripPlan, {
			props: {
				handleTripPlan: vi.fn(),
				clearTripItineraries: vi.fn(),
				mapProvider: { addPinMarker: vi.fn(), removePinMarker: vi.fn() }
			}
		});

		// The global svelte-i18n mock returns keys, so the translated label is "2 units.miles".
		expect(screen.getByText('2 units.miles')).toBeInTheDocument();
		expect(screen.queryByText('2 miles')).not.toBeInTheDocument();

		unmount();
	});
});

describe('TripPlan autocomplete dismissal', () => {
	let mapProvider;
	let props;

	beforeEach(() => {
		mapProvider = {
			addPinMarker: vi.fn(),
			removePinMarker: vi.fn(),
			clearAllPolylines: vi.fn()
		};
		props = {
			handleTripPlan: vi.fn(),
			clearTripItineraries: vi.fn(),
			mapProvider
		};
	});

	afterEach(() => {
		vi.clearAllMocks();
		vi.useRealTimers();
		delete global.fetch;
	});

	it('does not reopen results when a pending response resolves after Escape', async () => {
		vi.useFakeTimers();
		let resolveSuggestions;
		global.fetch = vi.fn(
			() =>
				new Promise((resolve) => {
					resolveSuggestions = () =>
						resolve({
							ok: true,
							json: () =>
								Promise.resolve({
									suggestions: [{ displayText: 'Capitol Hill', name: 'Capitol Hill' }]
								})
						});
				})
		);
		const { container, unmount } = render(TripPlan, { props });
		const input = container.querySelector('#from-location-input');

		await fireEvent.input(input, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		expect(global.fetch).toHaveBeenCalledOnce();

		await fireEvent.keyDown(input, { key: 'Escape' });
		await tick();
		expect(screen.queryByRole('status')).not.toBeInTheDocument();

		resolveSuggestions();
		await vi.advanceTimersByTimeAsync(0);
		for (let i = 0; i < 4; i += 1) {
			await Promise.resolve();
		}
		await tick();

		expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
		unmount();
	});

	it('keeps each field loading until its own request completes', async () => {
		vi.useFakeTimers();
		const resolveSuggestions = [];
		global.fetch = vi.fn(
			() =>
				new Promise((resolve) => {
					resolveSuggestions.push(() =>
						resolve({
							ok: true,
							json: () => Promise.resolve({ suggestions: [] })
						})
					);
				})
		);
		const { container, unmount } = render(TripPlan, { props });
		const fromInput = container.querySelector('#from-location-input');
		const toInput = container.querySelector('#to-location-input');

		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.input(toInput, { target: { value: 'University' } });
		await vi.advanceTimersByTimeAsync(500);

		expect(global.fetch).toHaveBeenCalledTimes(2);
		// Only the field the rider is in says so, since both say it in the same place.
		expect(screen.getAllByRole('status')).toHaveLength(1);
		await fireEvent.focus(fromInput);
		expect(screen.getAllByRole('status')).toHaveLength(1);
		await fireEvent.focus(toInput);

		resolveSuggestions[0]();
		await vi.advanceTimersByTimeAsync(0);
		for (let i = 0; i < 4; i += 1) {
			await Promise.resolve();
		}
		await tick();

		expect(screen.getAllByRole('status')).toHaveLength(1);

		resolveSuggestions[1]();
		await vi.advanceTimersByTimeAsync(0);
		for (let i = 0; i < 4; i += 1) {
			await Promise.resolve();
		}
		await tick();

		expect(screen.queryByRole('status')).not.toBeInTheDocument();
		unmount();
	});

	it('drops a pending lookup when the locations are swapped', async () => {
		vi.useFakeTimers();
		let resolveSuggestions;
		global.fetch = vi.fn((url) => {
			if (url.startsWith('/api/oba/place-suggestions')) {
				return new Promise((resolve) => {
					resolveSuggestions = () =>
						resolve({
							ok: true,
							json: () =>
								Promise.resolve({
									suggestions: [{ displayText: 'Capitol Hill', name: 'Capitol Hill' }]
								})
						});
				});
			}
			return Promise.resolve({
				ok: true,
				json: () => Promise.resolve({ plan: { itineraries: [] } })
			});
		});
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		expect(global.fetch).toHaveBeenCalledOnce();

		await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.swap_locations' }));
		expect(screen.queryByRole('status')).not.toBeInTheDocument();

		resolveSuggestions();
		await vi.advanceTimersByTimeAsync(0);
		for (let i = 0; i < 4; i += 1) {
			await Promise.resolve();
		}
		await tick();

		expect(fromInput).toHaveValue('47.70000, -122.40000');
		expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
		unmount();
	});

	it('stops loading when a map point replaces a field with a pending lookup', async () => {
		vi.useFakeTimers();
		let resolveSuggestions;
		global.fetch = vi.fn(
			() =>
				new Promise((resolve) => {
					resolveSuggestions = () =>
						resolve({
							ok: true,
							json: () =>
								Promise.resolve({
									suggestions: [{ displayText: 'Capitol Hill', name: 'Capitol Hill' }]
								})
						});
				})
		);
		const { unmount } = render(TripPlan, { props });

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		expect(global.fetch).toHaveBeenCalledOnce();
		expect(screen.getByRole('status')).toBeInTheDocument();

		window.dispatchEvent(
			new CustomEvent('setTripPlanLocation', { detail: { type: 'from', lat: 47.6, lng: -122.3 } })
		);
		await tick();
		expect(screen.queryByRole('status')).not.toBeInTheDocument();

		resolveSuggestions();
		await vi.advanceTimersByTimeAsync(0);
		for (let i = 0; i < 4; i += 1) {
			await Promise.resolve();
		}
		await tick();

		expect(fromInput).toHaveValue('47.60000, -122.30000');
		expect(screen.queryByRole('status')).not.toBeInTheDocument();
		expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
		unmount();
	});

	it('drops a pending lookup when it closes', async () => {
		vi.useFakeTimers();
		global.fetch = vi.fn();
		const { container, unmount } = render(TripPlan, { props });
		const input = (id) => container.querySelector(id);
		await fireEvent.input(input('#from-location-input'), { target: { value: 'Capitol' } });
		await fireEvent.input(input('#to-location-input'), { target: { value: 'Pine' } });

		unmount();
		await vi.advanceTimersByTimeAsync(500);

		expect(global.fetch).not.toHaveBeenCalled();
	});

	it('lists the matches of only the field the rider is in', async () => {
		vi.useFakeTimers();
		global.fetch = vi.fn((url) => {
			const name = `${new URL(url, 'http://localhost').searchParams.get('query')} match`;
			return Promise.resolve({
				ok: true,
				json: () => Promise.resolve({ suggestions: [{ name, displayText: name }] })
			});
		});
		const { container, unmount } = render(TripPlan, { props });
		const fromInput = container.querySelector('#from-location-input');
		const toInput = container.querySelector('#to-location-input');
		const matches = () =>
			screen.queryAllByRole('option').map((option) => option.textContent.trim());

		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		expect(matches()).toEqual(['Capitol match']);

		await fireEvent.input(toInput, { target: { value: 'Union' } });
		expect(matches()).toEqual([]);
		await vi.advanceTimersByTimeAsync(500);
		expect(matches()).toEqual(['Union match']);

		// The other field's are still there to go back to.
		await fireEvent.focus(fromInput);
		expect(matches()).toEqual(['Capitol match']);
		unmount();
	});

	it('does not strand a loading field when the other field is typed during its debounce', async () => {
		vi.useFakeTimers();
		const resolveSuggestions = [];
		global.fetch = vi.fn(
			() =>
				new Promise((resolve) => {
					resolveSuggestions.push(() =>
						resolve({
							ok: true,
							json: () => Promise.resolve({ suggestions: [] })
						})
					);
				})
		);
		const { container, unmount } = render(TripPlan, { props });
		const fromInput = container.querySelector('#from-location-input');
		const toInput = container.querySelector('#to-location-input');

		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		expect(global.fetch).toHaveBeenCalledOnce();

		await fireEvent.input(fromInput, { target: { value: 'Capitol Hill' } });
		await vi.advanceTimersByTimeAsync(250);
		await fireEvent.input(toInput, { target: { value: 'University' } });
		await vi.advanceTimersByTimeAsync(500);

		// The To debounce must not cancel the superseding From lookup.
		expect(global.fetch).toHaveBeenCalledTimes(3);

		for (const resolveSuggestion of resolveSuggestions) {
			resolveSuggestion();
		}
		await vi.advanceTimersByTimeAsync(0);
		for (let i = 0; i < 4; i += 1) {
			await Promise.resolve();
		}
		await tick();

		expect(screen.queryByRole('status')).not.toBeInTheDocument();
		unmount();
	});
});

describe('TripPlan shared URL round trip', () => {
	let mapProvider;
	let props;
	const sharedTrip = {
		selectedFrom: { lat: 47.6, lng: -122.3 },
		selectedTo: { lat: 47.7, lng: -122.4 },
		fromPlace: 'Home',
		toPlace: 'Work'
	};

	beforeEach(() => {
		let markerId = 0;
		mapProvider = {
			addPinMarker: vi.fn(() => ({ id: `marker-${++markerId}` })),
			removePinMarker: vi.fn(),
			clearAllPolylines: vi.fn()
		};
		props = {
			handleTripPlan: vi.fn(),
			clearTripItineraries: vi.fn(),
			mapProvider
		};
	});

	afterEach(() => {
		vi.clearAllMocks();
		delete global.fetch;
	});

	function mockPlanSuccess() {
		global.fetch = vi.fn().mockResolvedValue({
			ok: true,
			json: () => Promise.resolve({ plan: { itineraries: [{ id: 'itin-1' }] } })
		});
	}

	function mockPlanNetworkFailure() {
		global.fetch = vi.fn().mockRejectedValue(new Error('Network failure'));
	}

	it('restores a shared trip and re-syncs the URL once the itinerary loads', async () => {
		mockPlanSuccess();
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));

		await waitFor(() => expect(props.handleTripPlan).toHaveBeenCalled());

		expect(props.handleTripPlan).toHaveBeenCalledWith({
			data: { plan: { itineraries: [{ id: 'itin-1' }] } }
		});

		expect(navigation.replaceState).toHaveBeenCalled();
		const url = navigation.replaceState.mock.calls.at(-1)[0];
		expect(url.searchParams.get('from')).toBe('47.6,-122.3');
		expect(url.searchParams.get('to')).toBe('47.7,-122.4');
		expect(url.searchParams.get('fromName')).toBe('Home');
		expect(url.searchParams.get('toName')).toBe('Work');

		unmount();
	});

	describe('trip options in the shared URL', () => {
		const planUrl = () => new URL(global.fetch.mock.calls.at(-1)[0], 'http://localhost');
		const openLink = (detail) =>
			window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail }));

		beforeEach(() => {
			vi.useFakeTimers({ toFake: ['Date'] });
			vi.setSystemTime(new Date('2026-12-17T20:00:00Z'));
			tripOptions.set({ ...DEFAULT_TRIP_OPTIONS });
		});

		afterEach(() => {
			vi.useRealTimers();
			tripOptions.set({ ...DEFAULT_TRIP_OPTIONS });
		});

		it('writes arrive by, time, date and wheelchair to the shared URL', async () => {
			mockPlanSuccess();
			tripOptions.set({
				...DEFAULT_TRIP_OPTIONS,
				departureType: 'arriveBy',
				departureTime: '09:00',
				departureDate: '2026-12-18',
				wheelchair: true
			});
			const { unmount } = render(TripPlan, { props });

			await selectFromAndTo(props.mapProvider);
			await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' }));
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());

			const url = navigation.replaceState.mock.calls.at(-1)[0];
			expect(url.searchParams.get('timeType')).toBe('arriveBy');
			expect(url.searchParams.get('time')).toBe('09:00');
			expect(url.searchParams.get('date')).toBe('2026-12-18');
			expect(url.searchParams.get('wheelchair')).toBe('true');

			unmount();
		});

		it('plans the shared trip with the options the link carries', async () => {
			mockPlanSuccess();
			const { unmount } = render(TripPlan, { props });

			window.dispatchEvent(
				new CustomEvent('loadSharedTrip', {
					detail: {
						...sharedTrip,
						options: {
							departureType: 'arriveBy',
							departureTime: '09:00',
							departureDate: '2026-12-18',
							wheelchair: true
						}
					}
				})
			);
			await waitFor(() => expect(global.fetch).toHaveBeenCalled());

			const params = planUrl().searchParams;
			expect(params.get('arriveBy')).toBe('true');
			expect(params.get('wheelchair')).toBe('true');
			expect(params.has('time')).toBe(true);
			expect(params.has('date')).toBe(true);
			// Opening a link must not overwrite the recipient's saved options.
			expect(localStorage.setItem).not.toHaveBeenCalledWith('tripOptions_wheelchair', 'true');
			expect(get(tripOptions).wheelchair).toBe(false);

			unmount();
		});

		it('writes the options the plan was requested with, even if they change before it returns', async () => {
			let resolvePlan;
			global.fetch = vi.fn(
				() =>
					new Promise((resolve) => {
						resolvePlan = () =>
							resolve({
								ok: true,
								json: () => Promise.resolve({ plan: { itineraries: [{ id: 'itin-1' }] } })
							});
					})
			);
			const { unmount } = render(TripPlan, { props });

			window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));
			await waitFor(() => expect(global.fetch).toHaveBeenCalled());
			expect(planUrl().searchParams.get('wheelchair')).toBe('false');

			// The rider turns wheelchair on while the plan is still loading.
			tripOptions.setSession('wheelchair', true);
			resolvePlan();
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());

			const url = navigation.replaceState.mock.calls.at(-1)[0];
			expect(url.searchParams.has('wheelchair')).toBe(false);

			unmount();
		});

		it('plans for "Leave now" when the link has no departure time', async () => {
			mockPlanSuccess();
			// An earlier schedule from this session must not carry over to the link.
			tripOptions.set({
				...DEFAULT_TRIP_OPTIONS,
				departureType: 'arriveBy',
				departureTime: '09:00',
				departureDate: '2026-12-18'
			});
			const { unmount } = render(TripPlan, { props });

			window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));
			await waitFor(() => expect(global.fetch).toHaveBeenCalled());

			const params = planUrl().searchParams;
			expect(params.get('arriveBy')).toBe('false');
			expect(params.has('time')).toBe(false);
			expect(params.has('date')).toBe(false);

			unmount();
		});

		it("keeps the recipient's wheelchair setting when the link has none", async () => {
			mockPlanSuccess();
			tripOptions.set({ ...DEFAULT_TRIP_OPTIONS, wheelchair: true });
			const { unmount } = render(TripPlan, { props });

			window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));
			await waitFor(() => expect(global.fetch).toHaveBeenCalled());

			expect(planUrl().searchParams.get('wheelchair')).toBe('true');

			unmount();
		});

		it("does not carry a link's wheelchair option over to the next trip", async () => {
			mockPlanSuccess();
			const { unmount } = render(TripPlan, { props });

			openLink({ ...sharedTrip, options: { wheelchair: true } });
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalledTimes(1));
			expect(planUrl().searchParams.get('wheelchair')).toBe('true');
			expect(navigation.replaceState.mock.calls[0][0].searchParams.get('wheelchair')).toBe('true');

			openLink(sharedTrip);
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalledTimes(2));
			expect(planUrl().searchParams.get('wheelchair')).toBe('false');
			expect(navigation.replaceState.mock.calls[1][0].searchParams.has('wheelchair')).toBe(false);

			unmount();
		});

		it("shows a link's wheelchair option and keeps it when the rider plans the same trip again", async () => {
			mockPlanSuccess();
			const { unmount } = render(TripPlan, { props });

			openLink({ ...sharedTrip, options: { wheelchair: true } });
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalledTimes(1));
			expect(screen.getByText('trip-planner.wheelchair')).toBeInTheDocument();

			await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' }));
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalledTimes(2));

			expect(planUrl().searchParams.get('wheelchair')).toBe('true');
			expect(navigation.replaceState.mock.calls[1][0].searchParams.get('wheelchair')).toBe('true');

			unmount();
		});

		it("drops a link's wheelchair option when it is turned off in Options, without saving it", async () => {
			mockPlanSuccess();
			const { rerender, unmount } = render(TripPlan, { props });

			openLink({ ...sharedTrip, options: { wheelchair: true } });
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());
			expect(screen.getByText('trip-planner.wheelchair')).toBeInTheDocument();

			await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.options' }));
			const wheelchairSwitch = screen.getByRole('switch');
			expect(wheelchairSwitch).toBeChecked();
			await fireEvent.click(wheelchairSwitch);
			await rerender({ isShowingOptions: false });

			expect(screen.queryByText('trip-planner.wheelchair')).not.toBeInTheDocument();
			expect(localStorage.setItem).not.toHaveBeenCalledWith('tripOptions_wheelchair', 'true');

			await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' }));
			await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
			expect(planUrl().searchParams.get('wheelchair')).toBe('false');

			unmount();
		});

		it("drops a link's wheelchair option when the rider picks a new location", async () => {
			mockPlanSuccess();
			const { unmount } = render(TripPlan, { props });

			openLink({ ...sharedTrip, options: { wheelchair: true } });
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());
			expect(screen.getByText('trip-planner.wheelchair')).toBeInTheDocument();

			window.dispatchEvent(
				new CustomEvent('setTripPlanLocation', { detail: { type: 'to', lat: 47.8, lng: -122.5 } })
			);
			await waitFor(() =>
				expect(screen.queryByText('trip-planner.wheelchair')).not.toBeInTheDocument()
			);
			expect(screen.getByDisplayValue('47.80000, -122.50000')).toBeInTheDocument();

			unmount();
		});

		it("drops a link's wheelchair option when the locations are swapped", async () => {
			mockPlanSuccess();
			const { unmount } = render(TripPlan, { props });

			openLink({ ...sharedTrip, options: { wheelchair: true } });
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());
			expect(screen.getByText('trip-planner.wheelchair')).toBeInTheDocument();

			await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.swap_locations' }));

			expect(screen.queryByText('trip-planner.wheelchair')).not.toBeInTheDocument();
			expect(get(tripOptions).wheelchair).toBe(false);

			unmount();
		});

		it("drops a link's wheelchair option when an input is cleared", async () => {
			mockPlanSuccess();
			const { unmount } = render(TripPlan, { props });

			openLink({ ...sharedTrip, options: { wheelchair: true } });
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());
			expect(screen.getByText('trip-planner.wheelchair')).toBeInTheDocument();

			const user = userEvent.setup();
			await user.click(screen.getAllByRole('button', { name: 'search.clear' })[0]);

			expect(screen.queryByText('trip-planner.wheelchair')).not.toBeInTheDocument();

			unmount();
		});

		it('writes optimize and walking distance to the shared URL, even when they are the defaults', async () => {
			mockPlanSuccess();
			const { unmount } = render(TripPlan, { props });

			await selectFromAndTo(props.mapProvider);
			await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' }));
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());

			const url = navigation.replaceState.mock.calls.at(-1)[0];
			expect(url.searchParams.get('optimize')).toBe('fastest');
			expect(url.searchParams.get('maxWalkDistance')).toBe('1609');

			unmount();
		});

		it("plans the shared trip with the link's optimize and walking distance, without saving them", async () => {
			mockPlanSuccess();
			tripOptions.set({ ...DEFAULT_TRIP_OPTIONS, distanceUnit: 'imperial' });
			const { unmount } = render(TripPlan, { props });

			openLink({ ...sharedTrip, options: { optimize: 'fewestTransfers', maxWalkDistance: 3219 } });
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());

			const params = planUrl().searchParams;
			expect(params.get('transferPenalty')).toBe('600');
			expect(params.get('maxWalkDistance')).toBe('3219');
			expect(screen.getByText('trip-planner.fewest_transfers')).toBeInTheDocument();
			expect(screen.getByText('2 units.miles')).toBeInTheDocument();
			const url = navigation.replaceState.mock.calls.at(-1)[0];
			expect(url.searchParams.get('optimize')).toBe('fewestTransfers');
			expect(url.searchParams.get('maxWalkDistance')).toBe('3219');
			// Opening a link must not overwrite the recipient's saved options.
			expect(localStorage.setItem).not.toHaveBeenCalledWith(
				'tripOptions_optimize',
				'fewestTransfers'
			);
			expect(localStorage.setItem).not.toHaveBeenCalledWith('tripOptions_maxWalkDistance', '3219');
			expect(get(tripOptions).optimize).toBe('fastest');
			expect(get(tripOptions).maxWalkDistance).toBe(1609);

			unmount();
		});

		it("keeps the recipient's optimize and walking distance when the link has none", async () => {
			mockPlanSuccess();
			tripOptions.set({
				...DEFAULT_TRIP_OPTIONS,
				optimize: 'fewestTransfers',
				maxWalkDistance: 805
			});
			const { unmount } = render(TripPlan, { props });

			openLink(sharedTrip);
			await waitFor(() => expect(global.fetch).toHaveBeenCalled());

			const params = planUrl().searchParams;
			expect(params.get('transferPenalty')).toBe('600');
			expect(params.get('maxWalkDistance')).toBe('805');

			unmount();
		});

		it("shows a link's default optimize and walking distance when they replace the recipient's own", async () => {
			mockPlanSuccess();
			tripOptions.set({
				...DEFAULT_TRIP_OPTIONS,
				optimize: 'fewestTransfers',
				maxWalkDistance: 805,
				distanceUnit: 'imperial'
			});
			const { unmount } = render(TripPlan, { props });

			openLink({ ...sharedTrip, options: { optimize: 'fastest', maxWalkDistance: 1609 } });
			await waitFor(() => expect(global.fetch).toHaveBeenCalled());

			expect(planUrl().searchParams.get('transferPenalty')).toBe('0');
			expect(planUrl().searchParams.get('maxWalkDistance')).toBe('1609');
			expect(screen.getByText('trip-planner.fastest_trip')).toBeInTheDocument();
			expect(screen.getByText('1 units.mile')).toBeInTheDocument();
			expect(screen.queryByText('trip-planner.fewest_transfers')).not.toBeInTheDocument();

			unmount();
		});

		it("drops a link's option once the rider changes it in Options", async () => {
			mockPlanSuccess();
			const { unmount } = render(TripPlan, { props });

			openLink({ ...sharedTrip, options: { optimize: 'fewestTransfers', maxWalkDistance: 805 } });
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());

			await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.options' }));
			await fireEvent.click(screen.getByRole('radio', { name: 'trip-planner.fastest_trip' }));
			await tick();
			const changed = [...document.querySelectorAll('li')].map((item) => item.textContent);
			expect(changed).not.toContain('trip-planner.fewest_transfers');
			expect(changed).toContain('½ units.mile');
			await fireEvent.submit(document.querySelector('form'));
			await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
			expect(planUrl().searchParams.get('transferPenalty')).toBe('0');
			expect(planUrl().searchParams.get('maxWalkDistance')).toBe('805');

			unmount();
		});

		it('plans for "Leave now" when the time in the link has passed', async () => {
			mockPlanSuccess();
			const { unmount } = render(TripPlan, { props });

			openLink({
				...sharedTrip,
				options: {
					departureType: 'arriveBy',
					departureTime: '09:00',
					departureDate: '2026-12-16'
				}
			});
			await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());

			expect(planUrl().searchParams.get('arriveBy')).toBe('false');
			expect(planUrl().searchParams.has('date')).toBe(false);
			expect(navigation.replaceState.mock.calls[0][0].searchParams.has('timeType')).toBe(false);

			unmount();
		});
	});

	it('clears trip params from the URL when an input is cleared', async () => {
		mockPlanSuccess();
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));
		await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());

		const user = userEvent.setup();
		await user.click(screen.getAllByRole('button', { name: 'search.clear' })[0]);

		await waitFor(() => {
			const url = navigation.replaceState.mock.calls.at(-1)[0];
			expect(url.searchParams.has('from')).toBe(false);
			expect(url.searchParams.has('to')).toBe(false);
		});

		unmount();
	});

	it('clears trip params from the URL while waiting for an edited location', async () => {
		mockPlanSuccess();
		const { unmount } = render(TripPlan, {
			props: { ...props, tripPlanAttempted: true }
		});

		window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));
		await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Ballard' } });
		window.dispatchEvent(
			new CustomEvent('setTripPlanLocation', {
				detail: { type: 'to', lat: 47.8, lng: -122.5 }
			})
		);
		await tick();

		const url = navigation.replaceState.mock.calls.at(-1)[0];
		expect(url.searchParams.has('from')).toBe(false);
		expect(url.searchParams.has('to')).toBe(false);
		unmount();
	});

	it('surfaces an error via handleTripPlan instead of a blank state when the request fails outright', async () => {
		mockPlanNetworkFailure();
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));

		await waitFor(() => expect(props.handleTripPlan).toHaveBeenCalled());

		expect(props.handleTripPlan).toHaveBeenCalledWith({
			data: { error: { id: 'REQUEST_FAILED', msg: expect.any(String) } }
		});
		// A failed plan must not be treated as shareable/recent
		expect(navigation.replaceState).not.toHaveBeenCalled();

		unmount();
	});

	it('ignores an older plan response that resolves after a newer one', async () => {
		const resolvePlans = [];
		global.fetch = vi.fn(
			() =>
				new Promise((resolve) => {
					resolvePlans.push((itineraryId) =>
						resolve({
							ok: true,
							json: () => Promise.resolve({ plan: { itineraries: [{ id: itineraryId }] } })
						})
					);
				})
		);
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));
		window.dispatchEvent(
			new CustomEvent('loadSharedTrip', {
				detail: { ...sharedTrip, fromPlace: 'Work', toPlace: 'Home' }
			})
		);
		await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));

		resolvePlans[1]('newer');
		await waitFor(() => expect(props.handleTripPlan).toHaveBeenCalledOnce());
		expect(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' })).toBeEnabled();

		resolvePlans[0]('older');
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(props.handleTripPlan).toHaveBeenCalledOnce();
		expect(props.handleTripPlan).toHaveBeenCalledWith({
			data: { plan: { itineraries: [{ id: 'newer' }] } }
		});
		unmount();
	});

	it('drops a plan that resolves after the form is gone', async () => {
		let resolvePlan;
		global.fetch = vi.fn(() => new Promise((resolve) => (resolvePlan = resolve)));
		const { unmount } = render(TripPlan, { props });
		window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));
		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce());
		vi.mocked(navigation.replaceState).mockClear();

		unmount();
		resolvePlan({
			ok: true,
			json: () => Promise.resolve({ plan: { itineraries: [{ id: 'itin-1' }] } })
		});

		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(props.handleTripPlan).not.toHaveBeenCalled();
		expect(navigation.replaceState).not.toHaveBeenCalled();
	});

	it('ignores a plan response that resolves after an input is cleared', async () => {
		let resolvePlan;
		global.fetch = vi.fn(
			() =>
				new Promise((resolve) => {
					resolvePlan = () =>
						resolve({
							ok: true,
							json: () => Promise.resolve({ plan: { itineraries: [{ id: 'itin-1' }] } })
						});
				})
		);
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));
		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce());

		await fireEvent.click(screen.getAllByRole('button', { name: 'search.clear' })[0]);
		expect(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' })).toBeDisabled();

		resolvePlan();
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(props.handleTripPlan).not.toHaveBeenCalled();
		const url = new URL(navigation.replaceState.mock.calls.at(-1)[0]);
		expect(url.searchParams.has('from')).toBe(false);
		unmount();
	});

	it('re-plans when a location is picked on the map mid-plan and ignores the older response', async () => {
		const resolvePlans = [];
		global.fetch = vi.fn(
			() =>
				new Promise((resolve) => {
					resolvePlans.push((itineraryId) =>
						resolve({
							ok: true,
							json: () => Promise.resolve({ plan: { itineraries: [{ id: itineraryId }] } })
						})
					);
				})
		);
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));
		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce());

		window.dispatchEvent(
			new CustomEvent('setTripPlanLocation', { detail: { type: 'from', lat: 47.5, lng: -122.2 } })
		);
		await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
		expect(global.fetch.mock.lastCall[0]).toMatch(/fromPlace=47\.50*%2C-122\.20*/);

		resolvePlans[0]('older');
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(props.handleTripPlan).not.toHaveBeenCalled();

		resolvePlans[1]('newer');
		await waitFor(() => expect(props.handleTripPlan).toHaveBeenCalledOnce());
		expect(props.handleTripPlan).toHaveBeenCalledWith({
			data: { plan: { itineraries: [{ id: 'newer' }] } }
		});
		unmount();
	});

	it('keeps the route and a pending plan while an input is retyped', async () => {
		let resolvePlan;
		global.fetch = vi.fn(
			() =>
				new Promise((resolve) => {
					resolvePlan = () =>
						resolve({
							ok: true,
							json: () => Promise.resolve({ plan: { itineraries: [{ id: 'itin-1' }] } })
						});
				})
		);
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));
		await waitFor(() => expect(global.fetch).toHaveBeenCalledOnce());

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });

		expect(props.clearTripItineraries).not.toHaveBeenCalled();

		resolvePlan();
		await waitFor(() => expect(props.handleTripPlan).toHaveBeenCalledOnce());
		unmount();
	});

	it('surfaces an error via handleTripPlan when a shared link has broken/invalid params', async () => {
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(new CustomEvent('invalidSharedTrip'));
		await tick();

		expect(props.handleTripPlan).toHaveBeenCalledWith({
			data: { error: { id: 'INVALID_SHARED_LINK', msg: expect.any(String) } }
		});

		unmount();
	});

	it('does not throw when a loadSharedTrip event has a malformed detail payload', async () => {
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { unmount } = render(TripPlan, { props });

		expect(() => {
			window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: null }));
		}).not.toThrow();
		await tick();

		expect(props.handleTripPlan).not.toHaveBeenCalled();
		consoleSpy.mockRestore();
		unmount();
	});

	it('still saves the trip when replaceState throws before the router is initialized', async () => {
		mockPlanSuccess();
		const setItemSpy = vi.spyOn(global.localStorage, 'setItem');
		vi.mocked(navigation.replaceState).mockImplementationOnce(() => {
			throw new Error('Cannot call replaceState(...) before the router is initialized');
		});
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(new CustomEvent('loadSharedTrip', { detail: sharedTrip }));

		await waitFor(() => expect(props.handleTripPlan).toHaveBeenCalled());
		await waitFor(() => expect(setItemSpy).toHaveBeenCalled());

		setItemSpy.mockRestore();
		unmount();
	});
});

describe('TripPlan lists', () => {
	const trip = {
		fromPlace: 'Home',
		toPlace: 'Work',
		selectedFrom: { lat: 47.5, lng: -122.2 },
		selectedTo: { lat: 47.8, lng: -122.5 }
	};

	beforeEach(() => {
		recentTrips.clearAll();
		recentTrips.addTrip(trip);
		global.fetch = vi.fn(() => new Promise(() => {}));
		render(TripPlan, {
			props: {
				handleTripPlan: vi.fn(),
				clearTripItineraries: vi.fn(),
				mapProvider: {
					addPinMarker: vi.fn(),
					removePinMarker: vi.fn(),
					clearAllPolylines: vi.fn()
				}
			}
		});
	});

	afterEach(() => {
		recentTrips.clearAll();
		delete global.fetch;
	});

	it('are in view without a button to open them', () => {
		expect(screen.getByRole('button', { name: /^Work/ })).toBeVisible();
		expect(screen.queryByRole('button', { name: /recents/ })).not.toBeInTheDocument();
	});

	it('make room while a place is being looked up', async () => {
		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Cap' } });
		expect(screen.queryByRole('button', { name: /^Work/ })).not.toBeInTheDocument();
		await fireEvent.input(fromInput, { target: { value: '' } });
		expect(screen.getByRole('button', { name: /^Work/ })).toBeVisible();
	});
});

describe('TripPlan pending location selection', () => {
	let mapProvider;
	let props;
	let resolveGeocode;
	let consoleSpy;
	const sharedLink = {
		selectedFrom: { lat: 47.6, lng: -122.3 },
		selectedTo: { lat: 47.7, lng: -122.4 },
		fromPlace: 'Shared from',
		toPlace: 'Shared to'
	};

	beforeEach(() => {
		let markerId = 0;
		mapProvider = {
			addPinMarker: vi.fn(() => ({ id: `marker-${++markerId}` })),
			removePinMarker: vi.fn(),
			clearAllPolylines: vi.fn()
		};
		props = {
			handleTripPlan: vi.fn(),
			clearTripItineraries: vi.fn(),
			mapProvider
		};
		global.fetch = vi.fn((url) => {
			if (url.startsWith('/api/oba/place-suggestions')) {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							suggestions: [{ displayText: 'Capitol Hill', name: 'Capitol Hill' }]
						})
				});
			}
			if (url.startsWith('/api/oba/geocode-location')) {
				return new Promise((resolve) => {
					resolveGeocode = () =>
						resolve({
							ok: true,
							json: () =>
								Promise.resolve({
									location: { geometry: { location: { lat: 47.62, lng: -122.32 } } }
								})
						});
				});
			}
			return Promise.resolve({
				ok: true,
				json: () => Promise.resolve({ plan: { itineraries: [] } })
			});
		});
	});

	afterEach(() => {
		consoleSpy?.mockRestore();
		vi.clearAllMocks();
		vi.useRealTimers();
		delete global.fetch;
	});

	it('disables Plan until the picked suggestion finishes geocoding', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		const planButton = screen.getByRole('button', { name: 'trip-planner.plan_your_trip' });
		expect(planButton).toBeEnabled();

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));

		expect(planButton).toBeDisabled();

		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		expect(planButton).toBeEnabled();
		expect(mapProvider.addPinMarker).toHaveBeenLastCalledWith(
			{ lat: 47.62, lng: -122.32 },
			'trip-planner.from'
		);
		unmount();
	});

	it('shows the picked suggestion when it matches the current location', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props });

		const [fromInput] = screen.getAllByRole('combobox');
		for (let pass = 0; pass < 2; pass += 1) {
			await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
			await vi.advanceTimersByTimeAsync(500);
			await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));
			resolveGeocode();
			await vi.advanceTimersByTimeAsync(0);
			await tick();

			expect(fromInput).toHaveValue('Capitol Hill');
		}
		unmount();
	});

	it('ignores a pending geocode when the field is cleared', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));

		await fireEvent.click(screen.getAllByRole('button', { name: 'search.clear' })[0]);

		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		// The superseded geocode must not repopulate the cleared field.
		expect(fromInput).toHaveValue('');
		unmount();
	});

	it('keeps Swap enabled mid-geocode and ignores the pending geocode once swapped', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		const [fromInput, toInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));

		const swapButton = screen.getByRole('button', { name: 'trip-planner.swap_locations' });
		expect(swapButton).toBeEnabled();
		await fireEvent.click(swapButton);
		expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));

		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		// Text typed but not picked is dropped, and the geocode for it must not
		// resolve into either field.
		expect(fromInput).toHaveValue('47.70000, -122.40000');
		expect(toInput).toHaveValue('47.60000, -122.30000');
		expect(mapProvider.addPinMarker).not.toHaveBeenCalledWith(
			{ lat: 47.62, lng: -122.32 },
			expect.anything()
		);
		unmount();
	});

	it('does not plan when a suggestion is picked before the trip was planned', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));
		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		expect(fromInput).toHaveValue('Capitol Hill');
		expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));
		unmount();
	});

	it('re-plans after a location is picked while the first plan is in flight', async () => {
		vi.useFakeTimers();
		const resolvePlans = [];
		global.fetch = vi.fn((url) => {
			if (url.startsWith('/api/otp/plan?')) {
				return new Promise((resolve) => {
					resolvePlans.push(() =>
						resolve({
							ok: true,
							json: () => Promise.resolve({ plan: { itineraries: [] } })
						})
					);
				});
			}
			if (url.startsWith('/api/oba/geocode-location?')) {
				return new Promise((resolve) => {
					resolveGeocode = () =>
						resolve({
							ok: true,
							json: () =>
								Promise.resolve({
									location: { geometry: { location: { lat: 47.62, lng: -122.32 } } }
								})
						});
				});
			}
			return Promise.resolve({
				ok: true,
				json: () =>
					Promise.resolve({
						suggestions: [{ displayText: 'Capitol Hill', name: 'Capitol Hill' }]
					})
			});
		});
		const { unmount } = render(TripPlan, { props: { ...props, tripPlanAttempted: false } });
		await selectFromAndTo(mapProvider);

		await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' }));
		expect(resolvePlans).toHaveLength(1);

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));

		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		expect(resolvePlans).toHaveLength(2);
		expect(
			global.fetch.mock.calls.filter(([url]) => url.startsWith('/api/otp/plan?'))
		).toHaveLength(2);
		expect(global.fetch.mock.lastCall[0]).toMatch(/fromPlace=47\.620*%2C-122\.320*/);
		unmount();
	});

	it('re-plans when a suggestion is picked once the trip has been planned', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props: { ...props, tripPlanAttempted: true } });
		await selectFromAndTo(mapProvider);
		// Setting the locations on the map already re-planned the trip.
		global.fetch.mockClear();

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));
		expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));

		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		await vi.waitFor(() => {
			expect(global.fetch).toHaveBeenCalledWith(
				expect.stringMatching(/^\/api\/otp\/plan\?.*fromPlace=47\.620*%2C-122\.320*/)
			);
		});
		unmount();
	});

	it('disables Plan while a field has text that was not picked', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		const planButton = screen.getByRole('button', { name: 'trip-planner.plan_your_trip' });
		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		expect(planButton).toBeDisabled();

		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));
		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		expect(planButton).toBeEnabled();
		unmount();
	});

	it('does not plan on a form submit while a field has text that was not picked', async () => {
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		fromInput.form.requestSubmit();
		await tick();

		expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));
		unmount();
	});

	it('shows a selection hint after autocomplete results are dismissed', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		expect(screen.queryByText('trip-planner.select_location_from_results')).not.toBeInTheDocument();
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.keyDown(fromInput, { key: 'Escape' });

		expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
		expect(screen.getByText('trip-planner.select_location_from_results')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' })).toBeDisabled();
		unmount();
	});

	it('shows a selection hint when the rider moves on without picking a match', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props });

		const [fromInput, toInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		expect(screen.getByRole('option', { name: 'Capitol Hill' })).toBeInTheDocument();
		expect(screen.queryByText('trip-planner.select_location_from_results')).not.toBeInTheDocument();

		await fireEvent.focus(toInput);
		expect(screen.getByText('trip-planner.select_location_from_results')).toBeVisible();
		unmount();
	});

	it('keeps previous results clickable while the next autocomplete lookup is debounced', async () => {
		vi.useFakeTimers();
		global.fetch = vi.fn((url) => {
			if (url.startsWith('/api/oba/place-suggestions?')) {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							suggestions: [{ displayText: 'Capitol Hill', name: 'Capitol Hill' }]
						})
				});
			}
			if (url.startsWith('/api/oba/geocode-location?')) {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({ location: { geometry: { location: { lat: 47.6, lng: -122.3 } } } })
				});
			}
			return Promise.resolve({
				ok: true,
				json: () => Promise.resolve({ plan: { itineraries: [] } })
			});
		});
		const { unmount } = render(TripPlan, { props });
		const [fromInput] = screen.getAllByRole('combobox');

		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		const option = await screen.findByRole('option', { name: 'Capitol Hill' });

		await fireEvent.input(fromInput, { target: { value: 'Capitol H' } });
		expect(screen.getByRole('option', { name: 'Capitol Hill' })).toBeInTheDocument();
		await fireEvent.click(option);

		expect(global.fetch).toHaveBeenCalledWith('/api/oba/geocode-location?query=Capitol%20Hill');
		unmount();
	});

	it('uses the location a suggestion comes with instead of looking it up', async () => {
		vi.useFakeTimers();
		const location = { lat: 47.6, lng: -122.3 };
		global.fetch = vi.fn(() =>
			Promise.resolve({
				ok: true,
				json: () =>
					Promise.resolve({
						suggestions: [{ displayText: 'Capitol Hill', name: 'Capitol Hill', location }]
					})
			})
		);
		const { unmount } = render(TripPlan, { props });
		const [fromInput] = screen.getAllByRole('combobox');

		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));

		expect(props.mapProvider.addPinMarker).toHaveBeenCalledWith(location, 'trip-planner.from');
		expect(fromInput).toHaveValue('Capitol Hill');
		expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('geocode-location'));
		unmount();
	});

	it('shows no matches when autocomplete returns no results', async () => {
		vi.useFakeTimers();
		global.fetch = vi.fn(() =>
			Promise.resolve({ ok: true, json: () => Promise.resolve({ suggestions: [] }) })
		);
		const { unmount } = render(TripPlan, { props });
		const [fromInput] = screen.getAllByRole('combobox');

		await fireEvent.input(fromInput, { target: { value: 'zzzz' } });
		await vi.advanceTimersByTimeAsync(500);
		await tick();

		expect(screen.getByText('trip-planner.no_matches')).toBeInTheDocument();
		expect(screen.queryByText('trip-planner.select_location_from_results')).not.toBeInTheDocument();
		unmount();
	});

	it('says that a lookup failed instead of offering suggestions for the earlier text', async () => {
		vi.useFakeTimers();
		consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const suggestions = [{ displayText: 'Pike St', name: 'Pike St' }];
		global.fetch = vi
			.fn()
			.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve({ suggestions }) })
			.mockResolvedValue({ ok: false, status: 500 });
		const { unmount } = render(TripPlan, { props });
		const [fromInput] = screen.getAllByRole('combobox');

		await fireEvent.input(fromInput, { target: { value: 'Pike' } });
		await vi.advanceTimersByTimeAsync(500);
		expect(await screen.findByRole('option', { name: 'Pike St' })).toBeInTheDocument();
		await fireEvent.input(fromInput, { target: { value: 'Union' } });
		await vi.advanceTimersByTimeAsync(500);
		await tick();

		expect(screen.queryByRole('option')).not.toBeInTheDocument();
		expect(screen.getByRole('alert')).toHaveTextContent('notifications.search_failed');
		unmount();
	});

	it('clears the location when a field is erased, like the clear button', async () => {
		const { unmount } = render(TripPlan, { props });
		const { fromMarker } = await selectFromAndTo(mapProvider);

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: '' } });

		expect(mapProvider.removePinMarker).toHaveBeenCalledWith(fromMarker);
		expect(props.clearTripItineraries).toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' })).toBeDisabled();
		unmount();
	});

	it('re-plans when a location is picked on the map once the trip has been planned', async () => {
		const { unmount } = render(TripPlan, { props: { ...props, tripPlanAttempted: true } });

		await selectFromAndTo(mapProvider);

		expect(global.fetch).toHaveBeenCalledOnce();
		expect(global.fetch.mock.lastCall[0]).toMatch(
			/^\/api\/otp\/plan\?.*fromPlace=47\.60*%2C-122\.30*/
		);
		expect(props.clearTripItineraries).not.toHaveBeenCalled();
		unmount();
	});

	it.each([
		['a refusal written for riders', { message: 'Too far.', code: 'REQUEST_REFUSED' }, 'Too far.'],
		['any other', { message: 'Missing fromPlace' }, 'trip-planner.request_failed'],
		['one without JSON', null, 'trip-planner.request_failed']
	])('shows why the server would not plan the trip: %s', async (_name, body, msg) => {
		global.fetch = vi.fn().mockResolvedValue({
			ok: false,
			status: 400,
			statusText: 'Bad Request',
			json: () => (body ? Promise.resolve(body) : Promise.reject(new SyntaxError('not JSON')))
		});
		consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { unmount } = render(TripPlan, { props: { ...props, tripPlanAttempted: true } });
		await selectFromAndTo(mapProvider);
		await vi.waitFor(() => expect(props.handleTripPlan).toHaveBeenCalled());
		expect(props.handleTripPlan.mock.lastCall[0]).toMatchObject({ data: { error: { msg } } });
		unmount();
	});

	it('waits to re-plan while the other field has text that was not picked', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props: { ...props, tripPlanAttempted: true } });
		await selectFromAndTo(mapProvider);
		// Setting the locations on the map already re-planned the trip.
		global.fetch.mockClear();

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		window.dispatchEvent(
			new CustomEvent('setTripPlanLocation', { detail: { type: 'to', lat: 47.8, lng: -122.5 } })
		);
		await tick();

		expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));
		expect(props.clearTripItineraries).toHaveBeenCalledOnce();

		await vi.advanceTimersByTimeAsync(500);
		await tick();
		await fireEvent.click(screen.getByRole('option', { name: 'Capitol Hill' }));
		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();
		expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));
		unmount();
	});

	it('clears the stale itinerary and ignores an in-flight plan after a deferred re-plan', async () => {
		vi.useFakeTimers();
		let resolvePlan;
		global.fetch = vi.fn((url) => {
			if (url.startsWith('/api/otp/plan?')) {
				return new Promise((resolve) => {
					resolvePlan = () =>
						resolve({
							ok: true,
							json: () => Promise.resolve({ plan: { itineraries: [{ id: 'stale-itinerary' }] } })
						});
				});
			}
			return Promise.resolve({
				ok: true,
				json: () => Promise.resolve({ suggestions: [] })
			});
		});
		props.clearTripItineraries = vi.fn(() => mapProvider.clearAllPolylines());
		const { unmount } = render(TripPlan, { props: { ...props, tripPlanAttempted: true } });
		await selectFromAndTo(mapProvider);
		expect(resolvePlan).toBeTypeOf('function');

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Unpicked location' } });
		await vi.advanceTimersByTimeAsync(500);
		window.dispatchEvent(
			new CustomEvent('setTripPlanLocation', { detail: { type: 'to', lat: 47.8, lng: -122.5 } })
		);
		await tick();

		expect(props.clearTripItineraries).toHaveBeenCalledOnce();
		expect(mapProvider.clearAllPolylines).toHaveBeenCalledTimes(2);

		resolvePlan();
		await vi.advanceTimersByTimeAsync(0);
		await tick();
		expect(props.handleTripPlan).not.toHaveBeenCalled();
		unmount();
	});

	it('shows a geocode error without starting another plan', async () => {
		vi.useFakeTimers();
		let geocodeAttempts = 0;
		global.fetch = vi.fn((url) => {
			if (url.startsWith('/api/otp/plan?')) {
				return Promise.resolve({
					ok: true,
					json: () => Promise.resolve({ plan: { itineraries: [] } })
				});
			}
			if (url.startsWith('/api/oba/place-suggestions?')) {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							suggestions: [{ displayText: 'Capitol Hill', name: 'Capitol Hill' }]
						})
				});
			}
			if (url.startsWith('/api/oba/geocode-location?')) {
				geocodeAttempts++;
				return Promise.resolve({ ok: false, statusText: 'Not found' });
			}
			throw new Error(`Unexpected request: ${url}`);
		});
		consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { unmount } = render(TripPlan, { props: { ...props, tripPlanAttempted: true } });
		await selectFromAndTo(mapProvider);
		global.fetch.mockClear();

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));
		expect(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' })).toBeDisabled();

		await Promise.resolve();
		await tick();
		expect(screen.getByRole('alert')).toHaveTextContent('trip-planner.location_selection_failed');
		expect(fromInput).toHaveValue('Capitol');
		expect(geocodeAttempts).toBe(1);
		expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));
		expect(screen.getByRole('button', { name: 'trip-planner.plan_your_trip' })).toBeDisabled();

		unmount();
	});

	it('re-plans after the next location pick succeeds following a geocode failure', async () => {
		vi.useFakeTimers();
		let geocodeAttempts = 0;
		global.fetch = vi.fn((url) => {
			if (url.startsWith('/api/otp/plan?')) {
				return Promise.resolve({
					ok: true,
					json: () => Promise.resolve({ plan: { itineraries: [] } })
				});
			}
			if (url.startsWith('/api/oba/place-suggestions?')) {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							suggestions: [{ displayText: 'Capitol Hill', name: 'Capitol Hill' }]
						})
				});
			}
			if (url.startsWith('/api/oba/geocode-location?')) {
				geocodeAttempts++;
				if (geocodeAttempts === 1) {
					return Promise.resolve({ ok: false, statusText: 'Not found' });
				}
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({ location: { geometry: { location: { lat: 47.62, lng: -122.32 } } } })
				});
			}
			throw new Error(`Unexpected request: ${url}`);
		});
		consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { unmount } = render(TripPlan, { props: { ...props, tripPlanAttempted: true } });
		await selectFromAndTo(mapProvider);
		global.fetch.mockClear();
		const [fromInput] = screen.getAllByRole('combobox');

		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));
		await Promise.resolve();
		await tick();
		expect(screen.getByRole('alert')).toHaveTextContent('trip-planner.location_selection_failed');
		expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));

		await fireEvent.input(fromInput, { target: { value: 'Capitol H' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));
		await Promise.resolve();
		await tick();
		expect(geocodeAttempts).toBe(2);
		expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));
		unmount();
	});

	it('re-plans after A is pending, B fails, and the next pick succeeds', async () => {
		vi.useFakeTimers();
		let resolveInitialPlan;
		let geocodeA;
		let planRequests = 0;
		global.fetch = vi.fn((url) => {
			if (url.startsWith('/api/otp/plan?')) {
				planRequests++;
				if (planRequests === 1) {
					return new Promise((resolve) => {
						resolveInitialPlan = () =>
							resolve({ ok: true, json: () => Promise.resolve({ plan: { itineraries: [] } }) });
					});
				}
				return Promise.resolve({
					ok: true,
					json: () => Promise.resolve({ plan: { itineraries: [] } })
				});
			}
			if (url.startsWith('/api/oba/place-suggestions?')) {
				const query = new URL(url, 'http://localhost').searchParams.get('query');
				return Promise.resolve({
					ok: true,
					json: () => Promise.resolve({ suggestions: [{ displayText: query, name: query }] })
				});
			}
			if (url.startsWith('/api/oba/geocode-location?query=A')) {
				return new Promise((resolve) => {
					geocodeA = () => resolve({ ok: false, statusText: 'Not found' });
				});
			}
			if (url.startsWith('/api/oba/geocode-location?query=B')) {
				return Promise.resolve({ ok: false, statusText: 'Not found' });
			}
			if (url.startsWith('/api/oba/geocode-location?query=C')) {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({ location: { geometry: { location: { lat: 47.62, lng: -122.32 } } } })
				});
			}
			throw new Error(`Unexpected request: ${url}`);
		});
		consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { unmount } = render(TripPlan, { props: { ...props, tripPlanAttempted: true } });
		await selectFromAndTo(mapProvider);
		expect(resolveInitialPlan).toBeTypeOf('function');

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'A' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'A' }));

		await fireEvent.input(fromInput, { target: { value: 'B' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'B' }));
		await Promise.resolve();
		await tick();
		expect(screen.getByRole('alert')).toHaveTextContent('trip-planner.location_selection_failed');
		geocodeA();
		await vi.advanceTimersByTimeAsync(0);
		await tick();
		expect(planRequests).toBe(1);

		await fireEvent.input(fromInput, { target: { value: 'C' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'C' }));
		await Promise.resolve();
		await tick();
		expect(planRequests).toBe(2);
		unmount();
	});

	it('does not show an error when typing replaces a pending location selection', async () => {
		vi.useFakeTimers();
		let rejectGeocode;
		global.fetch = vi.fn((url) => {
			if (url.startsWith('/api/oba/place-suggestions?')) {
				return Promise.resolve({
					ok: true,
					json: () =>
						Promise.resolve({
							suggestions: [{ displayText: 'Capitol Hill', name: 'Capitol Hill' }]
						})
				});
			}
			if (url.startsWith('/api/oba/geocode-location?')) {
				return new Promise((resolve) => {
					rejectGeocode = () => resolve({ ok: false, statusText: 'Not found' });
				});
			}
			return Promise.resolve({
				ok: true,
				json: () => Promise.resolve({ plan: { itineraries: [] } })
			});
		});
		consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { unmount } = render(TripPlan, { props });

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));

		await fireEvent.input(fromInput, { target: { value: 'Ballard' } });
		rejectGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		expect(fromInput).toHaveValue('Ballard');
		expect(screen.queryByRole('alert')).not.toBeInTheDocument();
		unmount();
	});

	it('does not plan when a location is picked on the map before the trip was planned', async () => {
		const { unmount } = render(TripPlan, { props });

		await selectFromAndTo(mapProvider);

		expect(global.fetch).not.toHaveBeenCalled();
		unmount();
	});

	it('does not plan on Swap when the trip was never planned', async () => {
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.swap_locations' }));

		expect(global.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));
		unmount();
	});

	it('re-plans on Swap once the trip has been planned', async () => {
		const { unmount } = render(TripPlan, { props: { ...props, tripPlanAttempted: true } });
		await selectFromAndTo(mapProvider);
		// Setting the locations on the map already re-planned the trip.
		global.fetch.mockClear();

		await fireEvent.click(screen.getByRole('button', { name: 'trip-planner.swap_locations' }));

		expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/otp/plan'));
		unmount();
	});

	it('enables Plan and ignores the pending geocode once the location is picked on the map', async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));

		const planButton = screen.getByRole('button', { name: 'trip-planner.plan_your_trip' });
		expect(planButton).toBeDisabled();

		window.dispatchEvent(
			new CustomEvent('setTripPlanLocation', { detail: { type: 'from', lat: 47.5, lng: -122.2 } })
		);
		await tick();
		expect(planButton).toBeEnabled();

		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		expect(fromInput).toHaveValue('47.50000, -122.20000');
		expect(mapProvider.addPinMarker).not.toHaveBeenCalledWith(
			{ lat: 47.62, lng: -122.32 },
			expect.anything()
		);
		unmount();
	});

	it('plans a recent trip picked mid-geocode and ignores the pending geocode', async () => {
		vi.useFakeTimers();
		recentTrips.clearAll();
		recentTrips.addTrip({
			fromPlace: 'Home',
			toPlace: 'Work',
			selectedFrom: { lat: 47.5, lng: -122.2 },
			selectedTo: { lat: 47.8, lng: -122.5 }
		});
		const { unmount } = render(TripPlan, { props });
		await selectFromAndTo(mapProvider);

		const [fromInput, toInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));

		await fireEvent.click(screen.getByRole('button', { name: /^Work/ }));
		expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/otp/plan'));

		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		expect(fromInput).toHaveValue('Home');
		expect(toInput).toHaveValue('Work');
		expect(mapProvider.addPinMarker).not.toHaveBeenCalledWith(
			{ lat: 47.62, lng: -122.32 },
			expect.anything()
		);
		recentTrips.clearAll();
		unmount();
	});

	it("drops a shared link's wheelchair option when a new location is picked from search", async () => {
		vi.useFakeTimers();
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(
			new CustomEvent('loadSharedTrip', {
				detail: { ...sharedLink, options: { wheelchair: true } }
			})
		);
		await vi.advanceTimersByTimeAsync(0);
		expect(screen.getByText('trip-planner.wheelchair')).toBeInTheDocument();

		const [fromInput] = screen.getAllByRole('combobox');
		await fireEvent.input(fromInput, { target: { value: 'Capitol' } });
		await vi.advanceTimersByTimeAsync(500);
		await fireEvent.click(await screen.findByRole('option', { name: 'Capitol Hill' }));
		resolveGeocode();
		await vi.advanceTimersByTimeAsync(0);
		await tick();

		expect(fromInput).toHaveValue('Capitol Hill');
		expect(screen.queryByText('trip-planner.wheelchair')).not.toBeInTheDocument();
		unmount();
	});

	it("drops a shared link's wheelchair option when a recent trip is picked", async () => {
		const { unmount } = render(TripPlan, { props });

		window.dispatchEvent(
			new CustomEvent('loadSharedTrip', {
				detail: { ...sharedLink, options: { wheelchair: true } }
			})
		);
		await waitFor(() => expect(navigation.replaceState).toHaveBeenCalled());
		expect(screen.getByText('trip-planner.wheelchair')).toBeInTheDocument();

		recentTrips.clearAll();
		recentTrips.addTrip({
			fromPlace: 'Home',
			toPlace: 'Work',
			selectedFrom: { lat: 47.5, lng: -122.2 },
			selectedTo: { lat: 47.8, lng: -122.5 }
		});
		await fireEvent.click(await screen.findByRole('button', { name: /^Work/ }));
		await waitFor(() =>
			expect(global.fetch).toHaveBeenLastCalledWith(expect.stringContaining('/api/otp/plan'))
		);

		const planUrl = new URL(global.fetch.mock.calls.at(-1)[0], 'http://localhost');
		expect(planUrl.searchParams.get('wheelchair')).toBe('false');
		expect(screen.queryByText('trip-planner.wheelchair')).not.toBeInTheDocument();
		recentTrips.clearAll();
		unmount();
	});
});
