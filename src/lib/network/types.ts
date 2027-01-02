/** A route as the map draws it among all the others of its region. */
export interface NetworkRoute {
	/** With its region, as everywhere else in Wayfinder (`wa-seattle_kcm_100`). */
	id: string;
	/** The agency's color for it, six hex digits, or null when it gave none. */
	color: string | null;
	/** Rail, ferries and the like stand out from the many buses. */
	isBus: boolean;
	/** Each distinct line it runs, as an encoded polyline. */
	lines: string[];
}

/** Every route of a region. */
export interface RegionNetwork {
	routes: NetworkRoute[];
}

/** A vehicle as the map draws it among all the others. */
export interface NetworkVehicle {
	routeId: string;
	lat: number;
	lon: number;
}

/** How a route's lines are drawn. */
export interface NetworkLineStyle {
	color: string;
	weight: number;
	opacity: number;
}

/** A route for a map provider to draw. */
export interface NetworkLine extends NetworkLineStyle {
	id: string;
	/** As encoded polylines. */
	lines: string[];
}

/** A vehicle for a map provider to draw. */
export interface NetworkDot {
	lat: number;
	lon: number;
	color: string;
	radius: number;
	opacity: number;
}

/** Which routes of the network the rider is looking for or at. */
export interface NetworkEmphasis {
	/** The routes their search leaves in the list, or null when it's empty. */
	matched: ReadonlySet<string> | null;
	/** The one their pointer or focus is on. */
	pointed: string | null;
}

/** What the map is to draw of the network, and what to tell of it. */
export interface NetworkView extends NetworkEmphasis {
	dark: boolean;
	/**
	 * The only routes to draw, or null for them all. The map moves to take them in
	 * whenever this is a set it hasn't been given before.
	 */
	shown: ReadonlySet<string> | null;
	/** The space to leave around the routes the map moves to, clear of the panel. */
	getFitPadding: () => { top: number; right: number; bottom: number; left: number };
	onRouteSelect: (routeId: string) => void;
	/** Called with how many vehicles are drawn, or null when none are known. */
	onVehicleCount: (count: number | null) => void;
}
