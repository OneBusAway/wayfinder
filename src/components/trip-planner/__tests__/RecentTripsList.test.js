/* eslint-disable no-restricted-syntax */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import RecentTripsList from '../RecentTripsList.svelte';
import ClearRecentSearchesDialog from '../ClearRecentSearchesDialog.svelte';
import { closeClearRecentSearchesDialog } from '$stores/clearRecentSearchesDialogStore';

// Mock svelte-i18n (same pattern as TripPlanSearchField.test.js)
vi.mock('svelte-i18n', () => {
	const translations = {
		'trip-planner.remove_recent_trip': 'Remove recent trip',
		'trip-planner.recent_searches': 'Recent Searches',
		'trip-planner.recent_trip': 'Recent trip from {from} to {to}',
		'trip-planner.clear_all': 'Clear All',
		'trip-planner.clear_recent_searches': 'Clear recent searches',
		'trip-planner.clear_recent_searches_confirmation':
			'Are you sure you want to clear all recent searches?',
		'trip-planner.cancel': 'Cancel',
		'search.clear': 'Clear',
		'trip-planner.pinned_trips': 'Pinned Trips',
		'trip-planner.pin_trip': 'Pin trip from {from} to {to}',
		'trip-planner.remove_pinned_trip': 'Remove pinned trip',
		'trip-planner.pinned_trip': 'Use pinned trip from {from} to {to}',
		'trip-planner.pin_limit_reached':
			'You can only pin up to {max} trips. Please unpin a trip first.'
	};
	return {
		t: {
			subscribe: vi.fn((fn) => {
				fn((key, options) => {
					let text = translations[key] || key;
					if (options?.values) {
						Object.entries(options.values).forEach(([k, v]) => {
							text = text.replace(`{${k}}`, v);
						});
					}
					return text;
				});
				return { unsubscribe: () => {} };
			})
		}
	};
});

// Use vi.hoisted so mock variables are available inside vi.mock factories
const {
	mockRemoveTrip,
	mockClearAll,
	mockStoreValue,
	mockSubscribers,
	mockTogglePin,
	mockRemovePinnedTrip,
	mockPinnedStoreValue,
	mockPinnedSubscribers
} = vi.hoisted(() => {
	const storeValue = { current: [] };
	const subscribers = new Set();
	const pinnedStoreValue = { current: [] };
	const pinnedSubscribers = new Set();
	return {
		mockRemoveTrip: vi.fn(),
		mockClearAll: vi.fn(() => {
			storeValue.current = [];
			subscribers.forEach((subscriber) => subscriber([]));
		}),
		mockStoreValue: storeValue,
		mockSubscribers: subscribers,
		mockTogglePin: vi.fn((trip) => {
			pinnedStoreValue.current = [trip, ...pinnedStoreValue.current];
			pinnedSubscribers.forEach((subscriber) => subscriber(pinnedStoreValue.current));
			return 'pinned';
		}),
		mockRemovePinnedTrip: vi.fn((tripId) => {
			pinnedStoreValue.current = pinnedStoreValue.current.filter((t) => t.id !== tripId);
			pinnedSubscribers.forEach((subscriber) => subscriber(pinnedStoreValue.current));
		}),
		mockPinnedStoreValue: pinnedStoreValue,
		mockPinnedSubscribers: pinnedSubscribers
	};
});

vi.mock('$stores/recentTripsStore', () => ({
	recentTrips: {
		subscribe: vi.fn((fn) => {
			fn(mockStoreValue.current);
			mockSubscribers.add(fn);
			return () => mockSubscribers.delete(fn);
		}),
		removeTrip: mockRemoveTrip,
		clearAll: mockClearAll
	}
}));

vi.mock('$stores/pinnedTripsStore', () => ({
	MAX_PINNED: 5,
	pinnedTrips: {
		subscribe: vi.fn((fn) => {
			fn(mockPinnedStoreValue.current);
			mockPinnedSubscribers.add(fn);
			return () => mockPinnedSubscribers.delete(fn);
		}),
		togglePin: mockTogglePin,
		removeTrip: mockRemovePinnedTrip
	},
	isMatch: (t1, t2) =>
		t1?.fromCoords?.lat === t2?.fromCoords?.lat &&
		t1?.fromCoords?.lng === t2?.fromCoords?.lng &&
		t1?.toCoords?.lat === t2?.toCoords?.lat &&
		t1?.toCoords?.lng === t2?.toCoords?.lng
}));

