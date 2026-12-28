/* eslint-disable no-restricted-syntax */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { get } from 'svelte/store';
import { isolate } from '$lib/bidi';
import { notifications } from '$stores/notificationStore';
import {
	notifyRouteLoadFailed,
	notifyRouteShapeFailed,
	notifyPartialRouteShape,
	notifyRouteLinesFailed
} from '../routeNotifications';

vi.mock('$app/environment', () => ({
	browser: true
}));

vi.mock('svelte-i18n', () => ({
	locale: {
		subscribe: (fn) => {
			fn('en');
			return () => {};
		}
	},
	t: {
		subscribe: vi.fn((fn) => {
			fn((key, { values } = {}) => {
				const messages = {
					'notifications.route_load_failed': "Couldn't load this route.",
					'notifications.route_shape_failed': "Couldn't draw this route on the map.",
					'notifications.tap_to_retry': 'Tap to retry.',
					'notifications.route_shape_partial':
						"Part of this route couldn't be drawn. The map may be missing a segment."
				};
				return messages[key] ?? [key, ...Object.values(values ?? {})].join(' ');
			});
			return () => {};
		})
	}
}));

describe('routeNotifications', () => {
	beforeEach(() => {
		notifications.dismiss();
	});

	afterEach(() => {
		notifications.dismiss();
	});

	it('notifyRouteLoadFailed shows an error with retry callback', () => {
		const onRetry = vi.fn();
		notifyRouteLoadFailed(onRetry);

		const active = get(notifications);
		expect(active?.variant).toBe('error');
		expect(active?.message).toContain("Couldn't load this route");
		expect(active?.onRetry).toBe(onRetry);
	});

	it('notifyRouteShapeFailed shows a retriable error distinct from a partial shape', () => {
		const onRetry = vi.fn();
		notifyRouteShapeFailed(onRetry);

		const active = get(notifications);
		expect(active?.variant).toBe('error');
		expect(active?.message).toContain("Couldn't draw this route");
		expect(active?.onRetry).toBe(onRetry);
	});

	it('notifyPartialRouteShape shows a warning', () => {
		notifyPartialRouteShape();

		const active = get(notifications);
		expect(active?.variant).toBe('warning');
		expect(active?.message).toContain("couldn't be drawn");
		expect(active?.onRetry).toBeNull();
	});

	it('notifyRouteLinesFailed names one route, or several', () => {
		notifyRouteLinesFailed(['36']);
		expect(get(notifications)).toMatchObject({
			variant: 'warning',
			message: `notifications.route_line_failed ${isolate('36')}`
		});

		notifyRouteLinesFailed(['36', 'C Line']);
		expect(get(notifications)?.message).toBe(
			`notifications.route_lines_failed ${isolate('36')} and ${isolate('C Line')}`
		);
	});

	it('each notify helper returns an id usable for a scoped dismiss', () => {
		const id = notifyPartialRouteShape();
		expect(id).toBe(get(notifications).id);

		notifications.dismiss(id);
		expect(get(notifications)).toBeNull();
	});
});
