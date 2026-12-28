/* eslint-disable no-restricted-syntax */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { get } from 'svelte/store';
import { pinnedTrips, isMatch } from '../pinnedTripsStore';

describe('pinnedTripsStore', () => {
	const tripAtoB = {
		id: 'trip-1',
		fromPlace: 'Capitol Hill',
		toPlace: 'University District',
		fromCoords: { lat: 47.62, lng: -122.32 },
		toCoords: { lat: 47.66, lng: -122.31 }
	};

	const tripBtoA = {
		id: 'trip-2',
		fromPlace: 'University District',
		toPlace: 'Capitol Hill',
		fromCoords: { lat: 47.66, lng: -122.31 },
		toCoords: { lat: 47.62, lng: -122.32 }
	};

	beforeEach(() => {
		localStorage.clear();
		pinnedTrips.clearAll();
		vi.restoreAllMocks();
	});

	it('toggles a trip on and off', () => {
		expect(pinnedTrips.togglePin(tripAtoB)).toBe('pinned');
		expect(get(pinnedTrips)).toHaveLength(1);

		expect(pinnedTrips.togglePin(tripAtoB)).toBe('unpinned');
		expect(get(pinnedTrips)).toHaveLength(0);
	});

	it('removes a specific pinned trip by id', () => {
		pinnedTrips.togglePin(tripAtoB);
		pinnedTrips.togglePin(tripBtoA);
		expect(get(pinnedTrips)).toHaveLength(2);

		pinnedTrips.removeTrip('trip-1');
		expect(get(pinnedTrips)).toEqual([tripBtoA]);
	});

	it('treats A->B and B->A as distinct trips', () => {
		pinnedTrips.togglePin(tripAtoB);
		pinnedTrips.togglePin(tripBtoA);

		expect(get(pinnedTrips)).toHaveLength(2);
		expect(isMatch(tripAtoB, tripBtoA)).toBe(false);
	});

	it('returns invalid and ignores trips with missing coordinates or place names', () => {
		expect(pinnedTrips.togglePin(null)).toBe('invalid');
		expect(pinnedTrips.togglePin({ fromPlace: 'A', toPlace: 'B' })).toBe('invalid');
		expect(
			pinnedTrips.togglePin({ fromCoords: { lat: 1, lng: 1 }, toCoords: { lat: 2, lng: 2 } })
		).toBe('invalid');
		expect(get(pinnedTrips)).toHaveLength(0);
	});

	const numberedTrip = (i) => ({
		id: `trip-${i}`,
		fromPlace: `Origin ${i}`,
		toPlace: `Dest ${i}`,
		fromCoords: { lat: 47.0 + i * 0.01, lng: -122.0 },
		toCoords: { lat: 47.5 + i * 0.01, lng: -122.5 }
	});

	it('caps pinned trips at 5 and returns limit status without dropping oldest', () => {
		for (let i = 0; i < 5; i++) {
			expect(pinnedTrips.togglePin(numberedTrip(i))).toBe('pinned');
		}

		expect(pinnedTrips.togglePin(numberedTrip(5))).toBe('limit');
		expect(get(pinnedTrips).map((t) => t.id)).toEqual([
			'trip-4',
			'trip-3',
			'trip-2',
			'trip-1',
			'trip-0'
		]);
	});

	it('loads a saved list over the limit unchanged and blocks new pins until it is under', async () => {
		const saved = Array.from({ length: 7 }, (_, i) => numberedTrip(i));
		vi.spyOn(localStorage, 'getItem').mockReturnValueOnce(JSON.stringify(saved));
		const setItemSpy = vi.spyOn(localStorage, 'setItem');
		vi.resetModules();
		const { pinnedTrips: store } = await import('../pinnedTripsStore');
		const extra = numberedTrip(10);

		expect(get(store)).toEqual(saved);
		expect(store.togglePin(extra)).toBe('limit');
		expect(get(store)).toEqual(saved);
		expect(setItemSpy).not.toHaveBeenCalled();

		store.removeTrip('trip-0');
		store.removeTrip('trip-1');
		expect(store.togglePin(extra)).toBe('limit');

		store.removeTrip('trip-2');
		expect(store.togglePin(extra)).toBe('pinned');
		expect(get(store)).toHaveLength(5);
	});

	it('handles corrupted localStorage and filters malformed entries on load', async () => {
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const getItemSpy = vi.spyOn(localStorage, 'getItem');

		getItemSpy.mockReturnValueOnce('{not-valid-json');
		vi.resetModules();
		const { pinnedTrips: freshStoreCorrupt } = await import('../pinnedTripsStore');
		expect(get(freshStoreCorrupt)).toEqual([]);

		getItemSpy.mockReturnValueOnce(
			JSON.stringify([{ id: 'bad-entry', fromCoords: { lat: 1, lng: 1 } }, tripAtoB])
		);
		vi.resetModules();
		const { pinnedTrips: freshStoreFiltered } = await import('../pinnedTripsStore');
		expect(get(freshStoreFiltered)).toEqual([tripAtoB]);

		getItemSpy.mockRestore();
		consoleSpy.mockRestore();
	});

	it('handles localStorage write errors gracefully', () => {
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
			throw new Error('QuotaExceededError');
		});

		expect(() => pinnedTrips.togglePin(tripAtoB)).not.toThrow();
		expect(get(pinnedTrips)).toHaveLength(1);

		setItemSpy.mockRestore();
		consoleSpy.mockRestore();
	});
});
