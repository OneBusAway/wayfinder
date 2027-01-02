import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
	MockOnebusawaySDKError,
	MockAPIError,
	MockNotFoundError,
	MockAPIConnectionError,
	MockAPIConnectionTimeoutError,
	mockStopRetrieve,
	mockArrivalAndDepartureList,
	mockTripRetrieve,
	mockGetAgencyFilter
} = vi.hoisted(() => {
	class MockOnebusawaySDKError extends Error {
		constructor(message?: string) {
			super(message);
			this.name = 'OnebusawaySDKError';
		}
	}
	class MockAPIError extends MockOnebusawaySDKError {
		status: number | undefined;
		constructor(status?: number, errorData?: unknown, message?: string) {
			super(message || `${status}`);
			this.name = 'APIError';
			this.status = status;
		}
	}
	class MockNotFoundError extends MockAPIError {
		constructor(status = 404, errorData?: unknown, message?: string) {
			super(status, errorData, message || 'Not found');
			this.name = 'NotFoundError';
		}
	}
	class MockAPIConnectionError extends MockAPIError {
		constructor(message?: string) {
			super(undefined, undefined, message || 'Connection error');
			this.name = 'APIConnectionError';
			this.status = undefined;
		}
	}
	class MockAPIConnectionTimeoutError extends MockAPIConnectionError {
		constructor(message?: string) {
			super(message || 'Connection timeout');
			this.name = 'APIConnectionTimeoutError';
		}
	}
	return {
		MockOnebusawaySDKError,
		MockAPIError,
		MockNotFoundError,
		MockAPIConnectionError,
		MockAPIConnectionTimeoutError,
		mockStopRetrieve: vi.fn(),
		mockArrivalAndDepartureList: vi.fn(),
		mockTripRetrieve: vi.fn(),
		mockGetAgencyFilter: vi.fn<() => Set<string> | null>(() => null)
	};
});

vi.mock('onebusaway-sdk', () => {
	class MockOneBusAway {
		static OnebusawaySDKError = MockOnebusawaySDKError;
		static APIError = MockAPIError;
		static NotFoundError = MockNotFoundError;
		static APIConnectionError = MockAPIConnectionError;
		static APIConnectionTimeoutError = MockAPIConnectionTimeoutError;

		stop = { retrieve: mockStopRetrieve };
		arrivalAndDeparture = { list: mockArrivalAndDepartureList };
		trip = { retrieve: mockTripRetrieve };
	}
	return {
		default: MockOneBusAway,
		OnebusawaySDKError: MockOnebusawaySDKError,
		APIError: MockAPIError,
		NotFoundError: MockNotFoundError,
		APIConnectionError: MockAPIConnectionError,
		APIConnectionTimeoutError: MockAPIConnectionTimeoutError
	};
});

vi.mock('$env/static/public', () => ({
	PUBLIC_OBA_SERVER_URL: 'https://test-api.example.com'
}));

vi.mock('$env/static/private', () => ({
	PRIVATE_OBA_API_KEY: 'test-api-key'
}));

vi.mock('$lib/agencyFilter.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/agencyFilter.js')>();
	return {
		...actual,
		getAgencyFilter: () => mockGetAgencyFilter()
	};
});

import { GET as getStop } from '../../routes/api/oba/stop/[stopID]/+server.js';
import { GET as getArrivals } from '../../routes/api/oba/arrivals-and-departures-for-stop/[id]/+server.js';
import { GET as getTrip } from '../../routes/api/oba/trip/[tripId]/+server.js';

const createStopEvent = (stopID: string) =>
	({ params: { stopID } }) as unknown as Parameters<typeof getStop>[0];

const createArrivalsEvent = (id: string, url: string) =>
	({
		params: { id },
		url: new URL(url)
	}) as unknown as Parameters<typeof getArrivals>[0];

const createTripEvent = (tripId: string) =>
	({ params: { tripId } }) as unknown as Parameters<typeof getTrip>[0];

