/* eslint-disable no-restricted-syntax */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
	getValidSurveys,
	getValidStopSurvey,
	getShowSurveyOnAllStops,
	getMapSurvey,
	loadSurveys,
	submitHeroQuestion,
	updateSurveyResponse,
	getPrioritySurvey,
	skipSurvey
} from '../../lib/Surveys/surveyUtils';
import { surveyStore } from '$stores/surveyStore';
import { get } from 'svelte/store';

beforeEach(() => {
	let store = {};
	vi.stubGlobal('localStorage', {
		getItem: vi.fn((key) => store[key] || null),
		setItem: vi.fn((key, value) => {
			// Storage coerces on write, so getItem always hands back a string.
			store[key] = String(value);
		}),
		removeItem: vi.fn((key) => {
			delete store[key];
		}),
		clear: vi.fn(() => {
			store = {};
		})
	});

	localStorage.clear();
});

describe('getValidSurveys', () => {
	it('should return surveys with valid end_date or no end_date', () => {
		const now = new Date();
		const futureDate = new Date(now.getTime() + 10000).toISOString();
		const pastDate = new Date(now.getTime() - 10000).toISOString();

		const surveys = [
			{ id: 1, end_date: futureDate },
			{ id: 2, end_date: pastDate },
			{ id: 3 } // case when end_date is not present, the survey should be valid also.
		];

		const valid = getValidSurveys(surveys);
		expect(valid).toEqual([{ id: 1, end_date: futureDate }, { id: 3 }]);
	});

	it('should filter out surveys that were answered or skipped', () => {
		const now = new Date();
		const futureDate = new Date(now.getTime() + 10000).toISOString();

		const surveys = [
			{ id: 1, end_date: futureDate },
			{ id: 2, end_date: futureDate }
		];

		localStorage.setItem('survey_1_answered', 'true');
		localStorage.setItem('survey_2_skipped', 'true');

		const valid = getValidSurveys(surveys);
		expect(valid).toEqual([]);
	});

	it('should exclude surveys with expired end_date even if always_visible is true', () => {
		const now = new Date();
		const pastDate = new Date(now.getTime() - 10000).toISOString();
		const futureDate = new Date(now.getTime() + 10000).toISOString();

		const surveys = [
			{ id: 1, end_date: pastDate, always_visible: true },
			{ id: 2, end_date: futureDate, always_visible: true },
			{ id: 3, always_visible: true }
		];

		const valid = getValidSurveys(surveys);
		expect(valid).toEqual([
			{ id: 2, end_date: futureDate, always_visible: true },
			{ id: 3, always_visible: true }
		]);
	});

	it('should exclude surveys that are expired even if they have extra attributes', () => {
		const now = new Date();
		const pastDate = new Date(now.getTime() - 10000).toISOString();

		const surveys = [
			{ id: 1, end_date: pastDate, always_visible: true, allows_multiple_responses: true }
		];

		const valid = getValidSurveys(surveys);
		expect(valid).toEqual([]);
	});
});

describe('getValidStopSurvey', () => {
	it('should return a survey based on visible_stop_list matching stop id', () => {
		const surveys = [
			{ id: 1, show_on_stops: false },
			{ id: 2, show_on_stops: true, visible_stop_list: ['stop1'], visible_route_list: null },
			{ id: 3, show_on_stops: true, visible_stop_list: ['stop2'], visible_route_list: null }
		];
		const stop = { id: 'stop1', routeIds: [] };

		const result = getValidStopSurvey(surveys, stop);
		expect(result).toEqual(surveys[1]);
	});

	it('should return a survey based on visible_route_list matching one of stop.routeIds', () => {
		const surveys = [
			{ id: 1, show_on_stops: true, visible_stop_list: null, visible_route_list: ['r1', 'r2'] },
			{ id: 2, show_on_stops: true, visible_stop_list: null, visible_route_list: ['r3'] }
		];
		const stop = { id: 'stop10', routeIds: ['r2'] };

		const result = getValidStopSurvey(surveys, stop);
		expect(result).toEqual(surveys[0]);
	});

	it('should return null if no survey matches', () => {
		const surveys = [
			{ id: 1, show_on_stops: true, visible_stop_list: ['stop3'], visible_route_list: ['r5'] }
		];
		const stop = { id: 'stop1', routeIds: ['r2'] };

		const result = getValidStopSurvey(surveys, stop);
		expect(result).toBeNull();
	});

	it('should match on either visible_stop_list or visible_route_list when both are set', () => {
		const survey = {
			id: 1,
			show_on_stops: true,
			visible_stop_list: ['1_A'],
			visible_route_list: ['1_44']
		};

		expect(getValidStopSurvey([survey], { id: '1_A', routeIds: [] })).toEqual(survey);
		expect(getValidStopSurvey([survey], { id: '1_B', routeIds: ['1_44'] })).toEqual(survey);
		expect(getValidStopSurvey([survey], { id: '1_C', routeIds: ['1_99'] })).toBeNull();
	});
});

