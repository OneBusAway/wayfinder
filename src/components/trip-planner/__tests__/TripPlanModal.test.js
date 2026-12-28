/* eslint-disable no-restricted-syntax */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { get } from 'svelte/store';
import userEvent from '@testing-library/user-event';
import { isMapLoaded } from '$stores/mapStore';
import { notifications } from '$stores/notificationStore';
import TripPlanModal from '../TripPlanModal.svelte';

vi.mock('$app/environment', () => ({
	browser: true,
	dev: false,
	building: false,
	version: '1.0.0'
}));

function makeLeg(overrides = {}) {
	return {
		mode: 'BUS',
		routeColor: 'ff0000',
		from: { name: 'Origin', lat: 47.6, lon: -122.3 },
		to: { name: 'Destination', lat: 47.7, lon: -122.4 },
		legGeometry: { points: 'encoded_shape' },
		...overrides
	};
}

function makeItinerary(legs, duration = 1200) {
	return { duration, legs };
}

/** The rows of the list of itineraries, each opening its own steps. */
function itineraryRows() {
	return screen.getAllByRole('button', { name: /trip-planner\.time_range/ });
}

function makeMapProvider() {
	let polylineId = 0;
	return {
		createPolyline: vi.fn(async () => ({ id: `line-${++polylineId}` })),
		removePolyline: vi.fn(),
		fitToPolylines: vi.fn().mockResolvedValue(true),
		flyTo: vi.fn()
	};
}

describe('TripPlanModal on a map that is still loading', () => {
	afterEach(() => isMapLoaded.set(false));

	it('draws a trip planned meanwhile once the map has loaded, without doubling it', async () => {
		isMapLoaded.set(false);
		const lines = new Set();
		const mapProvider = {
			...makeMapProvider(),
			createPolyline: vi.fn(() => null),
			removePolyline: vi.fn((line) => lines.delete(line)),
			hasPolyline: (line) => lines.has(line),
			addPinMarker: vi.fn(() => ({})),
			removePinMarker: vi.fn()
		};
		const draw = () => {
			const line = {};
			lines.add(line);
			return line;
		};
		const { rerender } = render(TripPlanModal, {
			props: { mapProvider, itineraries: [makeItinerary([makeLeg()])], closePane: vi.fn() }
		});
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledOnce());
		expect(lines.size).toBe(0);

		mapProvider.createPolyline.mockImplementation(draw);
		await rerender({ itineraries: [makeItinerary([makeLeg()])] });
		await vi.waitFor(() => expect(lines.size).toBe(1));
		await tick();

		isMapLoaded.set(true);
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(3));
		await tick();
		expect(lines.size).toBe(1);
	});
});

