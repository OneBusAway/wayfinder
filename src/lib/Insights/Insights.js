/* eslint-disable no-restricted-syntax */
import { env as dynamicEnv } from '$env/dynamic/public';
import { upstreamError } from './upstreamError.js';
import { getAnalyticsId } from './insightsUtils.js';
import { regionProps } from '$lib/pocket/currentRegion.svelte';

/**
 * Provider-agnostic facade. Builds an AnalyticsEnvelope and POSTs it to /api/events.
 * Adapter selection happens on the server inside /api/events; the facade only knows
 * whether analytics is on or off.
 */
export class Analytics {
	constructor(env) {
		this.env = env || dynamicEnv;
		this.defaultProperties = {};
	}

	isEnabled() {
		const provider = this.env.PUBLIC_ANALYTICS_PROVIDER;
		return !!provider && provider !== 'none';
	}

	collectBrowserContext() {
		if (typeof window === 'undefined') {
			return { referrer: '', title: '', language: '', screen: '' };
		}
		return {
			referrer: typeof document !== 'undefined' ? document.referrer : '',
			title: typeof document !== 'undefined' ? document.title : '',
			language: typeof navigator !== 'undefined' ? navigator.language : '',
			screen: window.screen ? `${window.screen.width}x${window.screen.height}` : ''
		};
	}

	/**
	 * @param {Object} [otherProps]
	 * @param {string} [scopedId] The stop or route the event is about, whose region is the
	 *   event's even when the tab has yet to switch to it.
	 */
	buildProps(otherProps = {}, scopedId) {
		return { ...this.defaultProperties, ...regionProps(scopedId), ...otherProps };
	}

	buildEnvelope(pageURL, eventName, props, scopedId) {
		const id = getAnalyticsId();
		return {
			name: eventName,
			url: pageURL,
			...(id ? { id } : {}),
			...this.collectBrowserContext(),
			props: this.buildProps(props, scopedId)
		};
	}

	async postEvent(pageURL, eventName, props = {}, scopedId) {
		if (!this.isEnabled()) {
			return;
		}

		if (!eventName || !pageURL) {
			throw new Error('postEvent requires name and url');
		}

		const envelope = this.buildEnvelope(pageURL, eventName, props, scopedId);
		const body = JSON.stringify(envelope);

		if (
			typeof document !== 'undefined' &&
			document.visibilityState === 'hidden' &&
			typeof navigator !== 'undefined' &&
			typeof navigator.sendBeacon === 'function'
		) {
			const blob = new Blob([body], { type: 'application/json' });
			if (navigator.sendBeacon('/api/events', blob)) {
				return;
			}
		}

		// Call sites are fire-and-forget; swallow + log so analytics failures
		// never surface as unhandled promise rejections to the caller.
		try {
			const response = await fetch('/api/events', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body
			});

			if (!response.ok) {
				throw await upstreamError(response);
			}
			return response.json();
		} catch (error) {
			console.error('Analytics error:', error);
		}
	}

	async reportPageView(pageURL, props = {}) {
		return this.postEvent(pageURL, 'pageview', props);
	}

	/**
	 * A page view for the region the rider has moved to, so that they count as a
	 * visitor there even if they only look at the map.
	 * @param {string | null} from The region they came from, or null if it was only a default.
	 */
	async reportRegionView(from) {
		return this.postEvent('/region', 'pageview', { from });
	}

	async reportSearchQuery(query) {
		return this.postEvent('/search', 'search', { query });
	}

	async reportStopViewed(id, distance) {
		return this.postEvent('/stop', 'pageview', { id, distance }, id);
	}

	async reportRouteClicked(routeId) {
		return this.postEvent('/route', 'click', { id: routeId }, routeId);
	}

	/**
	 * @param {string} action
	 * @param {string} [stopId] The stop whose arrivals they are.
	 */
	async reportArrivalClicked(action, stopId) {
		return this.postEvent('/arrivals', 'click', { item_id: action }, stopId);
	}
}
