/* eslint-disable no-restricted-syntax */
import onebusaway, { APIError, APIConnectionError, OnebusawaySDKError } from 'onebusaway-sdk';
import { APIResource } from 'onebusaway-sdk/resource';
// The whole module: naming an export it lacks would fail the build of a deployment without a key.
import * as privateEnv from '$env/static/private';
import { error, isHttpError, json } from '@sveltejs/kit';
import { serverSetting } from '$lib/pocket/mode';
import { isPocketMode } from '$lib/server/pocket/config';

/** @type {onebusaway | undefined} */
let sdk;

/** The SDK's client, made when first used: in Pocket mode there is no server to give it. */
function serverClient() {
	sdk ??= new onebusaway({
		baseURL: serverSetting('PUBLIC_OBA_SERVER_URL'),
		apiKey: privateEnv.PRIVATE_OBA_API_KEY,
		// Some servers (e.g. MTA BusTime) default to the v1 response shape without this.
		defaultQuery: { version: 2 }
	});
	return sdk;
}

/**
 * One of the SDK's resources (`oba.stop`) answered from Pocket regions. What
 * answers is imported when called, so other deployments never load it.
 *
 * @param {string} resource
 */
function pocketResource(resource) {
	return new Proxy(
		{},
		{
			get(_, method) {
				return async (...args) => {
					const { pocketOba } = await import('$lib/server/pocket/oba');
					return pocketOba[resource][method](...args);
				};
			}
		}
	);
}

const serverProxies = new WeakMap();

/**
 * Wraps a server-side SDK resource so string path IDs passed to endpoints like
 * `oba.stop.retrieve(id)` or `oba.tripDetails.retrieve(id, query)` are
 * percent-encoded before `onebusaway-sdk` interpolates them into request URLs.
 * Pocket mode is left unencoded because `splitId` expects raw scoped IDs.
 *
 * @param {string | symbol} resource
 */
function serverResource(resource) {
	const client = serverClient();
	const target = client[resource];
	if (typeof target === 'function') {
		return target.bind(client);
	}
	if (!(target instanceof APIResource)) {
		return target;
	}
	let proxy = serverProxies.get(target);
	if (!proxy) {
		proxy = new Proxy(target, {
			get(obj, prop, receiver) {
				const value = Reflect.get(obj, prop, receiver);
				if (typeof value !== 'function') return value;
				return (...args) => {
					if (typeof args[0] === 'string') {
						args[0] = encodeURIComponent(args[0]);
					}
					return value.apply(obj, args);
				};
			}
		});
		serverProxies.set(target, proxy);
	}
	return proxy;
}

/**
 * The client for the transit data this deployment shows: the SDK's for a
 * OneBusAway server, or in Pocket mode one with the same methods and
 * responses.
 *
 * @type {onebusaway}
 */
const oba = new Proxy(/** @type {onebusaway} */ ({}), {
	get(_, resource) {
		return isPocketMode() ? pocketResource(String(resource)) : serverResource(resource);
	}
});

/**
 * Maps an upstream error status code to the appropriate HTTP status for Wayfinder.
 * - 404: Forward as 404 (Not Found).
 * - 400: Forward as 400 (Bad Request).
 * - 401, 403, 429: Map to 502 (Bad Gateway) to avoid exposing internal API key
 *   or rate-limit errors to riders, and to ensure proper 5xx server monitoring.
 * - 500..599: Map to 502 (Bad Gateway).
 * - Non-integer, fractional, or unrecognized codes: Map to 500 (Internal Server Error).
 *
 * @param {unknown} code
 * @returns {number}
 */
export function mapErrorStatus(code) {
	if (!Number.isInteger(code)) {
		return 500;
	}

	if (code === 404 || code === 400) {
		return code;
	}

	if (code === 401 || code === 403 || code === 429) {
		return 502;
	}

	if (code >= 500 && code <= 599) {
		return 502;
	}

	return 500;
}

/**
 * Executes an OBA SDK call, catches SDK errors, and normalizes error status codes.
 * - Missing entities throwing NotFoundError (status 404) or returning a null body are mapped to 404.
 * - Client errors (status 400) are forwarded as 400.
 * - Auth (401/403), rate-limits (429), connection failures, and 5xx errors are mapped to 502.
 *
 * @template T
 * @param {(() => Promise<T>) | Promise<T> | T} apiCall
 * @param {string} entityName
 * @returns {Promise<T>}
 */
export async function callOBA(apiCall, entityName) {
	try {
		const response = await (typeof apiCall === 'function' ? apiCall() : apiCall);

		// Upstream OBA returns HTTP 200 with an empty/null body when a resource
		// (such as a stop) is not found. Treat null/undefined response as 404.
		if (!response) {
			throw error(404, `Unable to fetch ${entityName}.`);
		}

		if (typeof response.code === 'undefined') {
			console.error(`OBA response for ${entityName} is missing response code`);
			throw error(500, `Unable to fetch ${entityName}.`);
		}

		if (response.code !== 200) {
			const status = mapErrorStatus(response.code);
			if (status >= 500) {
				console.error(`OBA upstream error for ${entityName}: code ${response.code}`);
			}
			throw error(status, `Unable to fetch ${entityName}.`);
		}

		return response;
	} catch (err) {
		if (isHttpError(err)) {
			throw err;
		}

		if (err instanceof APIConnectionError) {
			console.error(err);
			throw error(502, `Unable to fetch ${entityName}.`);
		}

		if (err instanceof APIError || (err && typeof err.status === 'number')) {
			const status = mapErrorStatus(err.status);
			if (status >= 500) {
				console.error(err);
			}
			throw error(status, `Unable to fetch ${entityName}.`);
		}

		if (err instanceof OnebusawaySDKError) {
			console.error(err);
			throw error(502, `Unable to fetch ${entityName}.`);
		}

		console.error(err);
		throw error(500, `Unable to fetch ${entityName}.`);
	}
}

/**
 * Synchronous validator and JSON response serializer for OBA responses.
 * Treats null/undefined as 404 and maps status codes via mapErrorStatus.
 *
 * @param {any} response
 * @param {string} entityName
 * @returns {Response}
 */
export function handleOBAResponse(response, entityName) {
	if (!response) {
		throw error(404, `Unable to fetch ${entityName}.`);
	}

	if (typeof response.code === 'undefined') {
		console.error(`OBA response for ${entityName} is missing response code`);
		throw error(500, `Unable to fetch ${entityName}.`);
	}

	if (response.code !== 200) {
		const status = mapErrorStatus(response.code);
		if (status >= 500) {
			console.error(`OBA upstream error for ${entityName}: code ${response.code}`);
		}
		throw error(status, `Unable to fetch ${entityName}.`);
	}

	return json(response);
}

export default oba;