describe('TripPlanModal leg expansion', () => {
	const showSteps = 'trip-planner.show_steps';
	const hideSteps = 'trip-planner.hide_steps';
	const stops = 'trip_details.collapsed_stops';

	function makeResults() {
		return [
			makeItinerary(
				[
					makeLeg({ mode: 'WALK', steps: [{ streetName: 'Pine Street' }] }),
					makeLeg({ intermediateStops: [{ name: 'Pine Station' }] })
				],
				600
			),
			makeItinerary(
				[
					makeLeg({ intermediateStops: [{ name: 'Oak Station' }] }),
					makeLeg({ mode: 'WALK', steps: [{ streetName: 'Oak Street' }] })
				],
				900
			)
		];
	}

	function expectCollapsed() {
		expect(screen.getByRole('button', { name: showSteps })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: stops, expanded: false })).toBeInTheDocument();
	}

	async function expandLegs(user) {
		await user.click(screen.getByRole('button', { name: showSteps }));
		expect(screen.getByRole('button', { name: hideSteps })).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: stops, expanded: false }));
		expect(screen.getByRole('button', { name: stops, expanded: true })).toBeInTheDocument();
	}

	it('opens the first itinerary, and collapses its legs when another is opened', async () => {
		const user = userEvent.setup();
		render(TripPlanModal, {
			props: { mapProvider: makeMapProvider(), itineraries: makeResults(), closePane: vi.fn() }
		});
		const firstTab = screen.getByRole('button', { name: /10 time\.min/ });
		const secondTab = screen.getByRole('button', { name: /15 time\.min/ });

		expectCollapsed();
		expect(firstTab).toHaveAttribute('aria-expanded', 'true');
		await expandLegs(user);

		await user.click(secondTab);
		expectCollapsed();
		await expandLegs(user);
		await user.click(firstTab);
		expectCollapsed();
	});

	it.each([false, true])(
		'collapses legs on new results in the mounted mobile sheet (clear first: %s)',
		async (clearFirst) => {
			const user = userEvent.setup();
			const { rerender } = render(TripPlanModal, {
				props: {
					mapProvider: makeMapProvider(),
					itineraries: makeResults(),
					closePane: vi.fn(),
					showForm: true,
					handleTripPlan: vi.fn(),
					clearTripItineraries: vi.fn()
				}
			});
			await user.click(screen.getByRole('button', { name: /15 time\.min/ }));
			await expandLegs(user);

			if (clearFirst) {
				await rerender({ itineraries: [], tripPlanAttempted: true });
				expect(screen.getByText('trip-planner.no_itineraries_found')).toBeInTheDocument();
			}

			await rerender({ itineraries: makeResults() });
			expect(screen.getByRole('button', { name: /10 time\.min/ })).toHaveAttribute(
				'aria-expanded',
				'true'
			);
			expectCollapsed();
		}
	);
});

