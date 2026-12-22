import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGoogleGeocode = vi.fn();
const mockBingGeocode = vi.fn();
const mockGetBoundsCache = vi.fn();

const mockState = vi.hoisted(() => ({
	provider: 'unknown'
}));

vi.mock('$env/dynamic/private', () => ({
	env: { PRIVATE_OBA_GEOCODER_API_KEY: 'test-key' }
}));

vi.mock('$env/static/private', () => ({
	get PRIVATE_OBA_GEOCODER_PROVIDER() {
		return mockState.provider;
	}
}));

vi.mock('$lib/geocoder', () => ({
	googleGeocode: (...args: unknown[]) => mockGoogleGeocode(...args),
	bingGeocode: (...args: unknown[]) => mockBingGeocode(...args)
}));

vi.mock('$lib/serverCache.js', () => ({
	getBoundsCache: (...args: unknown[]) => mockGetBoundsCache(...args)
}));

const { GET } = await import('../../routes/api/oba/geocode-location/+server.js');

describe('geocode-location endpoint', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockGetBoundsCache.mockReturnValue({ north: 48, south: 47, east: -122, west: -123 });
	});

	it('rejects unknown or empty geocoder providers without calling Bing', async () => {
		mockState.provider = '';

		await expect(
			GET({
				url: new URL('http://localhost/api/oba/geocode-location?query=Seattle')
			} as Parameters<typeof GET>[0])
		).rejects.toMatchObject({
			status: 500,
			body: {
				message: 'Invalid geocoding provider',
				code: 'INVALID_PROVIDER'
			}
		});

		expect(mockGoogleGeocode).not.toHaveBeenCalled();
		expect(mockBingGeocode).not.toHaveBeenCalled();
	});

	it('calls bingGeocode when provider is explicitly bing', async () => {
		mockState.provider = 'bing';
		mockBingGeocode.mockResolvedValue({ name: 'Seattle' });

		const response = await GET({
			url: new URL('http://localhost/api/oba/geocode-location?query=Seattle')
		} as Parameters<typeof GET>[0]);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ location: { name: 'Seattle' } });
		expect(mockBingGeocode).toHaveBeenCalledTimes(1);
		expect(mockGoogleGeocode).not.toHaveBeenCalled();
	});
});