describe('getShowSurveyOnAllStops', () => {
	it('should return survey if show_on_stops is true and visible_stop_list is null', () => {
		const surveys = [
			{ id: 1, show_on_stops: true, visible_stop_list: null },
			{ id: 2, show_on_stops: true, visible_stop_list: ['stop1'] }
		];

		const result = getShowSurveyOnAllStops(surveys);
		expect(result).toEqual(surveys[0]);
	});

	it('should treat empty visible_stop_list and visible_route_list arrays as unrestricted', () => {
		const allStopsSurvey = {
			id: 1,
			show_on_stops: true,
			visible_stop_list: [],
			visible_route_list: []
		};

		expect(getShowSurveyOnAllStops([allStopsSurvey])).toEqual(allStopsSurvey);
	});

	it('should ignore surveys restricted by visible_route_list', () => {
		const surveys = [
			{ id: 1, show_on_stops: true, visible_stop_list: null, visible_route_list: ['1_44'] },
			{ id: 2, show_on_stops: true, visible_stop_list: [], visible_route_list: ['1_55'] }
		];

		expect(getShowSurveyOnAllStops(surveys)).toBeNull();
	});

	it('should return null if no survey meets the criteria', () => {
		const surveys = [
			{ id: 1, show_on_stops: false, visible_stop_list: null },
			{ id: 2, show_on_stops: true, visible_stop_list: ['stop1'] }
		];

		const result = getShowSurveyOnAllStops(surveys);
		expect(result).toBeNull();
	});
});

describe('getMapSurvey', () => {
	it('should return the survey with show_on_map true', () => {
		const surveys = [
			{ id: 1, show_on_map: false },
			{ id: 2, show_on_map: true }
		];

		const result = getMapSurvey(surveys);
		expect(result).toEqual(surveys[1]);
	});

	it('should return null if no survey has show_on_map true', () => {
		const surveys = [
			{ id: 1, show_on_map: false },
			{ id: 2, show_on_map: false }
		];

		const result = getMapSurvey(surveys);
		expect(result).toBeNull();
	});
});

describe('submitHeroQuestion', () => {
	beforeEach(() => {
		global.fetch = vi.fn();
	});

	afterEach(() => {
		vi.resetAllMocks();
	});

	it('should resolve with data when response is ok', async () => {
		const mockResponseData = { survey_response: { id: '1' } };
		global.fetch.mockResolvedValue({
			ok: true,
			json: async () => mockResponseData
		});

		const surveyResponse = {
			id: 1,
			user_identifier: 'user123',
			stop_identifier: 'stop456',
			responses:
				"[{ question_id: 1, question_label: 'Question', question_type: 'radio', answer: 'yes' }]"
		};
		const result = await submitHeroQuestion(surveyResponse);

		expect(result).toEqual(mockResponseData.survey_response.id);
		expect(global.fetch).toHaveBeenCalled();
	});

	it('should throw an error when response is not ok', async () => {
		global.fetch.mockResolvedValue({
			ok: false
		});

		await expect(submitHeroQuestion({})).rejects.toThrow(expect.any(Error));
	});
});

