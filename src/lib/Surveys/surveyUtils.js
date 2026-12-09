/* eslint-disable no-restricted-syntax */
import { markSurveyAnswered, surveyStore } from '$stores/surveyStore.js';

export async function loadSurveys(stop = null, userId = null) {
	try {
		const endpoint = userId
			? `/api/oba/surveys?userId=${encodeURIComponent(userId)}`
			: '/api/oba/surveys';
		const response = await fetch(endpoint);
		if (!response.ok) throw new Error('Failed to fetch surveys');

		const data = await response.json();
		const validSurveys = getValidSurveys(data?.surveys);

		let selectedSurvey = null;

		if (stop) {
			selectedSurvey =
				getValidStopSurvey(validSurveys, stop) || getShowSurveyOnAllStops(validSurveys);
		} else {
			selectedSurvey = getMapSurvey(validSurveys);
		}

		// Prioritize a one-time survey only among surveys that target this context, so a
		// stop-only or route-restricted survey cannot override the map or another stop.
		const contextSurveys = stop
			? validSurveys.filter((survey) => surveyShownOnStop(survey, stop))
			: validSurveys.filter((survey) => survey.show_on_map);
		selectedSurvey = getPrioritySurvey(contextSurveys, selectedSurvey);
		surveyStore.set(selectedSurvey);
	} catch (error) {
		console.error('Error loading surveys:', error);
	}
}

export function getPrioritySurvey(validSurveys, selectedSurvey) {
	if (!Array.isArray(validSurveys)) return selectedSurvey;
	const oneTimeSurvey = validSurveys.find((s) => !s.always_visible);
	const alwaysVisibleSurvey = validSurveys.find((s) => s.always_visible);
	return oneTimeSurvey || alwaysVisibleSurvey || selectedSurvey;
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
	for (const survey of surveys) {
		if (!survey.show_on_stops) continue;

		if (survey.visible_stop_list && survey.visible_stop_list.includes(stop.id)) {
			return survey;
		}

		if (
			survey.visible_route_list &&
			Array.isArray(survey.visible_route_list) &&
			stop.routeIds &&
			Array.isArray(stop.routeIds)
		) {
			for (const routeId of survey.visible_route_list) {
				if (stop.routeIds.includes(routeId)) {
					return survey;
				}
			}
		}
	}
	return null;
}

function surveyShownOnStop(survey, stop) {
	if (!survey.show_on_stops) return false;
	const visibleStops = survey.visible_stop_list;
	const visibleRoutes = survey.visible_route_list;
	if (Array.isArray(visibleStops) && visibleStops.length) return visibleStops.includes(stop.id);
	if (Array.isArray(visibleRoutes) && visibleRoutes.length) {
		return (
			Array.isArray(stop.routeIds) &&
			stop.routeIds.some((routeId) => visibleRoutes.includes(routeId))
		);
	}
	return true;
}

export function getShowSurveyOnAllStops(surveys) {
	if (!Array.isArray(surveys)) return null;
	return (
		surveys.find(
			(survey) =>
				survey.show_on_stops &&
				!survey.visible_stop_list?.length &&
				!survey.visible_route_list?.length
		) || null
	);
}

export function getMapSurvey(surveys) {
	if (!Array.isArray(surveys)) return null;
	return surveys.find((survey) => survey.show_on_map) || null;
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
