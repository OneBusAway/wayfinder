import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listMock, mockGetAgencyFilter } = vi.hoisted(() => ({
	listMock: vi.fn(),
	mockGetAgencyFilter: vi.fn<() => Set<string> | null>(() => null)
}));

vi.mock('$lib/obaSdk.js', () => ({
	default: { stopsForRoute: { list: listMock } },
	callOBA: async (call: () => Promise<unknown>) => call()
}));

vi.mock('$lib/agencyFilter.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('$lib/agencyFilter.js')>();
	return {
		...actual,
		getAgencyFilter: () => mockGetAgencyFilter()
	};
});

import { GET } from '$src/routes/api/oba/stops-for-route/[routeId]/+server.js';

const routeStopsEvent = (routeId: string) =>
	({ params: { routeId } }) as unknown as Parameters<typeof GET>[0];

describe('GET /api/oba/stops-for-route/[routeId]', () => {
	beforeEach(() => {
		mockGetAgencyFilter.mockReturnValue(null);
		listMock.mockReset();
	});

	it('leaves references.routes and references.stops untouched when agency filter is unset', async () => {
		const upstream = {
			code: 200,
			data: {
				entry: { routeId: '40_102767', stopIds: ['1_450'] },
				references: {
					routes: [
						{ id: '1_100001', agencyId: '1', shortName: '1' },
						{ id: '40_102767', agencyId: '40', shortName: '547' }
					],
					stops: [{ id: '1_450', routeIds: ['1_100001', '40_102767'] }]
				}
			}
		};
		listMock.mockResolvedValue(structuredClone(upstream));

		const response = await GET(routeStopsEvent('40_102767'));
		const body = await response.json();

		expect(response.status).toBe(200);
		expect(body).toEqual(upstream);
	});

	it('filters references.routes and kept stops routeIds when agency filter is set', async () => {
		mockGetAgencyFilter.mockReturnValue(new Set(['40']));
		listMock.mockResolvedValue({
			code: 200,
			data: {
				entry: { routeId: '40_102767', stopIds: ['1_450', '40_565'] },
				references: {
					routes: [
						{ id: '1_100001', agencyId: '1', shortName: '1' },
						{ id: '40_102767', agencyId: '40', shortName: '547' },
						{ id: '40_597', agencyId: '40', shortName: '597' }
					],
					stops: [
						{ id: '1_450', routeIds: ['1_100001', '40_102767', '40_597'] },
						{ id: '40_565', routeIds: ['40_102767'] }
					]
				}
			}
		});

		const response = await GET(routeStopsEvent('40_102767'));
		const body = await response.json();

		expect(body.data.references.routes).toEqual([
			{ id: '40_102767', agencyId: '40', shortName: '547' },
			{ id: '40_597', agencyId: '40', shortName: '597' }
		]);
		expect(body.data.references.stops).toEqual([
			{ id: '1_450', routeIds: ['40_102767', '40_597'] },
			{ id: '40_565', routeIds: ['40_102767'] }
		]);
	});
});
