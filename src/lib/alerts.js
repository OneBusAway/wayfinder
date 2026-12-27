/* eslint-disable no-restricted-syntax */
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';

export function isValidAlert(alert) {
	return isAgencyWideAlert(alert) && isStartDateWithin24Hours(alert) && isHighSeverity(alert);
}

export function isHighSeverity(alert) {
	if (!alert) {
		return false;
	}

	const level = getSeverityLevel(alert);
	return (
		level === GtfsRealtimeBindings.transit_realtime.Alert.SeverityLevel.SEVERE ||
		level === GtfsRealtimeBindings.transit_realtime.Alert.SeverityLevel.WARNING
	);
}

function getSeverityLevel(alert) {
	return alert.severityLevel;
}

export function isStartDateWithin24Hours(alert) {
	if (!alert || !Array.isArray(alert.activePeriod) || alert.activePeriod.length === 0) {
		return false;
	}
	const now = Date.now() / 1000;
	const cutoff = now - 24 * 60 * 60;
	return alert.activePeriod.some((period) => {
		const startDate = toSeconds(period?.start);
		// A period without an end stays active; protobufjs decodes a missing end as 0.
		const endDate = toSeconds(period?.end) || Infinity;
		return startDate > 0 && startDate <= now && startDate >= cutoff && endDate > now;
	});
}

// Feed times are numbers or protobufjs Longs. Returns NaN when there is no valid time.
function toSeconds(time) {
	return typeof time?.toNumber === 'function' ? time.toNumber() : Number(time ?? NaN);
}

// An entity that also names a route, trip or stop only affects that part of the agency.
export function isAgencyWideAlert(alert) {
	return Boolean(
		alert?.informedEntity?.some(
			(entity) => entity?.agencyId && !entity.routeId && !entity.trip && !entity.stopId
		)
	);
}