describe('updateSurveyResponse', () => {
	beforeEach(() => {
		global.fetch = vi.fn();
	});

	afterEach(() => {
		vi.resetAllMocks();
	});

	it('should resolve with true when response is ok', async () => {
		global.fetch.mockResolvedValue({
			ok: true
		});

		const surveyPublicIdentifier = 'abc123';
		const surveyResponse = {
			id: 1,
			user_identifier: 'user123',
			stop_identifier: 'stop456',
			responses: [{ question_id: 1, answer: 'updated answer' }]
		};

		const result = await updateSurveyResponse(surveyPublicIdentifier, surveyResponse);

		expect(result).toEqual(true);
	});

	it('should throw an error when response is not ok', async () => {
		global.fetch.mockResolvedValue({
			ok: false
		});

		const surveyPublicIdentifier = 'abc123';
		const surveyResponse = {
			id: 1,
			user_identifier: 'user123',
			stop_identifier: 'stop456',
			responses: [{ question_id: 1, answer: 'updated answer' }]
		};

		await expect(updateSurveyResponse(surveyPublicIdentifier, surveyResponse)).rejects.toThrow(
			'Failed to update survey response'
		);
	});

	it('should leave unanswered questions out of the posted responses', async () => {
		global.fetch.mockResolvedValue({ ok: true });

		// Responses are indexed by question, so a follow-up that skips the hero
		// question (index 0) and one optional question leaves holes.
		const responses = [];
		responses[1] = { question_id: 2, answer: 'Bus' };
		responses[3] = { question_id: 4, answer: 'Often' };

		await updateSurveyResponse('abc123', { id: 1, responses });

		const body = JSON.parse(global.fetch.mock.calls[0][1].body);
		expect(JSON.parse(body.responses)).toEqual([
			{ question_id: 2, answer: 'Bus' },
			{ question_id: 4, answer: 'Often' }
		]);
	});
});

describe('Survey Visibility and Multiple Responses', () => {
	it('should allow multiple responses if allows_multiple_responses is true', () => {
		const surveys = [{ id: 1, allows_multiple_responses: true, always_visible: true }];
		localStorage.setItem('survey_1_answered', 'true');
		expect(getValidSurveys(surveys)).toEqual(surveys);
	});

	it('should only allow one response if allows_multiple_responses is true and always_visible is false', () => {
		const surveys = [{ id: 1, allows_multiple_responses: true, always_visible: false }];
		localStorage.setItem('survey_1_answered', 'true');

		expect(getValidSurveys(surveys)).toEqual([]);
	});

	it('should display surveys normally if always_visible is false or null', () => {
		const surveys = [
			{ id: 1, always_visible: false },
			{ id: 2, always_visible: null }
		];

		expect(getValidSurveys(surveys)).toEqual(surveys);
	});

	it('should display always_visible survey unless user has completed it', () => {
		const surveys = [{ id: 1, always_visible: true, allows_multiple_responses: false }];
		localStorage.setItem('survey_1_answered', 'true');

		expect(getValidSurveys(surveys)).toEqual([]);
	});

	it('should always display always_visible survey if allows_multiple_responses is true', () => {
		const surveys = [{ id: 1, always_visible: true, allows_multiple_responses: true }];
		localStorage.setItem('survey_1_answered', 'true');

		expect(getValidSurveys(surveys)).toEqual(surveys);
	});

	it('should prioritize one-time survey over always_visible survey', async () => {
		const now = new Date();
		const surveys = [
			{
				id: 1,
				always_visible: true,
				allows_multiple_responses: true,
				end_date: now.getTime() + 1000
			},
			{
				id: 2,
				always_visible: true,
				allows_multiple_responses: false,
				end_date: now.getTime() + 10000
			},
			{
				id: 3,
				always_visible: false,
				allows_multiple_responses: false,
				end_date: now.getTime() - 1000
			}
		];

		const selectedSurvey = await getPrioritySurvey(surveys, null);

		expect(selectedSurvey).toEqual(surveys[2]);
	});
});

