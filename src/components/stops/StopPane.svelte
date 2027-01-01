<!-- eslint-disable svelte/block-lang -->
<script>
	// @ts-check
	import DataCredits from '$components/DataCredits.svelte';
	import ArrivalDeparture from '$components/ArrivalDeparture.svelte';
	import TripDetailsPane from '$components/oba/TripDetailsPane.svelte';
	import SurveyModal from '$components/surveys/SurveyModal.svelte';
	import ServiceAlerts from '$components/service-alerts/ServiceAlerts.svelte';
	import FeedProblems from '$components/stops/FeedProblems.svelte';
	import OnDemandStopCard from '$components/stops/OnDemandStopCard.svelte';
	import { onDestroy, tick, untrack } from 'svelte';
	import { env } from '$env/dynamic/public';
	import '$lib/i18n.js';
	import { locale, t } from 'svelte-i18n';
	import { submitHeroQuestion, skipSurvey } from '$lib/Surveys/surveyUtils';
	import { surveyStore, markSurveyAnswered } from '$stores/surveyStore';
	import { getUserId } from '$lib/utils/user';
	import SurveyBanner from '$components/surveys/SurveyBanner.svelte';
	import analytics from '$lib/Insights';
	import { filterActiveAlerts } from '$components/service-alerts/serviceAlertsHelper';
	import { stopNumber } from '$lib/stopNumber';
	import { stopPagePath } from '$lib/stopPage';
	import { routeShortNamesForStop } from '$lib/utils';
	import { makeKey, visibleArrivals } from '$lib/arrivalFiltering';
	import { fade } from 'svelte/transition';
	import * as Accordion from '$components/ui/accordion';
	import PanelNote from '$components/PanelNote.svelte';
	import { Button } from '$components/ui/button';
	import SkeletonRows from '$components/SkeletonRows.svelte';
	import { CircleAlert, RefreshCw } from '@lucide/svelte';
	import { formatPastDay, msToLocalArrivalDepartureTimeString } from '$lib/dateTimeFormat';
	import { getArrivalTimes } from '$lib/arrivalTimes';
	import { isolate } from '$lib/bidi';
	import { arrivalVehicleKey } from '$lib/stopVehicles';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';

	/**
	 * @typedef {import('onebusaway-sdk/resources/arrival-and-departure').ArrivalAndDepartureListResponse} ArrivalAndDepartureListResponse
	 * @typedef {import('$lib/activeRoutes').RouteColors} RouteColors
	 * @typedef {import('$lib/types').Stop} Stop
	 *
	 * @typedef {ArrivalAndDepartureListResponse['data']['entry']['arrivalsAndDepartures'][number]} ArrivalsAndDeparture
	 * @typedef {ArrivalAndDepartureListResponse['data']['entry'] & { stopId?: string, scheduleRanOutOn?: string | null }} ArrivalsEntry
	 * @typedef {string | string[]} SurveyAnswer
	 * @typedef {import('$stores/surveyStore').SurveyQuestion} SurveyQuestion
	 * @typedef {import('$stores/surveyStore').Survey} StopSurvey
	 * @typedef {{ question_id: SurveyQuestion['id'], question_label: string, question_type: string, answer: SurveyAnswer }} SurveyAnswerResponse
	 *
	 * @typedef {Object} Props
	 * @property {Stop} stop
	 * @property {((event: { detail: { show: boolean } }) => void) | null} [handleUpdateRouteMap]
	 * @property {((event: { detail: ArrivalsAndDeparture | null }) => void) | null} [tripSelected]
	 * @property {boolean} [showHeroCard] - Render the brand-accent hero card above the arrivals list
	 * @property {ArrivalAndDepartureListResponse | null} [arrivalsAndDeparturesResponse]
	 * @property {string | null} [routeId] - Lists only this route's arrivals
	 * @property {boolean} [loading]
	 * @property {{ shown: number, total: number } | null} [mapRouteCount] - Set when the map beside this pane leaves routes out
	 * @property {Map<string, RouteColors> | null} [routeColors]
	 * @property {Set<string> | null} [drawnRouteIds] - The routes on the map beside this pane
	 * @property {string | null} [pointedVehicleKey] - The vehicle the rider is pointing at on the map
	 * @property {string | null} [pointedRouteId] - The route whose line the rider is pointing at on the map
	 * @property {((arrival: { vehicleKey: string, routeId: string } | null) => void) | null} [onArrivalPoint] - The rider is pointing at this arrival
	 * @property {number | null} [lastUpdated] - Bindable: when the rows were fetched (ms)
	 * @property {((id: string) => void) | null} [onOnDemandServiceSelect] - Open an on-demand service in place
	 */

	/** @type {Props} */
	let {
		stop,
		routeId = null,
		handleUpdateRouteMap = null,
		tripSelected = null,
		showHeroCard = true,
		arrivalsAndDeparturesResponse = $bindable(null),
		// Exposed so a parent (e.g. the bottom-sheet toolbar refresh button) can
		// reflect whether a fetch — initial, manual, or the 30s poll — is in flight.
		loading = $bindable(false),
		routeColors = null,
		drawnRouteIds = null,
		mapRouteCount = null,
		pointedVehicleKey = null,
		pointedRouteId = null,
		onArrivalPoint = null,
		lastUpdated = $bindable(null),
		onOnDemandServiceSelect = null
	} = $props();

	// Time window (in minutes) for upcoming arrivals. Defaults to the OBA
	// default of 35; each "load more" click widens it, mirroring the Android
	// app's incrementMinutesAfter() behavior.
	const DEFAULT_MINUTES_AFTER = 35;
	const MINUTES_AFTER_INCREMENT = 30;
	const DEFAULT_AUTO_EXTEND_MAX_MINUTES = 720;

	function getMaxAutoExtendMinutes() {
		const parsed = Number(env.PUBLIC_OBA_AUTO_EXTEND_MAX_MINUTES);
		return Number.isInteger(parsed) && parsed > 0
			? Math.min(parsed, DEFAULT_AUTO_EXTEND_MAX_MINUTES)
			: DEFAULT_AUTO_EXTEND_MAX_MINUTES;
	}

	// Seed from any server-rendered response so the standalone page shows arrivals
	// immediately instead of flashing the first-load skeleton. No clock is passed
	// so server and client render the same seed; departed rows fall away on the
	// first client poll.
	/** @type {ArrivalsEntry | null} */
	let arrivalsAndDepartures = $state(
		withVisibleArrivals(arrivalsAndDeparturesResponse?.data?.entry)
	);
	/** The rows to list: every arrival, or only the picked route's. */
	const arrivals = $derived(listed(arrivalsAndDepartures));
	const hasArrivals = $derived(arrivals.length > 0);
	/** The last day of a schedule that has ended, so it isn't worth looking further ahead unasked. */
	const scheduleRanOutOn = $derived(arrivalsAndDepartures?.scheduleRanOutOn);
	const region = useCurrentRegion();
	const staleHint = $derived(
		[
			$t('arrivals.may_be_outdated'),
			lastUpdated &&
				$t('arrivals.last_updated', {
					values: {
						time: isolate(msToLocalArrivalDepartureTimeString(lastUpdated, region.timezone))
					}
				})
		]
			.filter(Boolean)
			.join(' ')
	);
	// One clock for the rows and the opened row's details, so they always agree. It
	// also moves on with every refresh, even a failed one.
	const CLOCK_TICK_MS = 10_000;
	let now = $state(Date.now());
	$effect(() => {
		const clock = setInterval(() => (now = Date.now()), CLOCK_TICK_MS);
		return () => clearInterval(clock);
	});
	// Whether the latest fetch failed. Rows from an earlier fetch stay up, marked stale.
	let loadFailed = $state(false);
	lastUpdated = arrivalsAndDeparturesResponse?.currentTime ?? null;
	let autoExtending = $state(shouldAutoExtendOnSeed(arrivalsAndDeparturesResponse, stop));
	// Seed alerts from the same server-rendered response so they show on first
	// render instead of waiting for the initial client fetch to complete.
	/** @type {import('$lib/types').ServiceAlert[]} */
	let serviceAlerts = $state(
		filterActiveAlerts(arrivalsAndDeparturesResponse?.data?.references?.situations ?? [])
	);
	// Bound from OnDemandStopCard; a flex-only stop has no arrivals but is not empty.
	/** @type {import('$lib/onDemand/models').OnDemandService[]} */
	let onDemandServices = $state([]);
	// Only a stop with no fixed routes may say it has no scheduled departures; a
	// stop that also has routes just has none in the current window.
	let isFlexOnlyStop = $derived(onDemandServices.length > 0 && !stop?.routeIds?.length);
	let minutesAfter = $state(DEFAULT_MINUTES_AFTER);
	let loadingMore = $state(false);
	// Whether the last "load more" failed. Reported beside the button, because the
	// alert above the list is scrolled out of view from there.
	let loadMoreFailed = $state(false);
	/** @type {HTMLElement | null} */
	let loadMoreArea = $state(null);
	let noMoreArrivals = $state(false);
	// Skip fade-in on the first render so arrivals appear instantly; subsequent
	// polls animate new/departed items via the keyed {#each} block.
	let isFirstLoad = $state(true);

	/** @type {NodeJS.Timeout | null} */
	let interval = null;
	/** @type {StopSurvey | null} */
	// FIXME: $state synced by $effect, use writable $derived
	/** @type {StopSurvey | null} */
	// eslint-disable-next-line svelte/prefer-writable-derived
	let currentStopSurvey = $state(null);
	/** @type {SurveyQuestion[]} */
	let remainingSurveyQuestions = $state([]);

	// Furthest arrival time (ms) observed when we last concluded "no more arrivals".
	// A later poll that surfaces an arrival beyond this clears the stale hint.
	let noMoreArrivalsBoundary = 0;

	/** @type {AbortController | null} */
	let abortController = null;

	/**
	 * Returns the furthest-out arrival time (ms) in the list, preferring the
	 * predicted time and falling back to the scheduled time. Comparing this
	 * across window widenings is more robust than a raw count: an arrival
	 * departing the front of the list no longer masks a genuinely later one.
	 * @param {ArrivalsAndDeparture[] | null} [arrivals]
	 * @returns {number}
	 */
	function furthestArrivalTime(arrivals) {
		let furthest = 0;
		for (const arrival of arrivals ?? []) {
			const time = arrival.predictedArrivalTime || arrival.scheduledArrivalTime || 0;
			if (time > furthest) furthest = time;
		}
		return furthest;
	}
	/**
	 * Copies a response entry with its arrival list reduced to the rows the
	 * rider should see (see visibleArrivals). Returns null for a missing entry
	 * so the first-load skeleton renders.
	 * @param {ArrivalsEntry | null} [entry]
	 * @param {number} [now]
	 * @returns {ArrivalsEntry | null}
	 */
	function withVisibleArrivals(entry, now) {
		if (!entry) return null;
		return {
			...entry,
			arrivalsAndDepartures: /** @type {ArrivalsAndDeparture[]} */ (
				visibleArrivals(entry.arrivalsAndDepartures, now)
			)
		};
	}

	/**
	 * @param {ArrivalsEntry | null} [entry]
	 * @returns {ArrivalsAndDeparture[]}
	 */
	function listed(entry) {
		const all = entry?.arrivalsAndDepartures ?? [];
		return routeId ? all.filter((arrival) => arrival.routeId === routeId) : all;
	}

	/**
	 * Returns true if the server-rendered seed response is empty for a stop with routes,
	 * indicating the client should auto-extend upon mounting.
	 * @param {ArrivalAndDepartureListResponse | null} response
	 * @param {Stop | null | undefined} currentStop
	 */
	function shouldAutoExtendOnSeed(response, currentStop) {
		return Boolean(
			response?.data?.entry &&
				listed(response.data.entry).length === 0 &&
				!(/** @type {ArrivalsEntry} */ (response.data.entry).scheduleRanOutOn) &&
				(currentStop?.routeIds?.length ?? 0) > 0
		);
	}

	/**
	 * Formats a localized time-window message in whole hours or minutes.
	 * @param {string} hoursKey
	 * @param {string} minutesKey
	 * @param {number} minutes
	 */
	function formatTimeWindowMessage(hoursKey, minutesKey, minutes) {
		return minutes >= 60 && minutes % 60 === 0
			? $t(hoursKey, { values: { hours: minutes / 60 } })
			: $t(minutesKey, { values: { minutes } });
	}

	/**
	 * Returns the next time-window increment for empty-result auto-extension,
	 * or null if the window has reached the cap. Mimics the mobile app behavior.
	 * @param {number} minutes
	 * @returns {number | null}
	 */
	function getAutoExtensionIncrement(minutes) {
		const maxMinutes = getMaxAutoExtendMinutes();
		if (minutes >= maxMinutes) return null;
		const increment = minutes < 240 ? 60 : 120;
		return Math.min(increment, maxMinutes - minutes);
	}

	/**
	 * Fetches arrivals for the stop within the current `minutesAfter` window.
	 * When `allowAutoExtend` is true and the fetch returns no arrivals, it automatically
	 * widens `minutesAfter` and re-fetches (up to the configured maximum window) before
	 * concluding that no arrivals are available.
	 * @param {string} stopID
	 * @param {{ allowAutoExtend?: boolean, preserveWindow?: boolean, isLoadMore?: boolean }} [options]
	 * @returns {Promise<number|null>} the number of arrivals fetched, or `null`
	 *     when the request was aborted or failed (count is then unknown).
	 */
	async function loadData(
		stopID,
		{ allowAutoExtend = false, preserveWindow = false, isLoadMore = false } = {}
	) {
		// Do not let routine background polling abort an in-flight auto-extension loop
		if (autoExtending && !allowAutoExtend) {
			return null;
		}

		// Cancel the previous request if it exists
		if (abortController) {
			abortController.abort();
		}
		const controller = new AbortController();
		abortController = controller;

		loading = true;
		try {
			const isExhaustedEmpty =
				!allowAutoExtend && !preserveWindow && noMoreArrivals && !hasArrivals;
			let currentMinutes = isExhaustedEmpty ? DEFAULT_MINUTES_AFTER : minutesAfter;
			let data;
			let entry;
			let count = 0;

			while (true) {
				const response = await fetch(
					`/api/oba/arrivals-and-departures-for-stop/${stopID}?minutesAfter=${currentMinutes}`,
					{
						signal: controller.signal
					}
				);

				if (!response.ok) {
					throw new Error('Unable to fetch arrival/departure data');
				}

				data = await response.json();
				now = Date.now();
				entry = withVisibleArrivals(data?.data?.entry, now);
				count = listed(entry).length;

				// Immediately commit the response for this stop so alerts, hero,
				// and stop info reflect the current stop, and previous stop arrivals
				// are cleared before widening.
				arrivalsAndDeparturesResponse = data;
				arrivalsAndDepartures = entry;
				lastUpdated = Date.now();
				serviceAlerts = filterActiveAlerts(data?.data?.references?.situations || []);

				const nextIncrement =
					allowAutoExtend && stop?.routeIds?.length > 0 && !entry?.scheduleRanOutOn
						? getAutoExtensionIncrement(currentMinutes)
						: null;

				if (count > 0 || nextIncrement === null) {
					if (!isExhaustedEmpty || count > 0) {
						minutesAfter = currentMinutes;
					}
					loadFailed = false;
					loadMoreFailed = false;
					if (count === 0 && currentMinutes >= getMaxAutoExtendMinutes()) {
						noMoreArrivals = true;
						noMoreArrivalsBoundary = 0;
					}
					break;
				}

				autoExtending = true;
				currentMinutes += nextIncrement;
			}

			if (isFirstLoad) {
				await tick();
				isFirstLoad = false;
			}
			// Clear a stale "no more arrivals" hint only when a refresh actually
			// surfaces an arrival further out than the window we'd exhausted — a
			// poll returning the same (or nearer) arrivals must leave the hint up.
			if (noMoreArrivals && furthestArrivalTime(arrivals) > noMoreArrivalsBoundary) {
				noMoreArrivals = false;
			}
			return count;
		} catch (err) {
			// @ts-expect-error Errors must be typechecked at runtime w/ `instanceof`
			if (err.name !== 'AbortError') {
				console.error('Error fetching arrivals:', err);
				now = Date.now();
				if (isLoadMore) loadMoreFailed = true;
				else loadFailed = true;
			}
			return null;
		} finally {
			// Only the most recent request should control the loading and autoExtending flags.
			if (abortController === controller) {
				loading = false;
				autoExtending = false;
			}
		}
	}

	let fetchGeneration = 0;
	let isDestroyed = false;

	/**
	 * @param {string} stopID
	 * @param {{ allowAutoExtend?: boolean, preserveWindow?: boolean, isLoadMore?: boolean }} [options]
	 */
	function resetDataFetchInterval(
		stopID,
		{ allowAutoExtend = false, preserveWindow = false, isLoadMore = false } = {}
	) {
		if (interval) {
			clearInterval(interval);
			interval = null;
		}

		const currentGen = ++fetchGeneration;
		const promise = loadData(stopID, { allowAutoExtend, preserveWindow, isLoadMore });

		// Once the fetch settles, schedule the 30s timer so subsequent polls
		// are timed from the completion of the request
		promise.finally(() => {
			if (!isDestroyed && currentGen === fetchGeneration && stop?.id === stopID) {
				if (interval) clearInterval(interval);
				interval = setInterval(() => {
					const shouldAutoExtend =
						!noMoreArrivals && !hasArrivals && (stop?.routeIds?.length ?? 0) > 0;
					loadData(stopID, { allowAutoExtend: shouldAutoExtend });
				}, 30000);
			}
		});

		return promise;
	}

	// Manual refresh for the toolbar button: fetch now and restart the poll timer.
	export function refresh() {
		if (stop?.id) resetDataFetchInterval(stop.id, { allowAutoExtend: true, preserveWindow: true });
	}

	// Widen the arrivals window and refetch. If the count doesn't grow, surface a
	// "no more arrivals found" hint (the server has nothing further to show).
	async function loadMoreArrivals() {
		const previousFurthest = furthestArrivalTime(arrivals);

		loadingMore = true;
		noMoreArrivals = false;
		// A retry asks again for the window that failed instead of widening past it.
		if (!loadMoreFailed) minutesAfter += MINUTES_AFTER_INCREMENT;
		loadMoreFailed = false;

		// Reset the poll timer so a background refresh doesn't abort this request
		// mid-flight (which would make us wrongly report "no more arrivals").
		const count = await resetDataFetchInterval(stop.id, {
			allowAutoExtend: false,
			preserveWindow: true,
			isLoadMore: true
		});

		loadingMore = false;
		if (loadMoreFailed) {
			// The error makes this area taller, which can push the retry out of view.
			await tick();
			loadMoreArea?.scrollIntoView?.({ block: 'nearest' });
		}
		// Only conclude "no more arrivals" from a request that actually completed.
		if (count !== null) {
			const newFurthest = furthestArrivalTime(arrivals);
			// Widening the window surfaced nothing further out → nothing more to show.
			noMoreArrivals = newFurthest <= previousFurthest;
			if (noMoreArrivals) noMoreArrivalsBoundary = newFurthest;
		}
		analytics.reportArrivalClicked('Loaded more arrivals', stop?.id);
	}

	// Derived so the effects below re-run when the id changes, not when the same
	// stop comes back as a new object (e.g. a favorite hydrated with its routeIds).
	let currentStopID = $derived(stop?.id);
	let hasRouteIds = $derived((stop?.routeIds?.length ?? 0) > 0);

	$effect(() => {
		const stopID = currentStopID;
		if (!stopID) return;

		// Only re-run when the stop changes; reset the window for the new stop.
		untrack(() => {
			minutesAfter = DEFAULT_MINUTES_AFTER;
			noMoreArrivals = false;
			noMoreArrivalsBoundary = 0;
			isFirstLoad = true;
			loadFailed = false;
			loadMoreFailed = false;
			if (arrivalsAndDepartures && arrivalsAndDepartures.stopId !== stopID) {
				arrivalsAndDepartures = null;
				arrivalsAndDeparturesResponse = null;
				lastUpdated = null;
				serviceAlerts = [];
			}
			autoExtending = shouldAutoExtendOnSeed(arrivalsAndDeparturesResponse, stop);
			if (interval != null) clearInterval(interval);
			resetDataFetchInterval(stopID, { allowAutoExtend: true });

			// StopPane is not remounted when the user selects a different stop
			// (see the {#key stop.id} around SurveyBanner below), so the survey
			// hero-question flow state must be reset per-stop here or it never
			// returns after the first submit/dismiss of the session.
			showHeroQuestion = true;
			heroAnswer = '';
			surveyModalOpen = false;
			surveyPublicIdentifier = null;
		});
	});

	// routeIds can show up after the stop is already open (a favorite saved before
	// they were kept gets loaded in the background). If that leaves us with an empty
	// window, start auto-extending now, keeping whatever window the rider already has.
	let previousRouteState = untrack(() => ({ stopID: currentStopID, hasRouteIds }));
	$effect(() => {
		const stopID = currentStopID;
		const nowHasRouteIds = hasRouteIds;
		untrack(() => {
			const gainedRouteIds =
				previousRouteState.stopID === stopID && !previousRouteState.hasRouteIds && nowHasRouteIds;
			previousRouteState = { stopID, hasRouteIds: nowHasRouteIds };
			if (!gainedRouteIds || !stopID) return;
			if (noMoreArrivals || hasArrivals) return;
			resetDataFetchInterval(stopID, { allowAutoExtend: true, preserveWindow: true });
		});
	});

	// Another route is another question: how far ahead to look, and whether there's any
	// more, starts over. Picking one from the list of all of them only narrows it, so
	// arrivals of its that are already listed stay.
	let previousRouteId = untrack(() => routeId);
	$effect(() => {
		if (routeId === previousRouteId) return;
		const narrowed = !previousRouteId;
		previousRouteId = routeId;
		untrack(() => {
			if (!narrowed || !hasArrivals) minutesAfter = DEFAULT_MINUTES_AFTER;
			noMoreArrivals = false;
			noMoreArrivalsBoundary = 0;
			loadMoreFailed = false;
			autoExtending = !hasArrivals && hasRouteIds && !scheduleRanOutOn;
			resetDataFetchInterval(currentStopID, { allowAutoExtend: true });
		});
	});

	onDestroy(() => {
		isDestroyed = true;
		if (interval) clearInterval(interval);
		// Abort any in-flight request so it can't mutate state after unmount.
		if (abortController) abortController.abort();
	});

	let routeShortNames = $derived(routeShortNamesForStop(arrivalsAndDeparturesResponse, stop));

	// references.routes carries the per-route color/textColor; the arrival objects
	// only carry routeId, so build a lookup to feed RouteBadge via ArrivalDeparture.
	let routeById = $derived(
		new Map((arrivalsAndDeparturesResponse?.data?.references?.routes ?? []).map((r) => [r.id, r]))
	);

	/** The key of the opened row, or '' when they're all closed. */
	let openKey = $state('');
	/** @type {HTMLElement | null} */
	let list = $state(null);
	const schedulePath = $derived(stopPagePath(stop.id, { page: 'schedule', routeId }));

	/** @param {string} key */
	function setOpenArrival(key) {
		if (key === openKey) return;
		openKey = key;
		tripSelected?.({ detail: arrivals.find((arrival) => makeKey(arrival) === key) ?? null });
		handleUpdateRouteMap?.({ detail: { show: Boolean(key) } });
	}

	/** @param {string} key */
	function handleRowToggled(key) {
		setOpenArrival(key);
		analytics.reportArrivalClicked('Clicked on arrival/departure', stop.id);
	}

	/**
	 * Opens the soonest arrival a vehicle is behind, for a rider who picked it on the map.
	 * @param {string} vehicleKey
	 */
	export async function openArrivalOf(vehicleKey) {
		const arrival = arrivals.find((candidate) => arrivalVehicleKey(candidate) === vehicleKey);
		if (!arrival) return;
		setOpenArrival(makeKey(arrival));
		await tick();
		list
			?.querySelector('[data-arrival-row][data-open]')
			?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
	}

	/** Closes the opened arrival. Returns whether there was one. */
	export function collapseArrival() {
		if (!openKey) return false;
		setOpenArrival('');
		return true;
	}

	// An opened arrival can leave the list, and its trip must leave the map with it.
	$effect(() => {
		if (openKey && !arrivals.some((arrival) => makeKey(arrival) === openKey)) {
			untrack(collapseArrival);
		}
	});

	/** The key of the row under the pointer. */
	let pointedKey = $state('');
	// Looked up, since a row that leaves the list never says that the pointer left it.
	const pointedArrival = $derived(arrivals.find((arrival) => makeKey(arrival) === pointedKey));

	$effect(() => {
		// Or the row would come back marked, wherever the pointer had gone since.
		if (pointedKey && !pointedArrival) pointedKey = '';
		onArrivalPoint?.(
			pointedArrival
				? { vehicleKey: arrivalVehicleKey(pointedArrival), routeId: pointedArrival.routeId }
				: null
		);
	});

	/** @type {SurveyAnswer} */
	let heroAnswer = '';
	let surveyModalOpen = $state(false);
	let surveyPublicIdentifier = $state(null);
	let showHeroQuestion = $state(true);

	function heroAnswerIsEmpty() {
		if (Array.isArray(heroAnswer)) return heroAnswer.length === 0;
		return !heroAnswer || heroAnswer.trim() === '';
	}

	async function handleSurveyButtonClick() {
		const survey = currentStopSurvey;
		if (!survey) return;

		let heroQuestion = survey.questions[0];
		remainingSurveyQuestions = survey.questions.slice(1);

		if (heroQuestion.content.type !== 'label' && heroAnswerIsEmpty()) {
			return;
		}

		/** @type {{ survey_id: StopSurvey['id'], user_identifier: ReturnType<typeof getUserId>, stop_identifier: Stop['id'], stop_latitude: Stop['lat'], stop_longitude: Stop['lon'], responses: SurveyAnswerResponse[] }} */
		let surveyResponse = {
			survey_id: survey.id,
			user_identifier: getUserId(),
			stop_identifier: stop.id,
			stop_latitude: stop.lat,
			stop_longitude: stop.lon,
			responses: []
		};

		surveyResponse.responses[0] = {
			question_id: heroQuestion.id,
			question_label: heroQuestion.content.label_text,
			question_type: heroQuestion.content.type,
			answer: heroAnswer
		};

		const submittedStopId = stop.id;
		let responseId;
		try {
			responseId = await submitHeroQuestion(surveyResponse);
		} catch (error) {
			// Rethrow so SurveyBanner can show a retry affordance. The banner
			// stays mounted because showHeroQuestion is untouched.
			console.error('Error submitting hero question:', error);
			throw error;
		}

		// The rider switched stops while this POST was pending: the hero answer
		// is recorded, but don't open this survey's follow-up on the new stop.
		if (stop.id !== submittedStopId) {
			markSurveyAnswered(survey.id);
			return;
		}

		surveyPublicIdentifier = responseId;
		// Only advance the flow once the hero answer is actually recorded.
		surveyModalOpen = remainingSurveyQuestions.length > 0;

		showHeroQuestion = false;
		markSurveyAnswered(survey.id);
	}

	function handleSkip() {
		skipSurvey(currentStopSurvey);
		showHeroQuestion = false;
	}

	// SurveyBanner resolves the answer (string, or string[] for checkboxes)
	// before reporting it, so this no longer digs into the DOM event.
	/** @param {SurveyAnswer} answer */
	function handleHeroQuestionChange(answer) {
		heroAnswer = answer;
	}

	$effect(() => {
		currentStopSurvey = $surveyStore;
	});
