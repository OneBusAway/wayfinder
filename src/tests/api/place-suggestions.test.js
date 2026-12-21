/* eslint-disable no-restricted-syntax */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockFetchAutocompleteResults = vi.fn();
const mockGetBoundsCache = vi.fn();
const mockIsPocketMode = vi.fn(() => false);
const mockContextBounds = vi.fn();
const mockSuggestStops = vi.fn();

const mockEnv = vi.hoisted(() => ({
	PRIVATE_OBA_GEOCODER_API_KEY: 'test-key'
}));

vi.mock('$env/dynamic/private', () => ({
	get env() {
		return mockEnv;
	}
}));

vi.mock('$env/static/private', () => ({
	PRIVATE_OBA_GEOCODER_PROVIDER: 'google'
}));

vi.mock('$lib/geocoder', () => ({
	fetchAutocompleteResults: (...args) => mockFetchAutocompleteResults(...args)
}));

vi.mock('$lib/serverCache.js', () => ({
	getBoundsCache: (...args) => mockGetBoundsCache(...args)
}));

vi.mock('$lib/server/pocket/config', () => ({
	isPocketMode: () => mockIsPocketMode()
}));

vi.mock('$lib/server/pocket/places', () => ({
	contextBounds: (...args) => mockContextBounds(...args),
	suggestStops: (...args) => mockSuggestStops(...args)
}));

vi.mock('$lib/server/obaGeocoder', () => ({
	usesObaGeocoder: false,
	findsOnlyStops: () => false,
	obaSuggestPlaces: vi.fn()
}));

const { error } = await import('@sveltejs/kit');
const { GET } = await import('../../routes/api/oba/place-suggestions/+server.js');

describe('place-suggestions endpoint', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockGetBoundsCache.mockReturnValue(null);
		mockIsPocketMode.mockReturnValue(false);
	});

	it('returns empty suggestions without calling geocoder when query is missing or blank', async () => {
		for (const rawUrl of [
			'http://localhost/api/oba/place-suggestions',
			'http://localhost/api/oba/place-suggestions?query=',
			'http://localhost/api/oba/place-suggestions?query=%20%20%20'
		]) {
			const response = await GET({ url: new URL(rawUrl) });
			expect(response.status).toBe(200);
			const json = await response.json();
			expect(json).toEqual({ suggestions: [] });
		}

		expect(mockFetchAutocompleteResults).not.toHaveBeenCalled();
	});

	it('returns trimmed autocomplete suggestions for a valid query', async () => {
		const bounds = { north: 48, south: 47, east: -122, west: -123 };
		const suggestions = [{ placeId: 'p1', name: 'Seattle', displayText: 'Seattle, WA' }];
		mockGetBoundsCache.mockReturnValue(bounds);
		mockFetchAutocompleteResults.mockResolvedValue(suggestions);

		const response = await GET({
			url: new URL('http://localhost/api/oba/place-suggestions?query=%20Seattle%20')
		});

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ suggestions });
		expect(mockFetchAutocompleteResults).toHaveBeenCalledWith(
			'google',
			'Seattle',
			'test-key',
			bounds
		);
	});

	it('returns 500 with structured JSON error when geocoder fails', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		mockFetchAutocompleteResults.mockRejectedValue(new Error('Invalid geocoding provider'));

		const response = await GET({
			url: new URL('http://localhost/api/oba/place-suggestions?query=Seattle')
		});

		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({
			error: 'Failed to fetch place suggestions',
			message: 'Invalid geocoding provider'
		});
		errorSpy.mockRestore();
	});

	it('rethrows SvelteKit HttpError and returns 500 for non-HttpError failures', async () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		let httpErr;
		try {
			error(504, 'Upstream timeout');
		} catch (e) {
			httpErr = e;
		}
		mockFetchAutocompleteResults.mockRejectedValueOnce(httpErr);

		await expect(
			GET({
				url: new URL('http://localhost/api/oba/place-suggestions?query=Seattle')
			})
		).rejects.toMatchObject({ status: 504 });

		mockIsPocketMode.mockReturnValue(true);
		mockContextBounds.mockRejectedValueOnce(new Error('Pocket bounds unavailable'));

		const response = await GET({
			url: new URL('http://localhost/api/oba/place-suggestions?query=Seattle')
		});

		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({
			error: 'Failed to fetch place suggestions',
			message: 'Pocket bounds unavailable'
		});
		errorSpy.mockRestore();
	});
});
