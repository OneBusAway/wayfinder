/* eslint-disable no-restricted-syntax */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockEnv = vi.hoisted(() => ({
	PRIVATE_SIDECAR_API_BASE_URL: '',
	PRIVATE_SIDECAR_REGION_ID: '1',
	PRIVATE_SIDECAR_SHOW_TEST_ALERTS: 'false'
}));

vi.mock('$env/dynamic/private', () => ({
	get env() {
		return mockEnv;
	}
}));

vi.mock('$lib/urls', async (importOriginal) => ({
	...(await importOriginal()),
	buildURL: vi.fn((...args) => `${args[0]}/${args[1]}`)
}));

vi.mock('$lib/agencyFilter.js', () => ({
	getAgencyFilter: vi.fn(() => null),
	alertBelongsToAgency: vi.fn(() => true)
}));

vi.mock('gtfs-realtime-bindings', () => ({
	default: {
		transit_realtime: {
			FeedMessage: {
				decode: vi.fn(() => ({ entity: [] }))
			},
			Alert: {
				SeverityLevel: {
					SEVERE: 3,
					WARNING: 2
				}
			}
		}
	}
}));

import { GET } from '../../routes/api/oba/alerts/+server.js';
import { buildURL } from '$lib/urls';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import {
	isStartDateWithin24Hours,
	isHighSeverity,
	isAgencyWideAlert,
	isValidAlert
} from '$lib/alerts.js';

describe('GET /api/oba/alerts', () => {
	beforeEach(() => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = '';
		mockEnv.PRIVATE_SIDECAR_REGION_ID = '1';
		mockEnv.PRIVATE_SIDECAR_SHOW_TEST_ALERTS = 'false';
		mockEnv.PRIVATE_OBACO_API_BASE_URL = '';
		mockEnv.PRIVATE_REGION_ID = '';
		mockEnv.PRIVATE_OBACO_SHOW_TEST_ALERTS = '';
		vi.restoreAllMocks();
	});

	it('returns 204 without fetching when the base URL is set but no region ID is', async () => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = 'https://sidecar.onebusaway.org/api/v1';
		mockEnv.PRIVATE_SIDECAR_REGION_ID = '';
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const fetchMock = vi.spyOn(globalThis, 'fetch');

		const response = await GET();

		expect(response.status).toBe(204);
		// Never request regions/undefined/alerts.pb
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('requests the region-scoped alerts path', async () => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = 'https://sidecar.onebusaway.org/api/v1';
		mockEnv.PRIVATE_SIDECAR_REGION_ID = '7';
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new ArrayBuffer(0)));

		await GET();

		expect(buildURL).toHaveBeenCalledWith(
			'https://sidecar.onebusaway.org/api/v1',
			'regions/7/alerts.pb',
			{}
		);
	});

	it('asks Sidecar for test alerts when the test flag is on', async () => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = 'https://sidecar.onebusaway.org/api/v1';
		mockEnv.PRIVATE_SIDECAR_REGION_ID = '7';
		mockEnv.PRIVATE_SIDECAR_SHOW_TEST_ALERTS = 'true';
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new ArrayBuffer(0)));

		await GET();

		expect(buildURL).toHaveBeenCalledWith(
			'https://sidecar.onebusaway.org/api/v1',
			'regions/7/alerts.pb',
			{ test: 1 }
		);
	});

	it('returns 204 when PRIVATE_SIDECAR_API_BASE_URL is not set', async () => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = '';

		const response = await GET();

		expect(response.status).toBe(204);
		expect(response.headers.get('Content-Type')).toBe('application/json');
	});

	it('returns 204 when PRIVATE_SIDECAR_API_BASE_URL is undefined', async () => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = undefined;

		const response = await GET();

		expect(response.status).toBe(204);
	});

	it('returns 502 without decoding protobuf when upstream alerts fetch fails', async () => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = 'https://sidecar.onebusaway.org/api/v1';
		mockEnv.PRIVATE_SIDECAR_REGION_ID = '7';
		const decodeSpy = vi.spyOn(GtfsRealtimeBindings.transit_realtime.FeedMessage, 'decode');
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Bad Gateway', { status: 503 }));

		const response = await GET();

		expect(response.status).toBe(502);
		expect(decodeSpy).not.toHaveBeenCalled();
	});

	it('skips feed entities without an alert when test alerts mode is enabled', async () => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = 'https://sidecar.onebusaway.org/api/v1';
		mockEnv.PRIVATE_SIDECAR_REGION_ID = '7';
		mockEnv.PRIVATE_SIDECAR_SHOW_TEST_ALERTS = 'true';
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new ArrayBuffer(0)));
		vi.spyOn(GtfsRealtimeBindings.transit_realtime.FeedMessage, 'decode').mockReturnValueOnce({
			entity: [
				{ id: 'trip-only', tripUpdate: {} },
				{ id: 'alert-entity', alert: { id: 'test-alert', severityLevel: 2 } }
			]
		});

		const response = await GET();

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ id: 'test-alert', severityLevel: 2 });
	});
});