describe('skipSurvey', () => {
	const NOW = 1787700000000;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(NOW);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('should only set the timestamp when skipping a recurring survey', () => {
		const survey = { id: 1, allows_multiple_responses: true, always_visible: true };

		skipSurvey(survey);

		expect(localStorage.getItem('survey_1_skipped_timestamp')).toBe(String(NOW));
		expect(localStorage.getItem('survey_1_skipped')).toBeNull();
	});

	it('should only set the permanent flag when skipping a one-time survey', () => {
		const survey = { id: 2, allows_multiple_responses: false, always_visible: false };

		skipSurvey(survey);

		expect(localStorage.getItem('survey_2_skipped')).toBe('true');
		expect(localStorage.getItem('survey_2_skipped_timestamp')).toBeNull();
	});

	it('should clear the skipped survey from the store', () => {
		const survey = { id: 4, allows_multiple_responses: false, always_visible: false };
		surveyStore.set(survey);

		skipSurvey(survey);

		expect(get(surveyStore)).toBeNull();
	});

	it('should leave a different survey in the store', () => {
		const current = { id: 5, allows_multiple_responses: false, always_visible: false };
		surveyStore.set(current);

		skipSurvey({ id: 6, allows_multiple_responses: false, always_visible: false });

		expect(get(surveyStore)).toBe(current);
	});

	it('should clear a stale permanent flag when skipping a recurring survey', () => {
		const survey = { id: 3, allows_multiple_responses: true, always_visible: true };
		localStorage.setItem('survey_3_skipped', 'true');

		skipSurvey(survey);

		expect(localStorage.getItem('survey_3_skipped')).toBeNull();
		expect(localStorage.getItem('survey_3_skipped_timestamp')).toBe(String(NOW));
	});
});

describe('loadSurveys & malformed payload guards', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('omits userId query param when userId is null and URL-encodes non-empty userId', async () => {
		const fetchMock = vi
			.spyOn(globalThis, 'fetch')
			.mockImplementation(
				async () => new Response(JSON.stringify({ surveys: null }), { status: 200 })
			);

		await loadSurveys(null, null);
		expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/oba/surveys');
		expect(get(surveyStore)).toBeNull();

		await loadSurveys(null, 'user a+b');
		expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/oba/surveys?userId=user%20a%2Bb');
	});

	it('returns empty/null safely when survey lists are non-array values', () => {
		expect(getValidSurveys(null)).toEqual([]);
		expect(getValidSurveys(undefined)).toEqual([]);
		expect(getValidStopSurvey(null, { id: 's1' })).toBeNull();
		expect(getShowSurveyOnAllStops(undefined)).toBeNull();
		expect(getMapSurvey(null)).toBeNull();
		expect(getPrioritySurvey(null, null)).toBeNull();
	});
});

