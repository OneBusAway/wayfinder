/* eslint-disable no-restricted-syntax */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { error } from '@sveltejs/kit';

const { retrieve, callOBA, mockEnv } = vi.hoisted(() => ({
	retrieve: vi.fn(),
	callOBA: vi.fn(),
	mockEnv: { PRIVATE_OBA_AGENCY_FILTER: '' }
}));

vi.mock('$env/dynamic/private', () => ({
	get env() {
		return mockEnv;
	}
}));

vi.mock('$lib/obaSdk.js', () => ({
	default: { stop: { retrieve: (...a) => retrieve(...a) } },
	callOBA
}));

import { load } from '../../routes/(map)/map/stops/[stopID]/+page.server.js';

describe('/(map)/map/stops/[stopID] load', () => {
	beforeEach(() => {
		mockEnv.PRIVATE_OBA_AGENCY_FILTER = '';
		retrieve.mockReset();
		callOBA.mockReset();
		callOBA.mockImplementation(async (call) => (typeof call === 'function' ? call() : call));
		vi.spyOn(console, 'error').mockImplementation(() => {});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	test('returns the stop entry for the requested id', async () => {
		const entry = { id: '1_75403', lat: 47.6, lon: -122.3, name: 'Pine St & 3rd Ave' };
		retrieve.mockResolvedValue({ data: { entry } });

		const result = await load({ params: { stopID: '1_75403' } });

		expect(retrieve).toHaveBeenCalledWith('1_75403');
		expect(result).toEqual({ stopData: entry });
	});

	test("includes the stop's own routes, which pick its icon", async () => {
		const entry = { id: '1_1', routeIds: ['1_10'] };
		const routes = [
			{ id: '1_10', type: 1 },
			{ id: '1_99', type: 3 }
		];
		retrieve.mockResolvedValue({ data: { entry, references: { routes } } });

		const result = await load({ params: { stopID: '1_1' } });

		expect(result.stopData.routes).toEqual([routes[0]]);
	});

	test('degrades to a map with no selected stop when the lookup returns 502', async () => {
		callOBA.mockImplementation(async () => {
			error(502, 'Unable to fetch stop.');
		});

		const result = await load({ params: { stopID: '1_99266' } });

		expect(result).toEqual({ stopData: null });
	});

	test('still errors when the stop does not exist', async () => {
		callOBA.mockImplementation(async () => {
			error(404, 'Unable to fetch stop.');
		});

		await expect(load({ params: { stopID: '1_DOESNOTEXIST' } })).rejects.toMatchObject({
			status: 404,
			body: { message: 'Unable to fetch stop.' }
		});
	});

	test('still errors when the stop id is rejected as a bad request', async () => {
		callOBA.mockImplementation(async () => {
			error(400, 'Unable to fetch stop.');
		});

		await expect(load({ params: { stopID: 'bad' } })).rejects.toMatchObject({
			status: 400
		});
	});

	test('leaves mixed-agency routeIds and routes untouched when agency filter is unset', async () => {
		const entry = { id: '1_450', routeIds: ['1_100001', '40_597'] };
		const routes = [
			{ id: '1_100001', agencyId: '1', shortName: '1' },
			{ id: '40_597', agencyId: '40', shortName: '597' }
		];
		retrieve.mockResolvedValue({ data: { entry, references: { routes } } });

		const result = await load({ params: { stopID: '1_450' } });

		expect(result.stopData.routeIds).toEqual(['1_100001', '40_597']);
		expect(result.stopData.routes).toEqual(routes);
	});

	test('filters routeIds and attached routes on shared stops when PRIVATE_OBA_AGENCY_FILTER is set', async () => {
		mockEnv.PRIVATE_OBA_AGENCY_FILTER = '40';
		const entry = {
			id: '1_450',
			routeIds: ['1_100001', '1_100089', '40_102767', '40_597']
		};
		const routes = [
			{ id: '1_100001', agencyId: '1', shortName: '1' },
			{ id: '1_100089', agencyId: '1', shortName: '2' },
			{ id: '40_102767', agencyId: '40', shortName: '547' },
			{ id: '40_597', agencyId: '40', shortName: '597' }
		];
		retrieve.mockResolvedValue({ data: { entry, references: { routes } } });

		const result = await load({ params: { stopID: '1_450' } });

		expect(result.stopData.routeIds).toEqual(['40_102767', '40_597']);
		expect(result.stopData.routes).toEqual([
			{ id: '40_102767', agencyId: '40', shortName: '547' },
			{ id: '40_597', agencyId: '40', shortName: '597' }
		]);
	});

	test('clears routeIds and routes when a stop only serves filtered-out agencies', async () => {
		mockEnv.PRIVATE_OBA_AGENCY_FILTER = '40';
		const entry = { id: '1_75403', routeIds: ['1_100259', '1_102768'] };
		const routes = [
			{ id: '1_100259', agencyId: '1', shortName: '67' },
			{ id: '1_102768', agencyId: '1', shortName: '72' }
		];
		retrieve.mockResolvedValue({ data: { entry, references: { routes } } });

		const result = await load({ params: { stopID: '1_75403' } });

		expect(result.stopData.routeIds).toEqual([]);
		expect(result.stopData.routes).toEqual([]);
	});
});