describe('isStartDateWithin24Hours', () => {
	it('returns false when alert is null', () => {
		expect(isStartDateWithin24Hours(null)).toBe(false);
	});

	it('returns false when alert is undefined', () => {
		expect(isStartDateWithin24Hours(undefined)).toBe(false);
	});

	it('returns false when activePeriod is an empty array', () => {
		expect(isStartDateWithin24Hours({ activePeriod: [] })).toBe(false);
	});

	it('returns false when activePeriod is undefined', () => {
		expect(isStartDateWithin24Hours({ activePeriod: undefined })).toBe(false);
	});

	it('returns false when activePeriod is null', () => {
		expect(isStartDateWithin24Hours({ activePeriod: null })).toBe(false);
	});

	it('returns false when activePeriod[0].start is undefined', () => {
		expect(isStartDateWithin24Hours({ activePeriod: [{}] })).toBe(false);
	});

	it('returns true when start is within the last 24 hours', () => {
		const nowSeconds = Math.floor(Date.now() / 1000);
		const oneHourAgo = nowSeconds - 60 * 60;
		expect(isStartDateWithin24Hours({ activePeriod: [{ start: oneHourAgo }] })).toBe(true);
	});

	it('returns false when start is in the future', () => {
		const nowSeconds = Math.floor(Date.now() / 1000);
		const oneHourFromNow = nowSeconds + 60 * 60;
		expect(isStartDateWithin24Hours({ activePeriod: [{ start: oneHourFromNow }] })).toBe(false);
	});

	it('returns false when start is more than 24 hours ago', () => {
		const nowSeconds = Math.floor(Date.now() / 1000);
		const twentyFiveHoursAgo = nowSeconds - 25 * 60 * 60;
		expect(isStartDateWithin24Hours({ activePeriod: [{ start: twentyFiveHoursAgo }] })).toBe(false);
	});

	it('returns true when start is exactly now', () => {
		const nowSeconds = Math.floor(Date.now() / 1000);
		expect(isStartDateWithin24Hours({ activePeriod: [{ start: nowSeconds }] })).toBe(true);
	});

	it('returns true when a later activePeriod starts within the last 24 hours', () => {
		const nowSeconds = Math.floor(Date.now() / 1000);
		expect(
			isStartDateWithin24Hours({
				activePeriod: [{ start: nowSeconds - 48 * 60 * 60 }, { start: nowSeconds - 30 * 60 }]
			})
		).toBe(true);
	});

	it('supports Long-like start values exposing toNumber()', () => {
		const nowSeconds = Math.floor(Date.now() / 1000);
		expect(
			isStartDateWithin24Hours({
				activePeriod: [{ start: { toNumber: () => nowSeconds - 60 } }]
			})
		).toBe(true);
	});

	it('returns false when the period has already ended', () => {
		const nowSeconds = Math.floor(Date.now() / 1000);
		const start = nowSeconds - 3 * 60 * 60;
		const end = nowSeconds - 60 * 60;
		expect(isStartDateWithin24Hours({ activePeriod: [{ start, end }] })).toBe(false);
		expect(
			isStartDateWithin24Hours({ activePeriod: [{ start, end: { toNumber: () => end } }] })
		).toBe(false);
	});

	it('returns true when the period has not ended or has no end', () => {
		const nowSeconds = Math.floor(Date.now() / 1000);
		const start = nowSeconds - 60 * 60;
		expect(isStartDateWithin24Hours({ activePeriod: [{ start, end: nowSeconds + 60 }] })).toBe(
			true
		);
		// protobufjs decodes a missing end as 0
		expect(isStartDateWithin24Hours({ activePeriod: [{ start, end: 0 }] })).toBe(true);
		expect(
			isStartDateWithin24Hours({ activePeriod: [{ start, end: { toNumber: () => 0 } }] })
		).toBe(true);
	});
});