describe('loadSurveys targeting & prioritization', () => {
	const mockSurveyFetch = (surveys) => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
			new Response(JSON.stringify({ surveys }), { status: 200 })
		);
	};

	beforeEach(() => {
		surveyStore.set(null);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('does not show a stop-only one-time survey on the map view', async () => {
		const stopOnlySurvey = {
			id: 1,
			show_on_stops: true,
			show_on_map: false,
			visible_stop_list: ['1_A'],
			always_visible: false
		};
		const mapAlwaysVisibleSurvey = {
			id: 2,
			show_on_stops: false,
			show_on_map: true,
			always_visible: true
		};

		mockSurveyFetch([stopOnlySurvey]);
		await loadSurveys(null, 'user-1');
		expect(get(surveyStore)).toBeNull();

		mockSurveyFetch([stopOnlySurvey, mapAlwaysVisibleSurvey]);
		await loadSurveys(null, 'user-1');
		expect(get(surveyStore)).toEqual(mapAlwaysVisibleSurvey);
	});

	it('does not show a stop-targeted one-time survey at an unrelated stop', async () => {
		const stop1ASurvey = {
			id: 1,
			show_on_stops: true,
			show_on_map: false,
			visible_stop_list: ['1_A'],
			always_visible: false
		};

		mockSurveyFetch([stop1ASurvey]);
		await loadSurveys({ id: '1_B', routeIds: [] }, 'user-1');
		expect(get(surveyStore)).toBeNull();
	});

	it('does not let a map-only one-time survey override a valid stop-targeted survey', async () => {
		const mapOnlyOneTime = {
			id: 1,
			show_on_map: true,
			show_on_stops: false,
			always_visible: false
		};
		const stopTargetedAlwaysVisible = {
			id: 2,
			show_on_map: false,
			show_on_stops: true,
			visible_stop_list: ['1_A'],
			always_visible: true
		};

		mockSurveyFetch([mapOnlyOneTime, stopTargetedAlwaysVisible]);
		await loadSurveys({ id: '1_A', routeIds: [] }, 'user-1');
		expect(get(surveyStore)).toEqual(stopTargetedAlwaysVisible);
	});

	it('does not show a route-restricted survey on a stop that does not serve that route', async () => {
		const route44Survey = {
			id: 1,
			show_on_stops: true,
			show_on_map: false,
			visible_stop_list: null,
			visible_route_list: ['1_44'],
			always_visible: false
		};
		const allStopsSurvey = {
			id: 2,
			show_on_stops: true,
			show_on_map: false,
			visible_stop_list: null,
			visible_route_list: null,
			always_visible: true
		};

		mockSurveyFetch([route44Survey]);
		await loadSurveys({ id: '1_B', routeIds: ['1_99'] }, 'user-1');
		expect(get(surveyStore)).toBeNull();

		mockSurveyFetch([route44Survey, allStopsSurvey]);
		await loadSurveys({ id: '1_B', routeIds: ['1_99'] }, 'user-1');
		expect(get(surveyStore)).toEqual(allStopsSurvey);

		mockSurveyFetch([route44Survey, allStopsSurvey]);
		await loadSurveys({ id: '1_B', routeIds: ['1_44'] }, 'user-1');
		expect(get(surveyStore)).toEqual(route44Survey);
	});

	it('keeps a survey setting both visible_stop_list and visible_route_list when stop matches the route', async () => {
		const allStopsAlwaysVisible = {
			id: 1,
			show_on_stops: true,
			visible_stop_list: null,
			visible_route_list: null,
			always_visible: true
		};
		const stopOrRouteSurvey = {
			id: 2,
			show_on_stops: true,
			visible_stop_list: ['1_A'],
			visible_route_list: ['1_44'],
			always_visible: true
		};

		mockSurveyFetch([allStopsAlwaysVisible, stopOrRouteSurvey]);
		await loadSurveys({ id: '1_B', routeIds: ['1_44'] }, 'user-1');
		expect(get(surveyStore)).toEqual(stopOrRouteSurvey);
	});

	it('prioritizes a one-time survey over an always-visible survey within the same context', async () => {
		const mapAlwaysVisible = {
			id: 1,
			show_on_map: true,
			show_on_stops: false,
			always_visible: true
		};
		const mapOneTime = {
			id: 2,
			show_on_map: true,
			show_on_stops: false,
			always_visible: false
		};

		mockSurveyFetch([mapAlwaysVisible, mapOneTime]);
		await loadSurveys(null, 'user-1');
		expect(get(surveyStore)).toEqual(mapOneTime);

		const stopAlwaysVisible = {
			id: 3,
			show_on_stops: true,
			visible_stop_list: ['1_A'],
			always_visible: true
		};
		const allStopsOneTime = {
			id: 4,
			show_on_stops: true,
			visible_stop_list: null,
			visible_route_list: null,
			always_visible: false
		};
		const stopOneTime = {
			id: 5,
			show_on_stops: true,
			visible_stop_list: ['1_A'],
			always_visible: false
		};

		mockSurveyFetch([stopAlwaysVisible, allStopsOneTime, stopOneTime]);
		await loadSurveys({ id: '1_A', routeIds: [] }, 'user-1');
		expect(get(surveyStore)).toEqual(stopOneTime);

		mockSurveyFetch([stopAlwaysVisible, allStopsOneTime]);
		await loadSurveys({ id: '1_A', routeIds: [] }, 'user-1');
		expect(get(surveyStore)).toEqual(allStopsOneTime);
	});

	it('respects stop/map context when getPrioritySurvey is called directly with context', () => {
		const mapOneTime = { id: 1, show_on_map: true, show_on_stops: false, always_visible: false };
		const stopAlwaysVisible = {
			id: 2,
			show_on_map: false,
			show_on_stops: true,
			visible_stop_list: ['1_A'],
			always_visible: true
		};

		expect(
			getPrioritySurvey([mapOneTime, stopAlwaysVisible], stopAlwaysVisible, {
				id: '1_A',
				routeIds: []
			})
		).toEqual(stopAlwaysVisible);
		expect(getPrioritySurvey([stopAlwaysVisible], null, null)).toBeNull();
	});
});

