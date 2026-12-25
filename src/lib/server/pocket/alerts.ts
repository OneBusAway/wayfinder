/**
 * Service alerts: as OneBusAway "situations" for a stop or a trip, and as
 * the one GTFS-Realtime alert a region's pages open with.
 */
import { scopeId } from '$lib/pocket/ids';
import { constantCase, type RegionIndex } from './obaShapes';
import type { AlertItem, RegionAlert } from './records';

/** An alert as a situation, in the fields `serviceAlertsHelper.js` reads. */
export interface Situation {
	id: string;
	activeWindows: { from: number; to: number }[];
	allAffects: {
		agencyId: string;
		applicationId: string;
		directionId: string;
		routeId: string;
		stopId: string;
		tripId: string;
	}[];
	consequences: { condition: string }[];
	creationTime: number;
	description: { lang: string; value: string };
	publicationWindows: { from: number; to: number }[];
	reason: string;
	severity: string;
	summary: { lang: string; value: string };
	url: { lang: string; value: string } | null;
}

const SEVERITIES: Record<string, string> = { Info: 'info', Warning: 'warning', Severe: 'severe' };

function agencyIds(index: RegionIndex, alert: RegionAlert): string[] {
	return index.agencies
		.filter(
			(agency) =>
				alert.agency_names.includes(agency.name) && agency.feed_keys.includes(alert.feed_key)
		)
		.map((agency) => scopeId(index.regionId, agency.id));
}

/**
 * @param more The same alert from the region's list of alerts, which also
 *   says when, why and how much it matters. The list with a stop's arrivals
 *   doesn't.
 */
export function obaSituation(
	index: RegionIndex,
	id: string,
	alert: AlertItem,
	more?: RegionAlert
): Situation {
	const affect = (affected: Partial<Situation['allAffects'][number]>) => ({
		agencyId: '',
		applicationId: '',
		directionId: '',
		routeId: '',
		stopId: '',
		tripId: '',
		...affected
	});
	const text = (value: string) => ({ lang: '', value });
	const periods = more?.periods ?? [];
	const stops = [...(more?.place_ids ?? []), ...(more?.stop_ids ?? [])];
	const affects = [
		...alert.route_ids.map((routeId) => affect({ routeId: scopeId(index.regionId, routeId) })),
		...stops.map((stopId) => affect({ stopId: scopeId(index.regionId, stopId) }))
	];
	return {
		id,
		// 0 is "no such bound". The module lists only alerts in effect, so one
		// without periods is in effect with no bounds: pages drop an alert that
		// has no window at all.
		activeWindows:
			periods.length > 0
				? periods.map(({ start, end }) => ({ from: (start ?? 0) * 1000, to: (end ?? 0) * 1000 }))
				: [{ from: 0, to: 0 }],
		allAffects:
			affects.length > 0 || !more
				? affects
				: agencyIds(index, more).map((agencyId) => affect({ agencyId })),
		consequences: more?.effect ? [{ condition: constantCase(more.effect) }] : [],
		creationTime: (periods[0]?.start ?? 0) * 1000,
		description: text(alert.body ?? ''),
		publicationWindows: [],
		reason: more?.cause ? constantCase(more.cause) : '',
		severity: SEVERITIES[more?.severity ?? ''] ?? '',
		summary: text(alert.title),
		url: alert.url ? text(alert.url) : null
	};
}

/** A stop's or trip's alerts as situations, and which of them a route's trips have. */
export class SituationList {
	readonly situations: Situation[] = [];
	#byRoute = new Map<string, string[]>();
	#ids: string[] = [];

	constructor(index: RegionIndex, alerts: AlertItem[], known: RegionAlert[]) {
		for (const alert of alerts) {
			// Two feeds can use one ID, and pages need each situation's to be its own.
			const base = scopeId(index.regionId, alert.id);
			let id = base;
			for (let copy = 2; this.#ids.includes(id); copy++) id = `${base}.${copy}`;
			this.#ids.push(id);

			const more = known.find(
				({ alert: other }) =>
					other.id === alert.id && other.title === alert.title && other.body === alert.body
			);
			this.situations.push(obaSituation(index, id, alert, more));
			for (const routeId of alert.route_ids) {
				this.#byRoute.set(routeId, [...(this.#byRoute.get(routeId) ?? []), id]);
			}
		}
	}

	get ids(): string[] {
		return this.#ids;
	}

	forRoute(routeId: string): string[] {
		return this.#byRoute.get(routeId) ?? [];
	}
}

/** How recently an alert must have begun to open the region's pages, as in classic mode. */
const NEW_FOR_SECS = 24 * 60 * 60;

/**
 * The alert to open the region's pages with: the first in effect now that is
 * about a whole agency, not some of its routes or stops, matters, and began
 * within the last day (so a notice that runs for months doesn't greet every
 * visit; it still shows with the stops it affects).
 */
export function regionWideAlert(
	alerts: RegionAlert[],
	nowSecs: number = Date.now() / 1000
): RegionAlert | null {
	return (
		alerts.find(
			(alert) =>
				alert.active_now &&
				(alert.severity === 'Severe' || alert.severity === 'Warning') &&
				alert.route_ids.length === 0 &&
				alert.stop_ids.length === 0 &&
				alert.place_ids.length === 0 &&
				alert.periods.some(
					({ start }) => start !== null && start <= nowSecs && start >= nowSecs - NEW_FOR_SECS
				)
		) ?? null
	);
}

/** An alert as `gtfs-realtime-bindings` writes one in JSON, which `AlertsModal` reads. */
export function gtfsRealtimeAlert(index: RegionIndex, alert: RegionAlert) {
	const text = (value: string | null) => (value ? { translation: [{ text: value }] } : undefined);
	return {
		activePeriod: alert.periods.map(({ start, end }) => ({
			...(start !== null && { start: String(start) }),
			...(end !== null && { end: String(end) })
		})),
		informedEntity: agencyIds(index, alert).map((agencyId) => ({ agencyId })),
		cause: alert.cause ? constantCase(alert.cause) : undefined,
		effect: alert.effect ? constantCase(alert.effect) : undefined,
		severityLevel: alert.severity ? constantCase(alert.severity) : undefined,
		headerText: text(alert.alert.title),
		descriptionText: text(alert.alert.body),
		url: text(alert.alert.url)
	};
}