describe('isAgencyWideAlert & isValidAlert', () => {
	it('returns strict booleans and handles null/missing informedEntity safely', () => {
		expect(isAgencyWideAlert(null)).toBe(false);
		expect(isAgencyWideAlert({})).toBe(false);
		expect(isAgencyWideAlert({ informedEntity: [] })).toBe(false);
		expect(isAgencyWideAlert({ informedEntity: [{ agencyId: '1' }] })).toBe(true);

		const nowSeconds = Math.floor(Date.now() / 1000);
		expect(isValidAlert(null)).toBe(false);
		expect(
			isValidAlert({
				informedEntity: [{ agencyId: '1' }],
				activePeriod: [{ start: nowSeconds - 60 }],
				severityLevel: 3
			})
		).toBe(true);
	});

	it.each([
		['stop', { stopId: '1_75403' }],
		['route', { routeId: '1_100224' }],
		['trip', { trip: { tripId: '1_604670535' } }]
	])('returns false for an alert about a single %s', (_, selector) => {
		const nowSeconds = Math.floor(Date.now() / 1000);
		const alertFor = (entity) => ({
			informedEntity: [entity],
			activePeriod: [{ start: nowSeconds - 60 }],
			severityLevel: 3
		});

		expect(isAgencyWideAlert(alertFor(selector))).toBe(false);
		expect(isAgencyWideAlert(alertFor({ agencyId: '1', ...selector }))).toBe(false);
		expect(isValidAlert(alertFor(selector))).toBe(false);
	});

	it('returns true when one of several entities covers the whole agency', () => {
		expect(isAgencyWideAlert({ informedEntity: [{ stopId: '1_75403' }, { agencyId: '1' }] })).toBe(
			true
		);
	});

	it('treats the empty values of a decoded feed as not set', () => {
		// protobufjs decodes missing strings as '' and missing messages as null
		const decoded = { agencyId: '', routeId: '', stopId: '', trip: null };
		expect(isAgencyWideAlert({ informedEntity: [{ ...decoded, agencyId: '1' }] })).toBe(true);
		expect(isAgencyWideAlert({ informedEntity: [{ ...decoded, stopId: '1_75403' }] })).toBe(false);
	});
});

describe('isHighSeverity', () => {
	it('returns false for null alert', () => {
		expect(isHighSeverity(null)).toBe(false);
	});

	it('returns false for undefined alert', () => {
		expect(isHighSeverity(undefined)).toBe(false);
	});

	it('returns true for SEVERE severity', () => {
		expect(isHighSeverity({ severityLevel: 3 })).toBe(true);
	});

	it('returns true for WARNING severity', () => {
		expect(isHighSeverity({ severityLevel: 2 })).toBe(true);
	});

	it('returns false for other severity levels', () => {
		expect(isHighSeverity({ severityLevel: 1 })).toBe(false);
		expect(isHighSeverity({ severityLevel: 0 })).toBe(false);
	});
});