describe('TripPlanModal map fit', () => {
	let mapProvider;

	beforeEach(() => {
		mapProvider = makeMapProvider();
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	it('fits the map after itinerary results arrive', async () => {
		const itineraries = [makeItinerary([makeLeg()])];
		const { unmount } = render(TripPlanModal, {
			props: {
				mapProvider,
				itineraries,
				closePane: vi.fn()
			}
		});

		await vi.waitFor(() => {
			expect(mapProvider.createPolyline).toHaveBeenCalled();
			expect(mapProvider.fitToPolylines).toHaveBeenCalled();
		});

		expect(mapProvider.fitToPolylines).toHaveBeenCalledWith(
			expect.objectContaining({
				padding: expect.objectContaining({
					top: expect.any(Number),
					right: expect.any(Number),
					bottom: expect.any(Number),
					left: expect.any(Number)
				})
			})
		);
		expect(mapProvider.flyTo).not.toHaveBeenCalled();

		unmount();
	});

	it('re-fits when switching itinerary tabs', async () => {
		const user = userEvent.setup();
		const itineraries = [
			makeItinerary([makeLeg({ legGeometry: { points: 'shape_a' } })], 600),
			makeItinerary([makeLeg({ mode: 'WALK', legGeometry: { points: 'shape_b' } })], 900)
		];
		const { unmount } = render(TripPlanModal, {
			props: {
				mapProvider,
				itineraries,
				closePane: vi.fn()
			}
		});

		await vi.waitFor(() => expect(mapProvider.fitToPolylines).toHaveBeenCalledTimes(1));

		const itineraryTabs = itineraryRows();
		expect(itineraryTabs.length).toBe(2);

		await user.click(itineraryTabs[1]);
		await tick();

		await vi.waitFor(() => expect(mapProvider.fitToPolylines).toHaveBeenCalledTimes(2));
		expect(mapProvider.createPolyline).toHaveBeenCalledWith(
			'shape_b',
			expect.objectContaining({ dashArray: '8, 12' })
		);

		unmount();
	});

	it('removes orphan polylines when a tab switch supersedes an in-flight draw', async () => {
		let releaseFirst;
		const firstCreate = new Promise((resolve) => {
			releaseFirst = resolve;
		});
		let call = 0;
		mapProvider.createPolyline = vi.fn(() => {
			call += 1;
			if (call === 1) {
				return firstCreate.then(() => ({ id: 'stale-line' }));
			}
			return Promise.resolve({ id: `line-${call}` });
		});

		const itineraries = [
			makeItinerary([makeLeg({ legGeometry: { points: 'shape_a' } })], 600),
			makeItinerary([makeLeg({ legGeometry: { points: 'shape_b' } })], 900)
		];
		const { unmount } = render(TripPlanModal, {
			props: {
				mapProvider,
				itineraries,
				closePane: vi.fn()
			}
		});

		// Wait until the first draw is blocked on createPolyline.
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1));

		const itineraryTabs = itineraryRows();
		await userEvent.click(itineraryTabs[1]);

		// Second draw starts and completes while the first is still pending.
		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(2));
		await vi.waitFor(() => expect(mapProvider.fitToPolylines).toHaveBeenCalled());

		releaseFirst({ id: 'stale-line' });

		await vi.waitFor(() =>
			expect(mapProvider.removePolyline).toHaveBeenCalledWith({ id: 'stale-line' })
		);

		unmount();
	});

	it('drops an in-flight route when results are cleared without unmounting', async () => {
		let releaseDraw;
		const pendingDraw = new Promise((resolve) => {
			releaseDraw = resolve;
		});
		mapProvider.createPolyline = vi.fn(() => pendingDraw.then(() => ({ id: 'late-line' })));

		const { rerender, unmount } = render(TripPlanModal, {
			props: {
				mapProvider,
				itineraries: [makeItinerary([makeLeg()])],
				closePane: vi.fn()
			}
		});

		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1));

		await rerender({
			mapProvider,
			itineraries: [],
			closePane: vi.fn()
		});
		await tick();

		releaseDraw();
		await vi.waitFor(() =>
			expect(mapProvider.removePolyline).toHaveBeenCalledWith({ id: 'late-line' })
		);
		expect(mapProvider.fitToPolylines).not.toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'sheet.back' })).toBeInTheDocument();

		unmount();
	});

	it('falls back to flyTo when fitToPolylines returns false', async () => {
		mapProvider.fitToPolylines = vi.fn().mockResolvedValue(false);
		mapProvider.createPolyline = vi.fn().mockResolvedValue(null);

		const itineraries = [
			makeItinerary([
				makeLeg({
					from: { name: 'A', lat: 47.6, lon: -122.3 },
					to: { name: 'B', lat: 47.8, lon: -122.5 },
					legGeometry: { points: '' }
				})
			])
		];
		const { unmount } = render(TripPlanModal, {
			props: {
				mapProvider,
				itineraries,
				closePane: vi.fn()
			}
		});

		await vi.waitFor(() => expect(mapProvider.flyTo).toHaveBeenCalled());

		expect(mapProvider.flyTo).toHaveBeenCalledWith(47.7, -122.4, 13);

		unmount();
	});

	it('does not throw on an itinerary with no legs', async () => {
		mapProvider.fitToPolylines = vi.fn().mockResolvedValue(false);
		// drawRoute is fired and forgotten from an $effect, so a throw inside it
		// surfaces as an unobserved rejection on the process, not as a test failure.
		const rejections = [];
		const onRejection = (reason) => rejections.push(reason);
		process.on('unhandledRejection', onRejection);

		const { unmount } = render(TripPlanModal, {
			props: { mapProvider, itineraries: [makeItinerary([])], closePane: vi.fn() }
		});

		await vi.waitFor(() => expect(mapProvider.fitToPolylines).toHaveBeenCalled());
		// Give Node a turn to surface any unobserved rejection.
		await new Promise((resolve) => setTimeout(resolve, 50));
		process.off('unhandledRejection', onRejection);

		expect(rejections.map((r) => String(r?.message ?? r))).toEqual([]);
		// Nothing to frame, so the camera is left where it was.
		expect(mapProvider.flyTo).not.toHaveBeenCalled();

		unmount();
	});

	it('skips the flyTo fallback when leg endpoints have no coordinates', async () => {
		mapProvider.fitToPolylines = vi.fn().mockResolvedValue(false);
		mapProvider.createPolyline = vi.fn().mockResolvedValue(null);

		const { unmount } = render(TripPlanModal, {
			props: {
				mapProvider,
				itineraries: [makeItinerary([makeLeg({ from: {}, to: {}, legGeometry: { points: '' } })])],
				closePane: vi.fn()
			}
		});

		await vi.waitFor(() => expect(mapProvider.fitToPolylines).toHaveBeenCalled());
		await tick();
		await Promise.resolve();

		// Averaging absent coordinates yields NaN; panning there would break the map.
		expect(mapProvider.flyTo).not.toHaveBeenCalled();

		unmount();
	});

	it('still frames the endpoints when only one of them has coordinates', async () => {
		mapProvider.fitToPolylines = vi.fn().mockResolvedValue(false);
		mapProvider.createPolyline = vi.fn().mockResolvedValue(null);

		const { unmount } = render(TripPlanModal, {
			props: {
				mapProvider,
				itineraries: [
					makeItinerary([
						makeLeg({
							from: { name: 'A', lat: 47.6, lon: -122.3 },
							to: {},
							legGeometry: { points: '' }
						})
					])
				],
				closePane: vi.fn()
			}
		});

		await vi.waitFor(() => expect(mapProvider.flyTo).toHaveBeenCalled());

		expect(mapProvider.flyTo).toHaveBeenCalledWith(47.6, -122.3, 13);

		unmount();
	});

	it('survives a provider whose createPolyline throws', async () => {
		mapProvider.fitToPolylines = vi.fn().mockResolvedValue(false);
		mapProvider.createPolyline = vi.fn(async () => {
			throw new Error('provider blew up');
		});
		const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
		const rejections = [];
		const onRejection = (reason) => rejections.push(reason);
		process.on('unhandledRejection', onRejection);

		const { unmount } = render(TripPlanModal, {
			props: {
				mapProvider,
				itineraries: [makeItinerary([makeLeg()])],
				closePane: vi.fn()
			}
		});

		// A throw must not abort the draw: the fallback still has to run.
		await vi.waitFor(() => expect(mapProvider.flyTo).toHaveBeenCalled());
		await new Promise((resolve) => setTimeout(resolve, 50));
		process.off('unhandledRejection', onRejection);

		expect(rejections.map((r) => String(r?.message ?? r))).toEqual([]);
		expect(consoleError).toHaveBeenCalledWith(
			'Error creating itinerary leg polyline:',
			expect.any(Error)
		);
		expect(mapProvider.flyTo).toHaveBeenCalledWith(
			expect.closeTo(47.65, 5),
			expect.closeTo(-122.35, 5),
			13
		);

		consoleError.mockRestore();
		unmount();
	});
});

