/* eslint-disable no-restricted-syntax */
import { insightsError, upstreamError } from '../upstreamError.js';

export class BaseAdapter {
	constructor(env, { name, requiredEnvKeys, timeoutMs }) {
		this.env = env;
		this.name = name;
		this.requiredEnvKeys = requiredEnvKeys;
		this.timeoutMs = timeoutMs;
		this.warnIfMisconfigured();
	}

	/** Whether the backend would count one visitor again at each address they use. */
	get needsSteadyAddress() {
		return false;
	}

	isEnabled() {
		return this.requiredEnvKeys.every((key) => !!this.env[key]);
	}

	warnIfMisconfigured() {
		for (const key of this.requiredEnvKeys) {
			if (!this.env[key]) {
				console.warn(`${this.name}: missing ${key} — events will not be sent`);
			}
		}
	}

	buildRequest() {
		throw new Error('buildRequest not implemented');
	}

	parseResponse(text) {
		try {
			return JSON.parse(text);
		} catch {
			return { status: text };
		}
	}

	async forwardEvent(envelope, requestContext) {
		// Disabled analytics intentionally ignores malformed events so local development
		// and tests without a complete analytics configuration remain quiet.
		if (!this.isEnabled()) {
			return { status: 'analytics disabled' };
		}

		// `??` rather than a default parameter: the endpoint gets this from
		// `await request.json()`, which returns null for a literal null body and
		// never undefined, so a default parameter never fires on the reachable case.
		const { name, url } = envelope ?? {};
		if (!name || !url) {
			throw insightsError('forwardEvent requires name and url', 400);
		}

		const request = this.buildRequest(envelope, requestContext);
		const controller = new AbortController();
		const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);
		try {
			const response = await fetch(request.url, {
				method: 'POST',
				headers: request.headers,
				body: JSON.stringify(request.body),
				signal: controller.signal
			});

			if (!response.ok) {
				throw await upstreamError(response);
			}

			return this.parseResponse(await response.text());
		} finally {
			clearTimeout(timeoutId);
		}
	}
}
