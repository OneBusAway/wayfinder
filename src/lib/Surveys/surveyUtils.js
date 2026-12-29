/* eslint-disable no-restricted-syntax */
import { pocketModeEnabled } from '$lib/pocket/mode';
import { markSurveyAnswered, surveyStore } from '$stores/surveyStore.js';

function hasEntries(list) {
	return Array.isArray(list) && list.length > 0;
}

function isUnrestrictedList(list) {
	return Array.isArray(list) ? list.length === 0 : !list;
}

function matchesStopTargeting(survey, stop) {
	if (!survey?.show_on_stops || !stop) return false;

	if (
		hasEntries(survey.visible_stop_list) &&
		stop.id != null &&
		survey.visible_stop_list.includes(stop.id)
	) {
		return true;
	}

	return (
		hasEntries(survey.visible_route_list) &&
		hasEntries(stop.routeIds) &&
		survey.visible_route_list.some((routeId) => stop.routeIds.includes(routeId))
	);
}

function isAllStopsSurvey(survey) {
	return (
		Boolean(survey?.show_on_stops) &&
		isUnrestrictedList(survey.visible_stop_list) &&
		isUnrestrictedList(survey.visible_route_list)
	);
}

function isSurveyEligibleForContext(survey, stop) {
	if (!survey) return false;
	if (stop) {
		return matchesStopTargeting(survey, stop) || isAllStopsSurvey(survey);
	}
	return Boolean(survey.show_on_map);
}

function selectSurveyForContext(surveys, stop) {
	if (stop) {
		return getValidStopSurvey(surveys, stop) || getShowSurveyOnAllStops(surveys);
	}
	return getMapSurvey(surveys);
}

let latestSurveyRequestId = 0;

/**
 * @param {import('$lib/types').Stop | null} [stop] - Null for the map's survey
 * @param {string | null} [userId]
 */
export async function loadSurveys(stop = null, userId = null) {
	const requestId = ++latestSurveyRequestId;
	// Don't show the previous context's survey while loading or after a failure.
	surveyStore.set(null);
	// Surveys come from a OneBusAway server's sidecar, which Pocket mode has none of.
	if (pocketModeEnabled()) return;

	try {
		const endpoint = userId
			? `/api/oba/surveys?userId=${encodeURIComponent(userId)}`
			: '/api/oba/surveys';
		const response = await fetch(endpoint);
		if (requestId !== latestSurveyRequestId) return;
		if (!response.ok) throw new Error('Failed to fetch surveys');

		const data = await response.json();
		if (requestId !== latestSurveyRequestId) return;

		const validSurveys = getValidSurveys(data?.surveys);
		const contextSurveys = validSurveys.filter((survey) =>
			isSurveyEligibleForContext(survey, stop)
		);

		let selectedSurvey = selectSurveyForContext(contextSurveys, stop);

		// Prioritize one-time surveys over always-visible ones within the active context.
		selectedSurvey = getPrioritySurvey(contextSurveys, selectedSurvey, stop);
		surveyStore.set(selectedSurvey);
	} catch (error) {
		if (requestId !== latestSurveyRequestId) return;
		console.error('Error loading surveys:', error);
	}
}

export function getPrioritySurvey(validSurveys, selectedSurvey, stop = undefined) {
	if (!Array.isArray(validSurveys)) return selectedSurvey;

	const hasContext = stop !== undefined;
	const eligibleSurveys = hasContext
		? validSurveys.filter((survey) => isSurveyEligibleForContext(survey, stop))
		: validSurveys;
	const keepSelected =
		selectedSurvey && (!hasContext || isSurveyEligibleForContext(selectedSurvey, stop));

	if (keepSelected && !selectedSurvey.always_visible) {
		return selectedSurvey;
	}

	const pickByTier = (predicate) => {
		const matches = eligibleSurveys.filter(predicate);
		if (matches.length === 0) return null;
		return hasContext ? selectSurveyForContext(matches, stop) : matches[0];
	};

	return (
		pickByTier((s) => !s.always_visible) ||
		(keepSelected ? selectedSurvey : null) ||
		pickByTier((s) => s.always_visible) ||
		null
	);
}