</script>

<div>
	{#if loadFailed}
		<!-- The words stay the same while loading: a screen reader reads the whole
			     alert again when they change, so on every poll. -->
		<div class="-mx-(--panel-padding) border-t border-border" role="alert">
			<PanelNote
				title={hasArrivals ? $t('arrivals.update_failed') : $t('arrivals.load_failed')}
				hint={hasArrivals ? staleHint : $t('arrivals.check_connection')}
			>
				<Button onclick={refresh} size="lg" variant="outline">
					{#if loading}
						<RefreshCw class="motion-safe:animate-spin" />
					{/if}
					{$t('search.retry')}
				</Button>
			</PanelNote>
		</div>
	{/if}
	{#if arrivalsAndDepartures}
		<!-- No space-y here: the survey banner and the arrivals list must sit
			     flush against each other. Spacing is applied per-child instead. -->
		<div>
			{#if showHeroCard}
				<div class="mb-4">
					<div class="relative flex flex-col gap-y-1 rounded-lg bg-brand-accent p-4">
						<h1 class="h1 mb-0 text-white">{stop.name}</h1>
						{#if stopNumber(stop)}
							<h2 class="h2 mb-0 text-white">
								{$t('stop')} #{stopNumber(stop)}
							</h2>
						{/if}
						{#if routeShortNames && routeShortNames.length > 0}
							<h2 class="h2 mb-0 text-white">
								{$t('routes')}: {routeShortNames.join(', ')}
							</h2>
						{/if}

						{#if tripSelected}
							<div class="mt-auto flex justify-end gap-2">
								<!-- FIXME: navigation path not built with resolve() -->
								<!-- eslint-disable svelte/no-navigation-without-resolve -->
								<a
									href={`/stops/${stop.id}`}
									class="inline-block rounded-lg border border-brand-accent bg-brand-accent px-3 py-1 text-sm font-medium text-white shadow-md transition duration-200 ease-in-out hover:bg-brand-accent-dark"
								>
									{$t('stop_details.view_details')}
								</a>
								<a
									href={`/stops/${stop.id}/schedule`}
									class="inline-block rounded-lg border border-brand-accent bg-brand-accent px-3 py-1 text-sm font-medium text-white shadow-md transition duration-200 ease-in-out hover:bg-brand-accent-dark"
								>
									{$t('schedule_for_stop.view_schedule')}
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							</div>
						{/if}
					</div>
				</div>
			{/if}

			{#if serviceAlerts?.length}
				<div class="-mx-(--panel-padding)">
					<ServiceAlerts {serviceAlerts} stopId={stop.id} routeIds={stop.routeIds ?? []} />
				</div>
			{/if}

			<div class="-mx-(--panel-padding)">
				<FeedProblems
					stopId={stop.id}
					routeIds={stop.routeIds ?? []}
					pickedRouteId={routeId}
					arrivals={arrivalsAndDepartures.arrivalsAndDepartures ?? []}
					updatedAt={autoExtending ? null : lastUpdated}
				/>
			</div>

			<OnDemandStopCard
				{stop}
				onSelectService={onOnDemandServiceSelect}
				bind:services={onDemandServices}
			/>

			{#if showHeroQuestion && currentStopSurvey}
				<!-- Keyed on the stop: StopBottomSheet is not remounted when the
					     user selects a different stop, so without this the previous
					     stop's expanded/answer state would carry over. -->
				{#key stop.id}
					<SurveyBanner
						onHeroQuestionChange={handleHeroQuestionChange}
						onSkip={handleSkip}
						onSubmit={handleSurveyButtonClick}
						stopSurvey={currentStopSurvey}
					/>
				{/key}
			{/if}
			<SurveyModal
				bind:open={surveyModalOpen}
				{stop}
				skipHeroQuestion={true}
				surveyPublicId={surveyPublicIdentifier}
			/>

			{#snippet loadMoreButton()}
				<div bind:this={loadMoreArea} class="-mx-(--panel-padding) scroll-mb-4">
					{#if loadMoreFailed}
						<p
							role="alert"
							class="flex items-center gap-1.5 px-(--panel-padding) pt-4 text-sm font-medium"
						>
							<CircleAlert class="size-4 shrink-0 text-destructive" aria-hidden="true" />
							{$t('arrivals.load_failed')}
						</p>
					{:else if noMoreArrivals && arrivals.length}
						<p class="px-(--panel-padding) pt-4 text-sm text-muted-foreground">
							{formatTimeWindowMessage(
								'no_more_arrivals_in_next_hours',
								'no_more_arrivals_in_next_minutes',
								minutesAfter
							)}
						</p>
					{/if}
					<Button
						variant="ghost"
						size="lg"
						onclick={loadMoreArrivals}
						disabled={loadingMore || autoExtending}
						class="h-13 w-full rounded-none font-semibold text-link"
					>
						{#if loadingMore || autoExtending}
							{$t('loading')}
						{:else if loadMoreFailed}
							{$t('search.retry')}
						{:else}
							{$t('load_more_arrivals')}
						{/if}
					</Button>
				</div>
			{/snippet}

			{#if arrivals.length === 0}
				{#if !loadMoreFailed && !autoExtending}
					<div class="-mx-(--panel-padding) border-y border-border">
						{#if isFlexOnlyStop}
							<PanelNote title={$t('ondemand.flex_only_empty_arrivals')} />
						{:else if scheduleRanOutOn}
							<PanelNote
								title={$t('arrivals.schedule_ran_out', {
									values: {
										date: formatPastDay(scheduleRanOutOn, {
											locale: $locale,
											now,
											timeZone: region.timezone
										})
									}
								})}
								hint={noMoreArrivals
									? formatTimeWindowMessage(
											'no_arrivals_found_in_next_hours',
											'no_arrivals_found_in_next_minutes',
											minutesAfter
										)
									: undefined}
							/>
						{:else}
							<PanelNote
								title={formatTimeWindowMessage(
									'no_arrivals_found_in_next_hours',
									'no_arrivals_found_in_next_minutes',
									minutesAfter
								)}
								hint={$t('arrivals.check_schedule')}
							>
								<Button href={schedulePath} size="lg" variant="outline">
									{$t('schedule_for_stop.view_schedule')}
								</Button>
							</PanelNote>
						{/if}
					</div>
				{/if}
				{@render loadMoreButton()}
			{:else}
				{#if mapRouteCount}
					<p
						class="-mx-(--panel-padding) border-t border-border px-(--panel-padding) py-3 text-sm text-muted-foreground"
					>
						{$t('arrivals.map_route_limit', { values: mapRouteCount })}
					</p>
				{/if}
				{#key arrivalsAndDepartures.stopId}
					<Accordion.Root
						type="single"
						class="-mx-(--panel-padding) w-auto border-b border-border"
						bind:ref={list}
						bind:value={() => openKey, handleRowToggled}
						onpointerleave={() => (pointedKey = '')}
					>
						{#each arrivals as arrival (makeKey(arrival))}
							{@const key = makeKey(arrival)}
							{@const isPointed =
								key === pointedKey ||
								arrival.routeId === pointedRouteId ||
								arrivalVehicleKey(arrival) === pointedVehicleKey}
							{@const route = routeById.get(arrival.routeId)}
							{@const colors = routeColors?.get(arrival.routeId)}
							<div
								in:fade={{ duration: isFirstLoad ? 0 : 300 }}
								out:fade={{ duration: 200 }}
								role="presentation"
								class="scroll-my-2 border-t border-border transition-colors data-pointed:bg-accent data-open:bg-accent"
								data-arrival-row
								data-open={key === openKey ? '' : undefined}
								data-pointed={isPointed ? '' : undefined}
								onpointerenter={({ pointerType }) => {
									// A tap would leave the row marked after the finger lifts.
									if (pointerType !== 'touch') pointedKey = key;
								}}
							>
								<Accordion.Item value={key} class="border-none">
									<Accordion.Trigger variant="row">
										<ArrivalDeparture
											arrivalDeparture={arrival}
											{now}
											{route}
											lineColor={drawnRouteIds?.has(arrival.routeId) ? colors?.line : null}
											stale={loadFailed}
										/>
									</Accordion.Trigger>
									<Accordion.Content class="px-(--panel-padding) pt-0.5 pb-4.5">
										<!-- Closed content stays mounted, and each of these polls. The fade keeps
											     this one until the row has closed. -->
										{#if key === openKey}
											<div out:fade={{ duration: 200 }}>
												<TripDetailsPane
													{stop}
													tripId={arrival.tripId}
													serviceDate={arrival.serviceDate}
													vehicleId={arrival.vehicleId}
													stopSequence={arrival.stopSequence}
													riderTimes={arrival.tripStatus?.status === 'CANCELED'
														? null
														: getArrivalTimes(arrival, now)}
													stale={loadFailed}
													routeType={route?.type}
													color={colors?.line ?? (route?.color ? `#${route.color}` : undefined)}
												/>
											</div>
										{/if}
									</Accordion.Content>
								</Accordion.Item>
							</div>
						{/each}
					</Accordion.Root>
				{/key}
				{@render loadMoreButton()}
			{/if}
		</div>
	{:else if !loadFailed}
		<!-- Only the first time: a refresh keeps the arrivals it has. -->
		<div class="-mx-(--panel-padding)"><SkeletonRows count={4} /></div>
	{/if}
	<DataCredits class="-mx-(--panel-padding)" />
</div>
