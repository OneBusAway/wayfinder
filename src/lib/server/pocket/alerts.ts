/**
 * Service alerts as OneBusAway "situations": those of a stop or a trip, and a
 * region's alerts about whole agencies.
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

/** How recently an alert must have begun to be on the region's first page, as in classic mode. */
const NEW_FOR_SECS = 24 * 60 * 60;

/**
 * The alerts for the region's first page, which shows them to riders near their
 * agencies' stops: those in effect now that are about a whole agency, not some of
 * its routes or stops, matter, and began within the last day (so a notice that
 * runs for months isn't there on every visit; it still shows with the stops it
 * affects).
 */
export function agencyWideAlerts(
	alerts: RegionAlert[],
	nowSecs: number = Date.now() / 1000
): RegionAlert[] {
	return alerts.filter(
		(alert) =>
			alert.active_now &&
			(alert.severity === 'Severe' || alert.severity === 'Warning') &&
			alert.route_ids.length === 0 &&
			alert.stop_ids.length === 0 &&
			alert.place_ids.length === 0 &&
			alert.periods.some(
				({ start }) => start !== null && start <= nowSecs && start >= nowSecs - NEW_FOR_SECS
			)
	);
}