describe('RecentTripsList', () => {
	let user;

	const sampleTrips = [
		{
			id: 'trip-1',
			fromPlace: 'Capitol Hill',
			toPlace: 'University District',
			fromCoords: { lat: 47.62, lng: -122.32 },
			toCoords: { lat: 47.66, lng: -122.31 }
		},
		{
			id: 'trip-2',
			fromPlace: 'Downtown',
			toPlace: 'Ballard',
			fromCoords: { lat: 47.61, lng: -122.34 },
			toCoords: { lat: 47.67, lng: -122.38 }
		}
	];

	beforeEach(() => {
		user = userEvent.setup();
		mockStoreValue.current = [];
		mockPinnedStoreValue.current = [];
		mockSubscribers.clear();
		mockPinnedSubscribers.clear();
		vi.clearAllMocks();
		closeClearRecentSearchesDialog();
	});

	function renderRecentTripsWithDialog(props) {
		const list = render(RecentTripsList, { props });
		render(ClearRecentSearchesDialog);
		return list;
	}

	describe('Rendering', () => {
		it('renders nothing when the store is empty', () => {
			mockStoreValue.current = [];
			const { container } = render(RecentTripsList, { props: { onSelect: vi.fn() } });

			expect(container.querySelector('.mt-4')).toBeNull();
		});

		it('renders trip cards with from on one line and to on another', () => {
			mockStoreValue.current = sampleTrips;

			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			expect(screen.getByText('Capitol Hill')).toBeInTheDocument();
			expect(screen.getByText('University District')).toBeInTheDocument();
			expect(screen.getByText('Downtown')).toBeInTheDocument();
			expect(screen.getByText('Ballard')).toBeInTheDocument();
		});

		it('renders a header with "Recent Searches" and a "Clear All" button', () => {
			mockStoreValue.current = sampleTrips;

			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			expect(screen.getByText('Recent Searches')).toBeInTheDocument();
			expect(screen.getByText('Clear All')).toBeInTheDocument();
		});
	});

	describe('Accessibility', () => {
		it('renders the section heading as an h2 (no skipped heading level)', () => {
			mockStoreValue.current = sampleTrips;

			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			const heading = screen.getByRole('heading', { level: 2, name: 'Recent Searches' });
			expect(heading).toBeInTheDocument();
		});

		it('uses a native button for each card with no nested interactive controls', () => {
			mockStoreValue.current = sampleTrips;

			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			const card = screen.getByText('Capitol Hill').closest('button');
			expect(card.tagName).toBe('BUTTON');
			// The delete control must be a sibling, not nested inside the card button.
			expect(card.querySelector('button')).toBeNull();
		});

		it('gives the "Clear All" button AA-compliant text color (not gray-400)', () => {
			mockStoreValue.current = sampleTrips;

			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			const clearAll = screen.getByText('Clear All');
			// gray-600 was the AA fix in #531; pin the regression (gray-400) rather than
			// the exact shade so an equal-or-better change (e.g. gray-700) still passes.
			expect(clearAll).not.toHaveClass('text-gray-400');
		});
	});

	describe('Interactions', () => {
		it('calls onSelect with the trip when a card is clicked', async () => {
			mockStoreValue.current = sampleTrips;
			const mockOnSelect = vi.fn();

			render(RecentTripsList, { props: { onSelect: mockOnSelect } });

			const firstCard = screen.getByText('Capitol Hill').closest('button');
			await user.click(firstCard);

			expect(mockOnSelect).toHaveBeenCalledTimes(1);
			expect(mockOnSelect).toHaveBeenCalledWith(sampleTrips[0]);
		});

		it('calls onSelect when a card is activated via Enter or Space', async () => {
			mockStoreValue.current = sampleTrips;
			const mockOnSelect = vi.fn();

			render(RecentTripsList, { props: { onSelect: mockOnSelect } });

			const firstCard = screen.getByText('Capitol Hill').closest('button');
			firstCard.focus();
			await user.keyboard('{Enter}');

			expect(mockOnSelect).toHaveBeenCalledTimes(1);
			expect(mockOnSelect).toHaveBeenCalledWith(sampleTrips[0]);

			mockOnSelect.mockClear();
			await user.keyboard(' ');

			expect(mockOnSelect).toHaveBeenCalledTimes(1);
			expect(mockOnSelect).toHaveBeenCalledWith(sampleTrips[0]);
		});

		it('calls removeTrip when the delete button is clicked', async () => {
			mockStoreValue.current = sampleTrips;
			const mockOnSelect = vi.fn();

			render(RecentTripsList, { props: { onSelect: mockOnSelect } });

			const removeButtons = screen.getAllByLabelText('Remove recent trip');
			await user.click(removeButtons[0]);

			expect(mockRemoveTrip).toHaveBeenCalledTimes(1);
			expect(mockRemoveTrip).toHaveBeenCalledWith('trip-1');
			expect(mockOnSelect).not.toHaveBeenCalled();
		});

		it('opens a confirmation without clearing when "Clear All" is clicked', async () => {
			mockStoreValue.current = sampleTrips;

			renderRecentTripsWithDialog({ onSelect: vi.fn() });

			await user.click(screen.getByRole('button', { name: 'Clear All' }));

			expect(
				screen.getByRole('dialog', {
					name: 'Clear recent searches'
				})
			).toHaveAccessibleDescription('Are you sure you want to clear all recent searches?');
			const cancelButton = screen.getByRole('button', { name: 'Cancel' });
			const clearButton = screen.getByRole('button', { name: 'Clear' });
			expect(cancelButton).toHaveFocus();
			await user.tab();
			expect(clearButton).toHaveFocus();
			await user.tab();
			expect(cancelButton).toHaveFocus();
			expect(mockClearAll).not.toHaveBeenCalled();
			expect(screen.getByText('Capitol Hill')).toBeInTheDocument();
			expect(screen.getByText('Downtown')).toBeInTheDocument();
		});

		it('renders the confirmation outside the RecentTripsList DOM subtree', async () => {
			mockStoreValue.current = sampleTrips;
			const { container } = renderRecentTripsWithDialog({ onSelect: vi.fn() });

			await user.click(screen.getByRole('button', { name: 'Clear All' }));

			expect(container.contains(screen.getByRole('dialog'))).toBe(false);
		});

		it('closes on Cancel and keeps the recent searches', async () => {
			mockStoreValue.current = sampleTrips;
			renderRecentTripsWithDialog({ onSelect: vi.fn() });
			const clearAllButton = screen.getByRole('button', { name: 'Clear All' });

			await user.click(clearAllButton);
			await user.click(screen.getByRole('button', { name: 'Cancel' }));

			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
			expect(mockClearAll).not.toHaveBeenCalled();
			expect(screen.getByText('Capitol Hill')).toBeInTheDocument();
			expect(screen.getByText('Downtown')).toBeInTheDocument();
			expect(clearAllButton).toHaveFocus();
		});

		it('closes and clears the recent searches when Clear is confirmed', async () => {
			mockStoreValue.current = sampleTrips;
			const { container } = renderRecentTripsWithDialog({ onSelect: vi.fn() });
			const nextFocusTarget = document.createElement('input');
			nextFocusTarget.id = 'from-location-input';
			container.append(nextFocusTarget);

			await user.click(screen.getByRole('button', { name: 'Clear All' }));
			await user.click(screen.getByRole('button', { name: 'Clear' }));

			await waitFor(() => {
				expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
				expect(screen.queryByText('Capitol Hill')).not.toBeInTheDocument();
				expect(screen.queryByText('Downtown')).not.toBeInTheDocument();
			});
			expect(mockClearAll).toHaveBeenCalledTimes(1);
			expect(nextFocusTarget).toHaveFocus();
		});

		it('closes on Escape and keeps the recent searches', async () => {
			mockStoreValue.current = sampleTrips;
			renderRecentTripsWithDialog({ onSelect: vi.fn() });
			const clearAllButton = screen.getByRole('button', { name: 'Clear All' });

			await user.click(clearAllButton);
			await user.keyboard('{Escape}');

			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
			expect(mockClearAll).not.toHaveBeenCalled();
			expect(screen.getByText('Capitol Hill')).toBeInTheDocument();
			expect(screen.getByText('Downtown')).toBeInTheDocument();
			expect(clearAllButton).toHaveFocus();
		});

		it('closes on a backdrop click and keeps the recent searches', async () => {
			mockStoreValue.current = sampleTrips;
			renderRecentTripsWithDialog({ onSelect: vi.fn() });
			const clearAllButton = screen.getByRole('button', { name: 'Clear All' });

			await user.click(clearAllButton);
			await user.click(screen.getByRole('dialog'));

			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
			expect(mockClearAll).not.toHaveBeenCalled();
			expect(screen.getByText('Capitol Hill')).toBeInTheDocument();
			expect(screen.getByText('Downtown')).toBeInTheDocument();
			expect(clearAllButton).toHaveFocus();
		});
	});

	describe('Pinned Trips', () => {
		it('renders pinned trips section when pinned trips exist', () => {
			mockPinnedStoreValue.current = [sampleTrips[0]];
			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			expect(screen.getByText('Pinned Trips')).toBeInTheDocument();
			expect(screen.getByText('Capitol Hill')).toBeInTheDocument();
		});

		it('filters pinned trips out of the recent searches list', () => {
			mockStoreValue.current = sampleTrips;
			mockPinnedStoreValue.current = [sampleTrips[0]];
			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			expect(screen.getByText('Pinned Trips')).toBeInTheDocument();
			expect(screen.getByText('Recent Searches')).toBeInTheDocument();
			expect(screen.getByText('Downtown')).toBeInTheDocument();
			expect(screen.getAllByText('Capitol Hill')).toHaveLength(1);
		});

		it('hides the Recent Searches header if all recents are pinned', () => {
			mockStoreValue.current = [sampleTrips[0]];
			mockPinnedStoreValue.current = [sampleTrips[0]];
			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			expect(screen.getByText('Pinned Trips')).toBeInTheDocument();
			expect(screen.queryByText('Recent Searches')).not.toBeInTheDocument();
		});

		it('names each trip in the Pin button aria-label and moves focus to the pinned card after pinning', async () => {
			mockStoreValue.current = sampleTrips;
			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			const firstPinButton = screen.getByRole('button', {
				name: 'Pin trip from Capitol Hill to University District'
			});
			const secondPinButton = screen.getByRole('button', {
				name: 'Pin trip from Downtown to Ballard'
			});
			expect(firstPinButton).toBeInTheDocument();
			expect(secondPinButton).toBeInTheDocument();

			await user.click(firstPinButton);

			expect(mockTogglePin).toHaveBeenCalledWith(sampleTrips[0]);
			await waitFor(() => {
				expect(
					screen.getByRole('button', {
						name: 'Use pinned trip from Capitol Hill to University District'
					})
				).toHaveFocus();
			});
		});

		it('shows a localized limit alert when togglePin returns limit', async () => {
			mockStoreValue.current = [sampleTrips[1]];
			mockPinnedStoreValue.current = [sampleTrips[0]];
			mockTogglePin.mockReturnValueOnce('limit');

			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			const pinButton = screen.getByRole('button', {
				name: 'Pin trip from Downtown to Ballard'
			});
			await user.click(pinButton);

			expect(screen.getByRole('alert')).toHaveTextContent(
				'You can only pin up to 5 trips. Please unpin a trip first.'
			);
		});

		it('keeps pin and remove actions visible on touch devices and reserves right padding on pinned rows', () => {
			mockPinnedStoreValue.current = [sampleTrips[0]];
			mockStoreValue.current = [sampleTrips[1]];
			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			const removePinnedBtn = screen.getByRole('button', { name: 'Remove pinned trip' });
			expect(removePinnedBtn.classList.contains('opacity-100')).toBe(true);
			expect(removePinnedBtn.classList.contains('[@media(hover:hover)]:opacity-0')).toBe(true);

			const pinnedCardBtn = screen.getByRole('button', {
				name: 'Use pinned trip from Capitol Hill to University District'
			});
			const pinnedTextWrapper = pinnedCardBtn.querySelector('.min-w-0');
			expect(pinnedTextWrapper.classList.contains('pr-10')).toBe(true);

			const removeRecentBtn = screen.getByRole('button', { name: 'Remove recent trip' });
			const recentActionsContainer = removeRecentBtn.parentElement;
			expect(recentActionsContainer.classList.contains('opacity-100')).toBe(true);
			expect(recentActionsContainer.classList.contains('[@media(hover:hover)]:opacity-0')).toBe(
				true
			);
		});

		it('expands action hit targets, button gap, and right padding on coarse pointers', () => {
			mockPinnedStoreValue.current = [sampleTrips[0]];
			mockStoreValue.current = [sampleTrips[1]];
			render(RecentTripsList, { props: { onSelect: vi.fn() } });

			const removePinnedBtn = screen.getByRole('button', { name: 'Remove pinned trip' });
			expect(removePinnedBtn.classList.contains('[@media(pointer:coarse)]:p-2.5')).toBe(true);

			const pinnedCardBtn = screen.getByRole('button', {
				name: 'Use pinned trip from Capitol Hill to University District'
			});
			expect(
				pinnedCardBtn.querySelector('.min-w-0').classList.contains('[@media(pointer:coarse)]:pr-12')
			).toBe(true);

			const pinRecentBtn = screen.getByRole('button', {
				name: 'Pin trip from Downtown to Ballard'
			});
			const removeRecentBtn = screen.getByRole('button', { name: 'Remove recent trip' });
			expect(pinRecentBtn.classList.contains('[@media(pointer:coarse)]:p-2.5')).toBe(true);
			expect(removeRecentBtn.classList.contains('[@media(pointer:coarse)]:p-2.5')).toBe(true);
			expect(
				removeRecentBtn.parentElement.classList.contains('[@media(pointer:coarse)]:gap-2')
			).toBe(true);

			const recentCardBtn = screen.getByRole('button', {
				name: 'Recent trip from Downtown to Ballard'
			});
			expect(
				recentCardBtn.querySelector('.min-w-0').classList.contains('[@media(pointer:coarse)]:pr-24')
			).toBe(true);
		});
	});
});
