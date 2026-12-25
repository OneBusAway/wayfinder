/* eslint-disable no-restricted-syntax */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildURL } from '$lib/urls';

const mockEnv = vi.hoisted(() => ({
	PRIVATE_SIDECAR_API_BASE_URL: ''
}));

vi.mock('$env/dynamic/private', () => ({
	get env() {
		return mockEnv;
	}
}));

vi.mock('$lib/urls', async (importOriginal) => ({
	...(await importOriginal()),
	buildURL: vi.fn((baseURL, path) => `${baseURL.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`)
}));

import { POST } from '../../routes/api/oba/surveys/update-survey/[id]/+server.js';

describe('POST /api/oba/surveys/update-survey/[id]', () => {
	const validId = 'Abcdefghij0123456789_-';

	beforeEach(() => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = '';
		vi.restoreAllMocks();
		vi.clearAllMocks();
	});

	it('returns 503 when PRIVATE_SIDECAR_API_BASE_URL is not set', async () => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = '';

		const request = new Request('http://localhost/api/oba/surveys/update-survey/42', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ answers: [] })
		});

		const response = await POST({ request, params: { id: '42' } });
		const data = await response.json();

		expect(response.status).toBe(503);
		expect(data).toEqual({ error: 'Survey service not configured' });
	});

	it('returns 503 when PRIVATE_SIDECAR_API_BASE_URL is undefined', async () => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = undefined;

		const request = new Request('http://localhost/api/oba/surveys/update-survey/42', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ answers: [] })
		});

		const response = await POST({ request, params: { id: '42' } });
		const data = await response.json();

		expect(response.status).toBe(503);
		expect(data).toEqual({ error: 'Survey service not configured' });
	});

	it.each([
		'../admin/probe',
		'..',
		'abc/def',
		'abc\\def',
		'%2e%2e%2Fadmin%2Fprobe',
		'a'.repeat(65)
	])('rejects invalid survey response ID: %s', async (invalidId) => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = 'http://localhost:4001/api/v1';

		const fetchSpy = vi.spyOn(global, 'fetch');

		const request = new Request(
			`http://localhost/api/oba/surveys/update-survey/${encodeURIComponent(invalidId)}`,
			{
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ answers: [] })
			}
		);

		const response = await POST({ request, params: { id: invalidId } });

		expect(response.status).toBe(400);
		expect(buildURL).not.toHaveBeenCalled();
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('forwards a valid survey response ID to Sidecar', async () => {
		mockEnv.PRIVATE_SIDECAR_API_BASE_URL = 'http://localhost:4001/api/v1';

		const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
			new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'Content-Type': 'application/json' }
			})
		);

		const request = new Request(`http://localhost/api/oba/surveys/update-survey/${validId}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ answers: [] })
		});

		const response = await POST({ request, params: { id: validId } });

		expect(fetchSpy).toHaveBeenCalledOnce();
		expect(fetchSpy).toHaveBeenCalledWith(
			'http://localhost:4001/api/v1/survey_responses/Abcdefghij0123456789_-',
			expect.objectContaining({ method: 'POST' })
		);
		expect(response.status).toBe(200);
	});
});

it('forwards a short numeric survey response ID to Sidecar', async () => {
	mockEnv.PRIVATE_SIDECAR_API_BASE_URL = 'http://localhost:4001/api/v1';

	const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
		new Response(JSON.stringify({ ok: true }), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		})
	);

	const request = new Request('http://localhost/api/oba/surveys/update-survey/42', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ answers: [] })
	});

	const response = await POST({ request, params: { id: '42' } });

	expect(fetchSpy).toHaveBeenCalledWith(
		'http://localhost:4001/api/v1/survey_responses/42',
		expect.objectContaining({ method: 'POST' })
	);
	expect(response.status).toBe(200);
});