export function getValidSurveys(surveys) {
	if (!Array.isArray(surveys)) return [];
	const now = Date.now();
	const oneWeekInMs = 7 * 24 * 60 * 60 * 1000;
	const validSurveys = [];

	for (const survey of surveys) {
		const isValidEndDate = survey.end_date ? new Date(survey.end_date).getTime() > now : true;
		const hasResponded = !!localStorage.getItem(`survey_${survey.id}_answered`);
		const hasSkipped = !!localStorage.getItem(`survey_${survey.id}_skipped`);

		// Get skip timestamp and check if it's within the last week
		const skipTimestamp = localStorage.getItem(`survey_${survey.id}_skipped_timestamp`);
		const wasRecentlySkipped = skipTimestamp && now - parseInt(skipTimestamp, 10) < oneWeekInMs;

		//! Skip if end date is in the past or if it was recently skipped (1 week)
		if (!isValidEndDate || wasRecentlySkipped || hasSkipped) continue;

		if (survey.always_visible) {
			if (survey.allows_multiple_responses) {
				validSurveys.push(survey); // Always visible & allows multiple responses, show regardless
			} else {
				if (!hasResponded) {
					validSurveys.push(survey);
				}
			}
		} else {
			// Standard behavior for surveys, show if not answered and not skipped
			if (!hasResponded && !hasSkipped) {
				validSurveys.push(survey);
			}
		}
	}

	return validSurveys;
}

export function shouldShowSurvey(survey) {
	if (!survey) return false;

	if ((survey.always_visible && survey.allows_multiple_responses) || survey.show_on_map) {
		return true;
	}

	return (
		!localStorage.getItem(`survey_${survey.id}_answered`) &&
		!localStorage.getItem(`survey_${survey.id}_skipped`)
	);
}

export function getValidStopSurvey(surveys, stop) {
	if (!Array.isArray(surveys) || !stop) return null;
	return surveys.find((survey) => matchesStopTargeting(survey, stop)) || null;
}

export function getShowSurveyOnAllStops(surveys) {
	if (!Array.isArray(surveys)) return null;
	return surveys.find((survey) => isAllStopsSurvey(survey)) || null;
}

export function getMapSurvey(surveys) {
	if (!Array.isArray(surveys)) return null;
	return surveys.find((survey) => Boolean(survey?.show_on_map)) || null;
}

export async function submitHeroQuestion(surveyResponse) {
	try {
		const payload = {
			...surveyResponse,
			responses: JSON.stringify([surveyResponse.responses[0]])
		};
		const response = await fetch('/api/oba/surveys/submit-survey', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json'
			},
			body: JSON.stringify(payload)
		});
		if (!response.ok) {
			throw new Error('Failed to submit survey response', response);
		}
		const data = await response.json();
		return data.survey_response.id;
	} catch (error) {
		console.error('Error submitting hero question:', error);
		throw error;
	}
}

export async function updateSurveyResponse(surveyPublicIdentifier, surveyResponse) {
	try {
		const payload = {
			...surveyResponse,
			// Responses are indexed by question, so unanswered questions leave
			// holes that would serialize as null.
			responses: JSON.stringify(surveyResponse.responses.filter(Boolean))
		};
		const response = await fetch(`/api/oba/surveys/update-survey/${surveyPublicIdentifier}`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json'
			},
			body: JSON.stringify(payload)
		});
		if (!response.ok) {
			throw new Error('Failed to update survey response');
		}
		return true;
	} catch (error) {
		console.error('Error updating survey response:', error);
		throw error;
	}
}

export function submitSurvey(survey) {
	markSurveyAnswered(survey.id);
}

export function skipSurvey(survey) {
	const now = Date.now();

	if (survey.allows_multiple_responses && survey.always_visible) {
		// For recurring surveys: only set timestamp (temporary skip for one week)
		// Also clear any stale permanent skip flag from old buggy behavior
		localStorage.removeItem(`survey_${survey.id}_skipped`);
		localStorage.setItem(`survey_${survey.id}_skipped_timestamp`, now);
	} else {
		// For one-time surveys: set permanent skip flag
		localStorage.setItem(`survey_${survey.id}_skipped`, true);
	}

	// A skipped survey is filtered out on the next load, so stop offering it now.
	surveyStore.update((current) => (current?.id === survey.id ? null : current));
}
