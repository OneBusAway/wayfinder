/* eslint-disable no-restricted-syntax */
import { insightsError } from '../upstreamError.js';
import { isRegionId } from '$lib/pocket/ids';
import { BaseAdapter } from './BaseAdapter.js';

const MAX_DATA_VALUE_LENGTH = 256;
const MAX_TAG_LENGTH = 50;

// Umami's distinct_id (payload.id) limit; UUID-shaped since the browser mints it via
// crypto.randomUUID(), but this validates the shape rather than trusting the client.
const ANALYTICS_ID_PATTERN = /^[A-Za-z0-9-]{1,50}$/;

// Sent when no end-user User-Agent is available. Must survive Umami's isbot filter:
// no bot token (isbot matches `server`/`bot`/etc. unanchored, case-insensitively) and
// not a bare `Mozilla/x.x <token>` string (the `(` breaks isbot's anchored pattern).
export const FALLBACK_USER_AGENT = 'Mozilla/5.0 (Wayfinder)';

/**
 * Coerce arbitrary event props into Umami-safe `data` values: keep strings (truncated),
 * finite numbers, and booleans; drop null/undefined and non-finite numbers; JSON-stringify
 * anything else (truncated). Bounds uncontrolled user input (e.g. the free-text search query).
 * @param {Object} [props]
 * @returns {Object}
 */
export function sanitizeData(props) {
	const out = {};
	for (const [key, value] of Object.entries(props ?? {})) {
		if (value === null || value === undefined) continue;
		const type = typeof value;
		if (type === 'boolean') {
			out[key] = value;
		} else if (type === 'string') {
			out[key] = value.slice(0, MAX_DATA_VALUE_LENGTH);
		} else if (type === 'number') {
			if (Number.isFinite(value)) out[key] = value;
		} else {
			out[key] = JSON.stringify(value).slice(0, MAX_DATA_VALUE_LENGTH);
		}
	}
	return out;
}

/**
 * Validate a client-supplied analytics id before it reaches the outgoing Umami payload:
 * must be a non-empty string within Umami's 50-char distinct_id limit, restricted to
 * UUID-shaped characters. This is unauthenticated input forwarded from the browser, so
 * an invalid or oversized value is dropped rather than passed through.
 * @param {unknown} id
 * @returns {boolean}
 */
export function isValidAnalyticsId(id) {
	return typeof id === 'string' && ANALYTICS_ID_PATTERN.test(id);
}

/**
 * The region to tag an event with. Umami can filter a whole dashboard by tag, visitors
 * included, which it can't by an event's data. A region shown only because nothing said
 * where the visitor is isn't one they are using, so it goes untagged.
 * @param {Object} [props]
 * @returns {string | undefined}
 */
export function regionTag(props) {
	const { region, region_source: source } = props ?? {};
	if (typeof region !== 'string' || !isRegionId(region) || source === 'default') return undefined;
	return region.slice(0, MAX_TAG_LENGTH);
}

/**
 * Classify a Umami /api/send response body. Umami silently drops bot-like requests with
 * HTTP 200 + {"beep":"boop"}; a real ingest returns cache/sessionId/visitId. Detection is
 * key-based (not substring) so a marker word appearing as incidental text in an error body
 * is not mistaken for success. Tolerant of non-JSON / empty bodies — never throws.
 * @param {string} body
 * @returns {boolean}
 */
export function isSuccessfulIngest(body) {
	if (body === '') return true;
	let parsed;
	try {
		parsed = JSON.parse(body);
	} catch {
		return false;
	}
	if (!parsed || typeof parsed !== 'object') return false;
	if ('beep' in parsed) return false;
	return 'cache' in parsed || 'sessionId' in parsed || 'visitId' in parsed;
}

export class UmamiAdapter extends BaseAdapter {
	constructor(env) {
		super(env, {
			name: 'UmamiAdapter',
			requiredEnvKeys: [
				'PUBLIC_ANALYTICS_DOMAIN',
				'PUBLIC_ANALYTICS_API_HOST',
				'PUBLIC_ANALYTICS_WEBSITE_ID'
			],
			timeoutMs: 5000
		});
	}

	get needsSteadyAddress() {
		return this.isEnabled();
	}

	buildRequest(envelope, requestContext) {
		const {
			name,
			url,
			id,
			referrer = '',
			title = '',
			language = '',
			screen = '',
			props = {}
		} = envelope;

		const tag = regionTag(props);

		const body = {
			type: 'event',
			payload: {
				website: this.env.PUBLIC_ANALYTICS_WEBSITE_ID,
				hostname: this.env.PUBLIC_ANALYTICS_DOMAIN,
				language,
				screen,
				url,
				referrer,
				title,
				// Umami takes anything with a name for a custom event, which it counts neither as
				// a page view nor towards the number of visitors.
				...(name === 'pageview' ? {} : { name }),
				data: sanitizeData(props),
				...(tag ? { tag } : {}),
				// Not as X-Forwarded-For: a CDN in front of Umami adds a header of its own that
				// Umami prefers, and that has this server's address.
				...(requestContext.clientIp ? { ip: requestContext.clientIp } : {}),
				...(isValidAnalyticsId(id) ? { id } : {})
			}
		};

		const headers = {
			'Content-Type': 'application/json',
			'User-Agent': requestContext.userAgent || FALLBACK_USER_AGENT
		};

		return {
			url: `${this.env.PUBLIC_ANALYTICS_API_HOST}/api/send`,
			body,
			headers
		};
	}

	parseResponse(text) {
		if (!isSuccessfulIngest(text)) {
			throw insightsError('Umami dropped event as bot-like (isbot rejected the User-Agent)', 502);
		}
		return super.parseResponse(text);
	}
}
