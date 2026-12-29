/* eslint-disable no-restricted-syntax */
import { describe, test, expect, vi, beforeEach } from 'vitest';

const mockEnv = vi.hoisted(() => ({
	PRIVATE_OBA_AGENCY_FILTER: ''
}));

vi.mock('$env/dynamic/private', () => ({
	get env() {
		return mockEnv;
	}
}));

const retrieveMock = vi.fn();
const listMock = vi.fn();

vi.mock('$lib/obaSdk.js', () => ({
	default: {
		stop: { retrieve: (...args) => retrieveMock(...args) },
		arrivalAndDeparture: { list: (...args) => listMock(...args) }
	},
	callOBA: async (fn) => (typeof fn === 'function' ? fn() : fn)
}));

import { load } from '../../routes/stops/[stopID]/+page.server.js';

describe('/stops/[stopID] +page.server load', () => {
	beforeEach(() => {
		mockEnv.PRIVATE_OBA_AGENCY_FILTER = '';
		retrieveMock.mockReset();
		listMock.mockReset();
	});

	test('leaves routes and routeIds untouched when agency filter is unset', async () => {
		const stopEntry = {
			id: '1_75403',
			name: 'Pine St & 3rd Ave',
			routeIds: ['1_10', '40_550']
		};
		const routes = [
			{ id: '1_10', agencyId: '1', shortName: '10' },
			{ id: '40_550', agencyId: '40', shortName: '550' }
		];
		const arrivals = [{ routeId: '1_10' }, { routeId: '40_550' }];

		retrieveMock.mockResolvedValue({
			data: {
				entry: stopEntry,
				references: { routes }
			}
		});
		listMock.mockResolvedValue({
			data: {
				entry: { arrivalsAndDepartures: arrivals }
			}
		});

		const result = await load({ params: { stopID: '1_75403' } });

		expect(result.stopData.entry.routeIds).toEqual(['1_10', '40_550']);
		expect(result.stopData.references.routes).toEqual(routes);
		expect(result.arrivalsAndDeparturesResponse.data.entry.arrivalsAndDepartures).toEqual(arrivals);
	});

	test('filters references.routes, entry.routeIds, and arrivals when agency filter is configured', async () => {
		mockEnv.PRIVATE_OBA_AGENCY_FILTER = '1';

		const stopEntry = {
			id: '1_75403',
			name: 'Pine St & 3rd Ave',
			routeIds: ['1_10', '40_550']
		};
		const routes = [
			{ id: '1_10', agencyId: '1', shortName: '10' },
			{ id: '40_550', agencyId: '40', shortName: '550' }
		];
		const arrivals = [{ routeId: '1_10' }, { routeId: '40_550' }];

		retrieveMock.mockResolvedValue({
			data: {
				entry: stopEntry,
				references: { routes }
			}
		});
		listMock.mockResolvedValue({
			data: {
				entry: { arrivalsAndDepartures: arrivals }
			}
		});

		const result = await load({ params: { stopID: '1_75403' } });

		// Only agency 1 items survive; agency 40 is filtered out
		expect(result.stopData.entry.routeIds).toEqual(['1_10']);
		expect(result.stopData.references.routes).toEqual([
			{ id: '1_10', agencyId: '1', shortName: '10' }
		]);
		expect(result.arrivalsAndDeparturesResponse.data.entry.arrivalsAndDepartures).toEqual([
			{ routeId: '1_10' }
		]);
	});

	test('asks for the stop and its arrivals at the same time', async () => {
		let answerStop;
		retrieveMock.mockReturnValue(new Promise((resolve) => (answerStop = resolve)));
		listMock.mockResolvedValue({ data: { entry: { arrivalsAndDepartures: [] } } });

		const loading = load({ params: { stopID: '1_1' } });
		expect(listMock).toHaveBeenCalledWith('1_1');

		answerStop({ data: { entry: { id: '1_1' } } });
		await expect(loading).resolves.toMatchObject({ stopID: '1_1' });
	});

	test("reports the stop's error when both fail", async () => {
		retrieveMock.mockRejectedValue(new Error('no such stop'));
		listMock.mockRejectedValue(new Error('no arrivals'));

		await expect(load({ params: { stopID: '1_1' } })).rejects.toThrow('no such stop');
	});
});
