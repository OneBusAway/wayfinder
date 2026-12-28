/* eslint-disable no-restricted-syntax */
import { get } from 'svelte/store';
import { locale, t } from 'svelte-i18n';
import { isolate } from '$lib/bidi';
import { notifications } from '$stores/notificationStore';

/**
 * Surfaces a total route-load failure with an optional retry action.
 *
 * @param {() => void} [onRetry]
 * @returns {number | null} the notification's id, for a scoped dismiss
 */
export function notifyRouteLoadFailed(onRetry) {
	return notifications.show({
		message: get(t)('notifications.route_load_failed'),
		variant: 'error',
		onRetry: onRetry ?? null
	});
}

/**
 * Surfaces a route whose shape couldn't be drawn at all — the stops and
 * vehicles are on the map but the route line is missing entirely.
 *
 * @param {() => void} [onRetry]
 * @returns {number | null} the notification's id, for a scoped dismiss
 */
export function notifyRouteShapeFailed(onRetry) {
	return notifications.show({
		message: get(t)('notifications.route_shape_failed'),
		variant: 'error',
		onRetry: onRetry ?? null
	});
}

/**
 * Surfaces a partial route shape decode (some segments missing on the map).
 *
 * @returns {number | null} the notification's id, for a scoped dismiss
 */
export function notifyPartialRouteShape() {
	return notifications.show({
		message: get(t)('notifications.route_shape_partial'),
		variant: 'warning',
		duration: 6000
	});
}

/**
 * Names the routes of an open stop whose lines are missing from the map.
 *
 * @param {string[]} names
 * @returns {number | null} the notification's id, for a scoped dismiss
 */
export function notifyRouteLinesFailed(names) {
	const list = new Intl.ListFormat(get(locale) ?? undefined).format(names.map(isolate));
	return notifications.show({
		message:
			names.length === 1
				? get(t)('notifications.route_line_failed', { values: { route: list } })
				: get(t)('notifications.route_lines_failed', { values: { routes: list } }),
		variant: 'warning',
		duration: 6000
	});
}
