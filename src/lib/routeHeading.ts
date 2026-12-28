import { isLongRouteName } from '$lib/routeUtils';
import { removeAgencyPrefix } from '$lib/utils';

export interface ListedRoute {
	id: string;
	shortName?: string | null;
	longName?: string | null;
	description?: string | null;
	color?: string | null;
	textColor?: string | null;
	type?: number;
	agencyInfo?: { name?: string } | null;
}

type Translate = (key: string, options?: { values: Record<string, string> }) => string;

/** How a route is written beside its badge: what the badge leaves out. */
export function routeHeading(route: ListedRoute, translate: Translate) {
	const rawShortName = route.shortName?.trim() ?? '';
	const shortName = removeAgencyPrefix(rawShortName) || rawShortName;
	const detail = route.longName?.trim() || route.description?.trim();
	const numbered = (name: string) => translate('route_modal_title', { values: { name } });
	if (!detail) {
		return { shortName, title: numbered(shortName || removeAgencyPrefix(route.id) || route.id) };
	}
	return {
		shortName,
		// A name that is too long for the badge leaves only an icon there.
		title: isLongRouteName(shortName) ? `${shortName} - ${detail}` : detail,
		// A ferry, say, has no number to tell it from another agency's.
		subtitle: shortName ? undefined : route.agencyInfo?.name?.trim()
	};
}