// The partial-shape toast and the fit-to-itinerary camera work live in the same
// drawRoute pass, so they are exercised together here: a leg can go missing from
// the map while the remaining legs still need framing.
describe('TripPlanModal partial-shape warnings', () => {
	let mapProvider;

	beforeEach(() => {
		notifications.dismiss();
		mapProvider = makeMapProvider();
	});

	afterEach(() => {
		notifications.dismiss();
		vi.clearAllMocks();
	});

	function renderWith(itineraries) {
		return render(TripPlanModal, {
			props: { mapProvider, itineraries, closePane: vi.fn() }
		});
	}

	it('warns and still fits the map when only some legs draw', async () => {
		mapProvider.createPolyline = vi.fn(async (shape) =>
			shape === 'bad_shape' ? null : { id: 'line-ok' }
		);

		const { unmount } = renderWith([
			makeItinerary([
				makeLeg({ legGeometry: { points: 'good_shape' } }),
				makeLeg({ legGeometry: { points: 'bad_shape' } })
			])
		]);

		await vi.waitFor(() => expect(mapProvider.fitToPolylines).toHaveBeenCalled());

		const active = get(notifications);
		expect(active?.variant).toBe('warning');
		expect(active?.message).toBe('notifications.route_shape_partial');
		// The legs that did draw are still worth framing.
		expect(mapProvider.flyTo).not.toHaveBeenCalled();

		unmount();
	});

	it('counts a leg with no geometry at all toward the gap', async () => {
		const { unmount } = renderWith([
			makeItinerary([
				makeLeg({ legGeometry: { points: 'shape_a' } }),
				makeLeg({ legGeometry: undefined })
			])
		]);

		await vi.waitFor(() => expect(mapProvider.fitToPolylines).toHaveBeenCalled());

		// The geometry-less leg is skipped before createPolyline, but still counted.
		expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1);
		expect(get(notifications)?.variant).toBe('warning');

		unmount();
	});

	it('stays quiet when every leg draws', async () => {
		const { unmount } = renderWith([
			makeItinerary([
				makeLeg({ legGeometry: { points: 'shape_a' } }),
				makeLeg({ legGeometry: { points: 'shape_b' } })
			])
		]);

		await vi.waitFor(() => expect(mapProvider.fitToPolylines).toHaveBeenCalled());

		expect(get(notifications)).toBeNull();

		unmount();
	});

	it('raises no stale warning from a draw that was superseded mid-flight', async () => {
		let releaseFirst;
		const firstCreate = new Promise((resolve) => {
			releaseFirst = resolve;
		});
		let call = 0;
		mapProvider.createPolyline = vi.fn(() => {
			call += 1;
			// The first itinerary's only leg fails to decode — but not until after
			// the user has already switched to the second tab.
			if (call === 1) return firstCreate.then(() => null);
			return Promise.resolve({ id: `line-${call}` });
		});

		const { unmount } = renderWith([
			makeItinerary([makeLeg({ legGeometry: { points: 'shape_a' } })], 600),
			makeItinerary([makeLeg({ legGeometry: { points: 'shape_b' } })], 900)
		]);

		await vi.waitFor(() => expect(mapProvider.createPolyline).toHaveBeenCalledTimes(1));

		const itineraryTabs = itineraryRows();
		await userEvent.click(itineraryTabs[1]);

		await vi.waitFor(() => expect(mapProvider.fitToPolylines).toHaveBeenCalled());

		releaseFirst();
		await tick();
		await Promise.resolve();

		// The abandoned draw must not warn about an itinerary no longer on screen.
		expect(get(notifications)).toBeNull();

		unmount();
	});

	it('clears its own warning when the modal closes', async () => {
		mapProvider.createPolyline = vi.fn().mockResolvedValue(null);

		const { unmount } = renderWith([
			makeItinerary([makeLeg({ legGeometry: { points: 'bad_shape' } })])
		]);

		await vi.waitFor(() => expect(get(notifications)?.variant).toBe('warning'));

		unmount();

		expect(get(notifications)).toBeNull();
	});

	it('leaves a newer notification alone when the modal closes', async () => {
		mapProvider.createPolyline = vi.fn().mockResolvedValue(null);

		const { unmount } = renderWith([
			makeItinerary([makeLeg({ legGeometry: { points: 'bad_shape' } })])
		]);

		await vi.waitFor(() => expect(get(notifications)?.variant).toBe('warning'));

		// Something else takes over the toast slot before the modal is dismissed.
		const otherId = notifications.show({ message: 'unrelated', variant: 'error' });
		unmount();

		expect(get(notifications)?.id).toBe(otherId);
	});
});

