/* eslint-disable no-restricted-syntax */
import { json } from '@sveltejs/kit';
import { isPocketMode } from '$lib/server/pocket/config';
import { buildURL } from '$lib/urls';
import { getSidecarBaseURL, warnSidecarNotConfigured } from '$lib/sidecarConfig.js';

export async function POST({ request, params }) {
	if (isPocketMode()) return json({ error: 'Survey service not configured' }, { status: 503 });

	const { id } = params;

	if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
		return json({ error: 'Invalid survey response ID' }, { status: 400 });
	}

	// No region path here: the survey_responses endpoints are not region-scoped.
	const baseURL = getSidecarBaseURL();
	if (!baseURL) {
		warnSidecarNotConfigured('update-survey', ['PRIVATE_SIDECAR_API_BASE_URL']);
		return json({ error: 'Survey service not configured' }, { status: 503 });
	}

	try {
		const body = await request.text();

		const url = buildURL(baseURL, `/survey_responses/${encodeURIComponent(id)}`);

		const response = await fetch(url, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json'
			},
			body
		});

		if (!response.ok) {
			throw new Error('Failed to update survey response');
		}

		const data = await response.json();
		return json(data);
	} catch (error) {
		console.error('Error updating survey response:', error);
		return json({ error: error.message }, { status: 500 });
	}
}
