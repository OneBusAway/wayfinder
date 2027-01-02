import type { ArrivalAndDepartureListResponse } from 'onebusaway-sdk/resources/arrival-and-departure';
import { getContext, setContext } from 'svelte';
import type { ServiceAlert, Stop } from '$lib/types';

interface Place {
	lat: number;
	lng: number;
}

/**
 * What the home panel last had, so that it comes back as it was, and at the same height,
 * when the panel opened over it closes.
 */
export interface HomeMemory {
	nearby: {
		found: { stops: Stop[]; origin: Place; isFromRider: boolean } | null;
		asked: { place: Place; isFromRider: boolean }[];
		emptyPlace: Place | null;
	} | null;
	/** By region. */
	alerts: Map<string, { alerts: ServiceAlert[]; loadedAt: number }>;
	/** By stop. */
	arrivals: Map<
		string,
		{ response: ArrivalAndDepartureListResponse; requestedAt: number; loadedAt: number }
	>;
}

const KEY = Symbol('home-memory');

export const keepHomeMemory = () =>
	setContext<HomeMemory>(KEY, { nearby: null, alerts: new Map(), arrivals: new Map() });

/** Undefined outside the home panel. */
export const useHomeMemory = () => getContext<HomeMemory | undefined>(KEY);