describe('TripPlanModal options', () => {
	const props = () => ({
		mapProvider: makeMapProvider(),
		itineraries: [],
		closePane: vi.fn(),
		handleTripPlan: vi.fn(),
		clearTripItineraries: vi.fn()
	});

	it('opens Options in the panel, and its one way back returns to the form', async () => {
		const user = userEvent.setup();
		const given = props();
		render(TripPlanModal, { props: given });

		await user.click(screen.getByRole('button', { name: 'trip-planner.options' }));
		expect(screen.getByRole('heading', { name: 'trip-planner.trip_options' })).toBeInTheDocument();
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(screen.queryByRole('combobox', { name: /from/ })).not.toBeInTheDocument();

		await user.click(screen.getByRole('button', { name: 'sheet.back' }));
		expect(given.closePane).not.toHaveBeenCalled();
		expect(screen.getByRole('heading', { name: 'tabs.plan_trip' })).toBeInTheDocument();
		expect(screen.getByRole('button', { name: 'trip-planner.options' })).toHaveFocus();
	});

	it('Escape leaves Options before it leaves the planner', async () => {
		const user = userEvent.setup();
		const given = props();
		render(TripPlanModal, { props: given });
		await user.click(screen.getByRole('button', { name: 'trip-planner.options' }));
		await user.keyboard('{Escape}');
		expect(screen.getByRole('heading', { name: 'tabs.plan_trip' })).toBeInTheDocument();
		expect(given.closePane).not.toHaveBeenCalled();
		await user.keyboard('{Escape}');
		expect(given.closePane).toHaveBeenCalledOnce();
	});
});