describe('loadSurveys stale request handling', () => {
	const stopSurvey = {
		id: 1,
		show_on_stops: true,
		show_on_map: false,
		visible_stop_list: ['1_A'],
		always_visible: false
	};
	const mapSurvey = {
		id: 2,
		show_on_stops: false,
		show_on_map: true,
		always_visible: true
	};

	const createDeferred = () => {
		let resolve;
		let reject;
		const promise = new Promise((res, rej) => {
			resolve = res;
			reject = rej;
		});
		return { promise, resolve, reject };
	};

	beforeEach(() => {
		surveyStore.set(null);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('ignores a stale fetch response when a newer loadSurveys call supersedes it', async () => {
		const firstFetch = createDeferred();
		vi.spyOn(globalThis, 'fetch')
			.mockReturnValueOnce(firstFetch.promise)
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ surveys: [mapSurvey] }), { status: 200 })
			);

		const staleLoad = loadSurveys({ id: '1_A', routeIds: [] }, 'user-1');
		await loadSurveys(null, 'user-1');
		expect(get(surveyStore)).toEqual(mapSurvey);

		firstFetch.resolve(new Response(JSON.stringify({ surveys: [stopSurvey] }), { status: 200 }));
		await staleLoad;

		expect(get(surveyStore)).toEqual(mapSurvey);
	});

	it('ignores a stale response whose json() settles after a newer loadSurveys call starts', async () => {
		const firstJson = createDeferred();
		vi.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce({ ok: true, json: () => firstJson.promise })
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ surveys: [mapSurvey] }), { status: 200 })
			);

		const staleLoad = loadSurveys({ id: '1_A', routeIds: [] }, 'user-1');
		// Wait for the first fetch() await to resume into response.json().
		await Promise.resolve();

		await loadSurveys(null, 'user-1');
		expect(get(surveyStore)).toEqual(mapSurvey);

		firstJson.resolve({ surveys: [stopSurvey] });
		await staleLoad;

		expect(get(surveyStore)).toEqual(mapSurvey);
	});

	it('ignores errors from a superseded loadSurveys request', async () => {
		const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const firstFetch = createDeferred();
		vi.spyOn(globalThis, 'fetch')
			.mockReturnValueOnce(firstFetch.promise)
			.mockResolvedValueOnce(
				new Response(JSON.stringify({ surveys: [mapSurvey] }), { status: 200 })
			);

		const staleLoad = loadSurveys({ id: '1_A', routeIds: [] }, 'user-1');
		await loadSurveys(null, 'user-1');
		expect(get(surveyStore)).toEqual(mapSurvey);

		firstFetch.reject(new Error('Network timeout'));
		await staleLoad;

		expect(get(surveyStore)).toEqual(mapSurvey);
		expect(consoleErrorSpy).not.toHaveBeenCalled();
	});

	it('clears the previous survey as soon as loadSurveys is called', async () => {
		const pendingFetch = createDeferred();
		vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(pendingFetch.promise);
		surveyStore.set(mapSurvey);

		const load = loadSurveys({ id: '1_A', routeIds: [] }, 'user-1');
		expect(get(surveyStore)).toBeNull();

		pendingFetch.resolve(new Response(JSON.stringify({ surveys: [stopSurvey] }), { status: 200 }));
		await load;
		expect(get(surveyStore)).toEqual(stopSurvey);
	});

	it('keeps the store cleared when the fetch fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network error'));
		surveyStore.set(mapSurvey);

		await loadSurveys({ id: '1_A', routeIds: [] }, 'user-1');

		expect(get(surveyStore)).toBeNull();
	});

	it('keeps the store cleared when the response is not OK', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 500 }));
		surveyStore.set(mapSurvey);

		await loadSurveys({ id: '1_A', routeIds: [] }, 'user-1');

		expect(get(surveyStore)).toBeNull();
	});
});

describe('updateSurveyResponse', () => {
	it('URL-encodes surveyPublicIdentifier with reserved path characters', async () => {
		const fetchMock = vi
			.spyOn(globalThis, 'fetch')
			.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));

		await updateSurveyResponse('survey#1/a', { responses: ['yes'] });

		expect(fetchMock).toHaveBeenCalledWith(
			'/api/oba/surveys/update-survey/survey%231%2Fa',
			expect.objectContaining({ method: 'POST' })
		);
	});
});