describe('OBA API Routes error mapping (Puget Sound & upstream behaviors)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockGetAgencyFilter.mockReturnValue(null);
	});

	describe('GET /api/oba/stop/[stopID]', () => {
		it('returns 200 with JSON payload when stop exists', async () => {
			const mockStop = { code: 200, data: { entry: { id: '1_75403', name: 'Pine St' } } };
			mockStopRetrieve.mockResolvedValue(mockStop);

			const response = await getStop(createStopEvent('1_75403'));
			const body = await response.json();

			expect(response.status).toBe(200);
			expect(body).toEqual(mockStop);
		});

		it('throws 404 when OBA stop.retrieve returns null (Puget Sound missing stop behavior)', async () => {
			mockStopRetrieve.mockResolvedValue(null);

			await expect(getStop(createStopEvent('1_DOESNOTEXIST'))).rejects.toMatchObject({
				status: 404,
				body: { message: 'Unable to fetch stop.' }
			});
		});

		it('throws 404 when OBA stop.retrieve throws NotFoundError', async () => {
			mockStopRetrieve.mockRejectedValue(new MockNotFoundError(404, {}, 'Not found'));

			await expect(getStop(createStopEvent('1_DOESNOTEXIST'))).rejects.toMatchObject({
				status: 404,
				body: { message: 'Unable to fetch stop.' }
			});
		});

		it('throws 502 when upstream returns 401 or 403 (avoiding exposing rider auth errors)', async () => {
			mockStopRetrieve.mockRejectedValue(new MockAPIError(401, {}, 'Unauthorized'));

			await expect(getStop(createStopEvent('1_75403'))).rejects.toMatchObject({
				status: 502,
				body: { message: 'Unable to fetch stop.' }
			});
		});

		it('leaves mixed-agency routeIds and references.routes untouched when agency filter is unset', async () => {
			const mockStop = {
				code: 200,
				data: {
					entry: { id: '1_450', routeIds: ['1_100001', '40_597'] },
					references: {
						routes: [
							{ id: '1_100001', agencyId: '1', shortName: '1' },
							{ id: '40_597', agencyId: '40', shortName: '597' }
						]
					}
				}
			};
			mockStopRetrieve.mockResolvedValue(structuredClone(mockStop));

			const response = await getStop(createStopEvent('1_450'));
			const body = await response.json();

			expect(body).toEqual(mockStop);
		});

		it('filters entry.routeIds and references.routes when agency filter is set', async () => {
			mockGetAgencyFilter.mockReturnValue(new Set(['40']));
			mockStopRetrieve.mockResolvedValue({
				code: 200,
				data: {
					entry: { id: '1_450', routeIds: ['1_100001', '40_597'] },
					references: {
						routes: [
							{ id: '1_100001', agencyId: '1', shortName: '1' },
							{ id: '40_597', agencyId: '40', shortName: '597' }
						]
					}
				}
			});

			const response = await getStop(createStopEvent('1_450'));
			const body = await response.json();

			expect(body.data.entry.routeIds).toEqual(['40_597']);
			expect(body.data.references.routes).toEqual([
				{ id: '40_597', agencyId: '40', shortName: '597' }
			]);
		});
	});

	describe('GET /api/oba/arrivals-and-departures-for-stop/[id]', () => {
		it('returns 200 with arrivals data when stop exists', async () => {
			const mockData = { code: 200, data: { entry: { arrivalsAndDepartures: [] } } };
			mockArrivalAndDepartureList.mockResolvedValue(mockData);

			const response = await getArrivals(
				createArrivalsEvent(
					'1_75403',
					'http://localhost/api/oba/arrivals-and-departures-for-stop/1_75403'
				)
			);
			const body = await response.json();

			expect(response.status).toBe(200);
			expect(body).toEqual(mockData);
		});

		it('throws 404 when OBA returns HTTP 404 (SDK throws NotFoundError)', async () => {
			mockArrivalAndDepartureList.mockRejectedValue(new MockNotFoundError(404, {}, 'Not found'));

			await expect(
				getArrivals(
					createArrivalsEvent(
						'1_DOESNOTEXIST',
						'http://localhost/api/oba/arrivals-and-departures-for-stop/1_DOESNOTEXIST'
					)
				)
			).rejects.toMatchObject({
				status: 404,
				body: { message: 'Unable to fetch arrivals-and-departures-for-stop.' }
			});
		});

		it('throws 502 when upstream rate limit is hit (429)', async () => {
			mockArrivalAndDepartureList.mockRejectedValue(new MockAPIError(429, {}, 'Too Many Requests'));

			await expect(
				getArrivals(
					createArrivalsEvent(
						'1_75403',
						'http://localhost/api/oba/arrivals-and-departures-for-stop/1_75403'
					)
				)
			).rejects.toMatchObject({
				status: 502,
				body: { message: 'Unable to fetch arrivals-and-departures-for-stop.' }
			});
		});

		it('leaves references.routes and references.stops untouched when agency filter is unset', async () => {
			const mockData = {
				code: 200,
				data: {
					entry: { arrivalsAndDepartures: [{ routeId: '1_100001' }, { routeId: '40_597' }] },
					references: {
						routes: [
							{ id: '1_100001', agencyId: '1', shortName: '1' },
							{ id: '40_597', agencyId: '40', shortName: '597' }
						],
						stops: [{ id: '1_450', routeIds: ['1_100001', '40_597'] }]
					}
				}
			};
			mockArrivalAndDepartureList.mockResolvedValue(structuredClone(mockData));

			const response = await getArrivals(
				createArrivalsEvent(
					'1_450',
					'http://localhost/api/oba/arrivals-and-departures-for-stop/1_450'
				)
			);
			const body = await response.json();

			expect(body).toEqual(mockData);
		});

		it('filters arrivals, references.routes, and references.stops routeIds when agency filter is set', async () => {
			mockGetAgencyFilter.mockReturnValue(new Set(['40']));
			mockArrivalAndDepartureList.mockResolvedValue({
				code: 200,
				data: {
					entry: {
						arrivalsAndDepartures: [{ routeId: '1_100001' }, { routeId: '40_597' }]
					},
					references: {
						routes: [
							{ id: '1_100001', agencyId: '1', shortName: '1' },
							{ id: '40_597', agencyId: '40', shortName: '597' }
						],
						stops: [
							{ id: '1_450', routeIds: ['1_100001', '40_597'] },
							{ id: '40_C05', routeIds: [] }
						]
					}
				}
			});

			const response = await getArrivals(
				createArrivalsEvent(
					'1_450',
					'http://localhost/api/oba/arrivals-and-departures-for-stop/1_450'
				)
			);
			const body = await response.json();

			expect(body.data.entry.arrivalsAndDepartures).toEqual([{ routeId: '40_597' }]);
			expect(body.data.references.routes).toEqual([
				{ id: '40_597', agencyId: '40', shortName: '597' }
			]);
			expect(body.data.references.stops).toEqual([
				{ id: '1_450', routeIds: ['40_597'] },
				{ id: '40_C05', routeIds: [] }
			]);
		});
	});

	describe('GET /api/oba/trip/[tripId]', () => {
		it('returns 200 with trip data when trip exists', async () => {
			const mockTrip = { code: 200, data: { entry: { id: '1_12345' } } };
			mockTripRetrieve.mockResolvedValue(mockTrip);

			const response = await getTrip(createTripEvent('1_12345'));
			const body = await response.json();

			expect(response.status).toBe(200);
			expect(body).toEqual(mockTrip);
		});

		it('throws 404 when OBA returns HTTP 404 (SDK throws NotFoundError)', async () => {
			mockTripRetrieve.mockRejectedValue(new MockNotFoundError(404, {}, 'Not found'));

			await expect(getTrip(createTripEvent('1_DOESNOTEXIST'))).rejects.toMatchObject({
				status: 404,
				body: { message: 'Unable to fetch trip.' }
			});
		});

		it('throws 502 when upstream OBA server encounters 500 error', async () => {
			mockTripRetrieve.mockRejectedValue(new MockAPIError(500, {}, 'Internal Server Error'));

			await expect(getTrip(createTripEvent('1_12345'))).rejects.toMatchObject({
				status: 502,
				body: { message: 'Unable to fetch trip.' }
			});
		});
	});
});