describe('TripPlanModal showForm embedding', () => {
	it('closes on Escape from a search field when no autocomplete popup is open', async () => {
		const closePane = vi.fn();
		const { unmount } = render(TripPlanModal, {
			props: {
				mapProvider: makeMapProvider(),
				itineraries: [],
				closePane,
				snap: 'half',
				showForm: true,
				handleTripPlan: vi.fn(),
				clearTripItineraries: vi.fn()
			}
		});

		const input = await vi.waitFor(() => {
			const element = document.querySelector('#from-location-input');
			expect(element).toBeInTheDocument();
			return element;
		});
		await fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' });

		expect(closePane).toHaveBeenCalledOnce();
		unmount();
	});

	it('embeds the plan form when showForm is true and skips empty state before planning', async () => {
		const mapProvider = makeMapProvider();
		const { queryByText, unmount } = render(TripPlanModal, {
			props: {
				mapProvider,
				itineraries: [],
				closePane: vi.fn(),
				snap: 'half',
				showForm: true,
				handleTripPlan: vi.fn(),
				clearTripItineraries: vi.fn()
			}
		});

		await vi.waitFor(() => {
			expect(document.querySelector('#from-location-input')).toBeInTheDocument();
		});
		expect(document.querySelector('#to-location-input')).toBeInTheDocument();
		expect(queryByText('trip-planner.no_itineraries_found')).toBeNull();
		expect(mapProvider.fitToPolylines).not.toHaveBeenCalled();

		unmount();
	});

	it("says what went wrong instead of 'no itineraries' when the request failed", () => {
		render(TripPlanModal, {
			props: {
				mapProvider: makeMapProvider(),
				itineraries: [],
				closePane: vi.fn(),
				tripPlanAttempted: true,
				error: { id: 'REQUEST_FAILED', msg: 'Please try again.' },
				handleTripPlan: vi.fn(),
				clearTripItineraries: vi.fn()
			}
		});
		expect(screen.getByRole('alert')).toHaveTextContent('Please try again.');
		expect(screen.queryByText('trip-planner.no_itineraries_found')).not.toBeInTheDocument();
	});

	it('shows the empty state on mobile after a plan returns zero itineraries', async () => {
		const mapProvider = makeMapProvider();
		const { getByText, unmount } = render(TripPlanModal, {
			props: {
				mapProvider,
				itineraries: [],
				closePane: vi.fn(),
				snap: 'half',
				showForm: true,
				tripPlanAttempted: true,
				handleTripPlan: vi.fn(),
				clearTripItineraries: vi.fn()
			}
		});

		let message;
		await vi.waitFor(() => {
			message = getByText('trip-planner.no_itineraries_found');
			expect(message).toBeInTheDocument();
		});

		// On the mobile sheet the empty state sits below the form, so it must size
		// to its content — h-full would center it past the visible body.
		expect(message.closest('div').className).not.toContain('h-full');

		unmount();
	});
});
