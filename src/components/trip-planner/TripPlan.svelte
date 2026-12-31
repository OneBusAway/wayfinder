<!-- eslint-disable svelte/block-lang -->
<script>
	import { debounce } from '$lib/utils';
	import { onMount, onDestroy, tick, untrack } from 'svelte';
	import { Button } from '$components/ui/button/';
	import TripPlanSearchField from './TripPlanSearchField.svelte';
	import TripOptionsView from './TripOptionsView.svelte';
	import { browser } from '$app/environment';
	import { locale, t } from 'svelte-i18n';
	import { ArrowDownUp, LoaderCircle } from '@lucide/svelte';
	import {
		tripOptions,
		formatWalkDistance,
		effectiveDistanceUnit,
		DEFAULT_WALK_DISTANCE_METERS
	} from '$stores/tripOptionsStore';
	import { formatDepartureDisplay, msToPlainDateTime } from '$lib/dateTimeFormat';
	import { useCurrentRegion, withRegion } from '$lib/pocket/currentRegion.svelte';
	import { createRequestFromTripOptions, buildOTPParams, validateCoordinates } from '$lib/otp';
	import { swapTripLocations, clearTripPlanPins } from '$lib/tripPlanUtils';
	import { recentTrips } from '$stores/recentTripsStore';
	import { pinnedTrips, isMatch } from '$stores/pinnedTripsStore';
	import RecentTripsList from './RecentTripsList.svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/stores';
	import { applyTripParams, clearTripUrl } from '$lib/urlState';
	import { isPastDateTimeInput } from '$lib/dateTimeInput';

	const region = useCurrentRegion();
	const regionTz = $derived(region.timezone);

	/**
	 * @typedef {Object} Props
	 * @property {(tripPlanData: { data: import('$lib/types').TripPlanResponse }) => void} handleTripPlan
	 * @property {any} mapProvider
	 * @property {() => void} clearTripItineraries
	 * @property {boolean} [tripPlanAttempted]
	 * @property {boolean} [isShowingOptions] - The trip options are open in the form's place.
	 * @property {import('svelte').Snippet<[string, string | undefined]>} [results] - What the plan came
	 *   to, given the rider's name for the destination and the day they searched for (YYYY-MM-DD).
	 */
	/**
	 * @type {Props}
	 */
	let {
		handleTripPlan,
		mapProvider,
		clearTripItineraries,
		tripPlanAttempted,
		isShowingOptions = $bindable(false),
		results
	} = $props();

	let fromPlace = $state('');
	let toPlace = $state('');
	let fromQuery = $state('');
	let toQuery = $state('');
	let fromResults = $state([]);
	let toResults = $state([]);
	let selectedFrom = $state(null);
	let selectedTo = $state(null);
	let isLoadingFrom = $state(false);
	let isLoadingTo = $state(false);
	let isLookupPendingFrom = $state(false);
	let isLookupPendingTo = $state(false);
	let fromResultsDismissed = $state(false);
	let toResultsDismissed = $state(false);
	let fromNoResults = $state(false);
	let toNoResults = $state(false);

	// Separate from isLoading*: those track autocomplete, while these track the
	// geocode after a suggestion is picked, during which selectedFrom/selectedTo
	// still hold the previous coordinates.
	let isGeocodingFrom = $state(false);
	let isGeocodingTo = $state(false);
	let isGeocoding = $derived(isGeocodingFrom || isGeocodingTo);
	let fromLocationError = $state('');
	let toLocationError = $state('');

	// The field was typed in without picking a new location. Plan waits for a pick
	// so the fields always show the locations being planned.
	let isFromEdited = $derived(fromQuery !== fromPlace);
	let isToEdited = $derived(toQuery !== toPlace);

	// A shared link's wheelchair, optimize and walking distance options, kept for its
	// trip only and never saved.
	let linkOptions = $state(null);
	let wheelchair = $derived($tripOptions.wheelchair || !!linkOptions?.wheelchair);
	let optimize = $derived(linkOptions?.optimize ?? $tripOptions.optimize);
	let maxWalkDistance = $derived(linkOptions?.maxWalkDistance ?? $tripOptions.maxWalkDistance);

	// The options that aren't as they usually are, or that a link has in place of the rider's.
	const changedOptions = $derived(
		[
			$tripOptions.departureType !== 'now' && formatDepartureDisplay($tripOptions, $t, regionTz),
			wheelchair && $t('trip-planner.wheelchair'),
			optimize === 'fewestTransfers'
				? $t('trip-planner.fewest_transfers')
				: optimize !== $tripOptions.optimize && $t('trip-planner.fastest_trip'),
			(maxWalkDistance !== DEFAULT_WALK_DISTANCE_METERS ||
				maxWalkDistance !== $tripOptions.maxWalkDistance) &&
				formatWalkDistance(maxWalkDistance, $effectiveDistanceUnit, $t, $locale)
		].filter(Boolean)
	);

	// Both ends list their matches in the same place, so only the end the rider is
	// in shows its own. The other keeps its matches, and its lookup, for their return.
	/** @type {'from' | 'to'} */
	let activeField = $state('from');

	// Everything under the two places makes room for the matches while one is typed.
	const isFinding = $derived(
		activeField === 'from'
			? isLookupPendingFrom || isLoadingFrom || fromResults.length > 0
			: isLookupPendingTo || isLoadingTo || toResults.length > 0
	);

	let fromMarker;
	let toMarker;
	let loading = $state(false);

	// What the trips on show were searched for, as the options can change before the next
	// search. Without a date it's the day of the search where the trip starts, and the
	// region only moves there once the trips are in.
	/** @type {{ date: string | null, at: number } | null} */
	let searched = $state.raw(null);
	const searchDate = $derived(
		searched
			? searched.date || msToPlainDateTime(searched.at, regionTz).toPlainDate().toString()
			: undefined
	);

	const canPlan = $derived(
		!!selectedFrom && !!selectedTo && !isFromEdited && !isToEdited && !isGeocoding && !loading
	);

	let fromRequestId = 0;
	let toRequestId = 0;
	let planRequestId = 0;
	let fromAutocompleteRequestId = 0;
	let toAutocompleteRequestId = 0;
	let deferredReplanPending = false;

	async function fetchAutocompleteResults(query) {
		const response = await fetch(
			withRegion(`/api/oba/place-suggestions?query=${encodeURIComponent(query)}`)
		);

		if (!response.ok) {
			throw new Error('Error fetching location results');
		}
		const data = await response.json();

		return data.suggestions;
	}

	function invalidateAutocompleteRequest(isFrom) {
		if (isFrom) {
			return ++fromAutocompleteRequestId;
		}

		return ++toAutocompleteRequestId;
	}

	function isCurrentAutocompleteRequest(isFrom, requestId) {
		return isFrom ? requestId === fromAutocompleteRequestId : requestId === toAutocompleteRequestId;
	}

	async function fetchLocationResults(query, isFrom, requestId) {
		if (!isCurrentAutocompleteRequest(isFrom, requestId)) return;

		if (isFrom) {
			isLoadingFrom = true;
		} else {
			isLoadingTo = true;
		}

		try {
			const results = await fetchAutocompleteResults(query);

			if (!isCurrentAutocompleteRequest(isFrom, requestId)) return;

			if (isFrom) {
				fromResults = results;
				fromNoResults = results.length === 0;
				isLookupPendingFrom = false;
			} else {
				toResults = results;
				toNoResults = results.length === 0;
				isLookupPendingTo = false;
			}
		} catch (error) {
			if (isCurrentAutocompleteRequest(isFrom, requestId)) {
				console.error('Error fetching location results:', error);
				// The suggestions still held are for the earlier text.
				if (isFrom) {
					fromResults = [];
					fromLocationError = $t('notifications.search_failed');
				} else {
					toResults = [];
					toLocationError = $t('notifications.search_failed');
				}
			}
		} finally {
			if (isCurrentAutocompleteRequest(isFrom, requestId)) {
				if (isFrom) {
					isLookupPendingFrom = false;
				} else {
					isLookupPendingTo = false;
				}
				if (isFrom) {
					isLoadingFrom = false;
				} else {
					isLoadingTo = false;
				}
			}
		}
	}

	// Each field needs its own timer so typing in one cannot discard a queued
	// lookup for the other after that field's request token has advanced.
	const fetchFromLocationResults = debounce(
		(query, requestId) => fetchLocationResults(query, true, requestId),
		500
	);
	const fetchToLocationResults = debounce(
		(query, requestId) => fetchLocationResults(query, false, requestId),
		500
	);

	async function geocodeLocation(locationName) {
		const response = await fetch(
			withRegion(`/api/oba/geocode-location?query=${encodeURIComponent(locationName)}`)
		);

		if (!response.ok) {
			throw new Error("Couldn't geocode location");
		}

		const geocodeLocationData = await response.json();

		return geocodeLocationData;
	}

	async function handleSearchInput(query, isFrom) {
		// Erasing every character is the same as the clear button.
		if (query === '') {
			clearInput(isFrom);
			return;
		}

		// Typing only searches. The current route stays until a suggestion is picked.
		if (isFrom) {
			fromLocationError = '';
			fromRequestId++;
			isGeocodingFrom = false;
		} else {
			toLocationError = '';
			toRequestId++;
			isGeocodingTo = false;
		}
		const requestId = invalidateAutocompleteRequest(isFrom);
		if (isFrom) {
			isLookupPendingFrom = true;
			fromResultsDismissed = false;
			fromNoResults = false;
		} else {
			isLookupPendingTo = true;
			toResultsDismissed = false;
			toNoResults = false;
		}
		if (query.trim() === '') {
			if (isFrom) {
				fromResults = [];
				isLoadingFrom = false;
				isLookupPendingFrom = false;
			} else {
				toResults = [];
				isLoadingTo = false;
				isLookupPendingTo = false;
			}
			return;
		}
		const fetchResults = isFrom ? fetchFromLocationResults : fetchToLocationResults;
		fetchResults(query, requestId);
	}

	// Suggestions are for the region they were looked up in: look again in the new one.
	let suggestedRegionId = region.id;
	$effect(() => {
		if (region.id === suggestedRegionId) return;
		suggestedRegionId = region.id;
		untrack(() => {
			if (isLookupPendingFrom || fromResults.length > 0) handleSearchInput(fromQuery, true);
			if (isLookupPendingTo || toResults.length > 0) handleSearchInput(toQuery, false);
		});
	});

	// Re-plan only a trip the rider already asked for. A plan still in flight is
	// for the replaced location, so it is replaced too. While the other field has
	// text that was not picked, wait for that pick (as Plan does) and drop the
	// stale plan instead.
	function replanAfterLocationChange() {
		if (!tripPlanAttempted && !loading && !deferredReplanPending) return;
		if (isFromEdited || isToEdited) {
			planRequestId++;
			loading = false;
			clearTripItineraries();
			clearTripUrl();
			deferredReplanPending = true;
			return;
		}
		planTrip();
	}

	async function selectLocation(suggestion, isFrom) {
		const wasLoading = loading;
		invalidateAutocompleteRequest(isFrom);
		planRequestId++;
		loading = false;
		if (wasLoading) {
			deferredReplanPending = true;
		}
		const currentRequestId = isFrom ? ++fromRequestId : ++toRequestId;

		if (isFrom) {
			isLookupPendingFrom = false;
			fromResultsDismissed = false;
			fromNoResults = false;
			fromResults = [];
			isGeocodingFrom = true;
			fromLocationError = '';
		} else {
			isLookupPendingTo = false;
			toResultsDismissed = false;
			toNoResults = false;
			toResults = [];
			isGeocodingTo = true;
			toLocationError = '';
		}

		try {
			const location =
				suggestion.location ?? (await geocodeLocation(suggestion.name)).location.geometry.location;

			const isStale = isFrom
				? currentRequestId !== fromRequestId
				: currentRequestId !== toRequestId;

			if (isStale) {
				return;
			}

			if (isFrom) {
				if (fromMarker) {
					mapProvider.removePinMarker(fromMarker);
				}
				selectedFrom = location;
				linkOptions = null;
				fromMarker = mapProvider.addPinMarker(selectedFrom, $t('trip-planner.from'));
				fromPlace = fromQuery = suggestion.name;
			} else {
				if (toMarker) {
					mapProvider.removePinMarker(toMarker);
				}
				selectedTo = location;
				linkOptions = null;
				toMarker = mapProvider.addPinMarker(selectedTo, $t('trip-planner.to'));
				toPlace = toQuery = suggestion.name;
			}

			replanAfterLocationChange();
		} catch (error) {
			console.error('Error selecting location:', error);
			const isStale = isFrom
				? currentRequestId !== fromRequestId
				: currentRequestId !== toRequestId;
			if (!isStale) {
				if (isFrom) {
					fromLocationError = $t('trip-planner.location_selection_failed');
				} else {
					toLocationError = $t('trip-planner.location_selection_failed');
				}
			}
		} finally {
			if (isFrom && currentRequestId === fromRequestId) {
				isGeocodingFrom = false;
			} else if (!isFrom && currentRequestId === toRequestId) {
				isGeocodingTo = false;
			}
		}
	}

	function clearInput(isFrom) {
		invalidateAutocompleteRequest(isFrom);
		// A plan in flight is for the trip being cleared, so drop its result.
		planRequestId++;
		loading = false;
		deferredReplanPending = false;
		linkOptions = null;
		if (isFrom) {
			isLookupPendingFrom = false;
			fromResultsDismissed = false;
			fromNoResults = false;
			fromRequestId++;
			isGeocodingFrom = false;
			fromPlace = fromQuery = '';
			fromResults = [];
			isLoadingFrom = false;
			fromLocationError = '';
			selectedFrom = null;
			if (fromMarker) {
				mapProvider.removePinMarker(fromMarker);
				fromMarker = null;
			}
		} else {
			isLookupPendingTo = false;
			toResultsDismissed = false;
			toNoResults = false;
			toRequestId++;
			isGeocodingTo = false;
			toPlace = toQuery = '';
			toResults = [];
			isLoadingTo = false;
			toLocationError = '';
			selectedTo = null;
			if (toMarker) {
				mapProvider.removePinMarker(toMarker);
				toMarker = null;
			}
		}
		clearTripItineraries();
		clearTripUrl();
	}

	function dismissSearchResults(isFrom) {
		invalidateAutocompleteRequest(isFrom);
		if (isFrom) {
			fromResultsDismissed = fromResults.length > 0;
			isLookupPendingFrom = false;
			fromResults = [];
			isLoadingFrom = false;
		} else {
			toResultsDismissed = toResults.length > 0;
			isLookupPendingTo = false;
			toResults = [];
			isLoadingTo = false;
		}
	}

	// A pending geocode or autocomplete would land in the field it was started for
	// after the rider has replaced that field's location, so drop it.
	function cancelPendingLookups() {
		dismissSearchResults(true);
		dismissSearchResults(false);
		fromRequestId++;
		toRequestId++;
		isGeocodingFrom = false;
		isGeocodingTo = false;
		deferredReplanPending = false;
	}

	function swapLocations() {
		const wasDeferredReplanPending = deferredReplanPending;
		cancelPendingLookups();
		deferredReplanPending = wasDeferredReplanPending;

		const result = swapTripLocations({
			fromPlace,
			toPlace,
			selectedFrom,
			selectedTo,
			fromMarker,
			toMarker,
			mapProvider,
			t: $t
		});

		// Text typed but not picked is dropped, so each field shows its location.
		fromPlace = fromQuery = result.fromPlace;
		toPlace = toQuery = result.toPlace;
		selectedFrom = result.selectedFrom;
		selectedTo = result.selectedTo;
		linkOptions = null;
		fromMarker = result.fromMarker;
		toMarker = result.toMarker;
		fromLocationError = '';
		toLocationError = '';

		replanAfterLocationChange();
	}

	// Always resolves to an OTP-response-shaped object ({ plan } or { error }),
	// never null. A shared link recipient has no context to recover from a
	// silent failure, so every failure path here (bad coordinates, network
	// error, non-2xx response) is surfaced as an { error } result instead of
	// being swallowed — the caller can then always call handleTripPlan and let
	// the itinerary modal show a message rather than leaving a blank screen.
	async function fetchTripPlan(from, to, options) {
		const fromValidation = validateCoordinates(from);
		const toValidation = validateCoordinates(to);

		if (!fromValidation.valid || !toValidation.valid) {
			const message = fromValidation.error || toValidation.error;
			console.error('Invalid coordinates:', message);
			return { error: { id: 'INVALID_COORDINATES', msg: $t('trip-planner.request_failed') } };
		}

		try {
			const request = createRequestFromTripOptions(from, to, options);
			const params = buildOTPParams(request);

			const url = `/api/otp/plan?${params}`;
			const response = await fetch(url);

			if (!response.ok) {
				// The server marks a refusal that says why in words for riders
				// ("These two places aren't in the same transit region."). Any
				// other message isn't shown.
				const body = await response.json().catch(() => null);
				if (body?.code === 'REQUEST_REFUSED') {
					return { error: { id: body.code, msg: body.message } };
				}
				throw new Error(`Error planning trip: ${response.statusText}`);
			}

			/** @type {import('$lib/types').TripPlanResponse} */
			const data = await response.json();

			return data;
		} catch (error) {
			console.error(error.message);
			return { error: { id: 'REQUEST_FAILED', msg: $t('trip-planner.request_failed') } };
		}
	}

	// Reflect the planned trip in the URL so it can be copied and shared. Uses
	// replaceState to keep the shareable link current without stacking history.
	// Guarded: replaceState throws if called before SvelteKit's router has
	// initialized, and failing to update the shareable link should never break
	// the actual trip the user just planned. The options are the ones the plan was
	// requested with, which can differ from $tripOptions if they changed meanwhile.
	function syncTripUrl(options) {
		if (!browser || !selectedFrom || !selectedTo) return;
		try {
			const base = window?.location?.href || $page.url;
			const url = new URL(base);
			const { departureType, departureTime, departureDate, wheelchair, optimize, maxWalkDistance } =
				options;
			applyTripParams(url, {
				selectedFrom,
				selectedTo,
				fromPlace,
				toPlace,
				options: {
					departureType,
					departureTime,
					departureDate,
					wheelchair,
					optimize,
					maxWalkDistance
				}
			});
			// using `resolve` would drop trip params
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			replaceState(url, {});
		} catch (e) {
			console.warn('Failed to update shareable trip URL:', e);
		}
	}

	async function planTrip() {
		if (!selectedFrom || !selectedTo) {
			return;
		}

		deferredReplanPending = false;
		// Swap and recent-trip selection can start a plan while another is still in
		// flight, and responses may arrive out of order.
		const requestId = ++planRequestId;
		// The link must describe this request, even if the options change before it returns.
		const options = { ...$tripOptions, wheelchair, optimize, maxWalkDistance };
		const search = {
			date: options.departureType === 'now' ? null : options.departureDate,
			at: Temporal.Now.instant().epochMilliseconds
		};
		loading = true;
		// A region picked from the list is newer than this trip, which would take
		// the rider back.
		const dropPlan = () => {
			planRequestId++;
			loading = false;
		};
		window.addEventListener('regionChosen', dropPlan);
		try {
			mapProvider.clearAllPolylines();

			if (fromMarker) {
				mapProvider.removePinMarker(fromMarker);
			}
			if (toMarker) {
				mapProvider.removePinMarker(toMarker);
			}

			fromMarker = mapProvider.addPinMarker(selectedFrom, $t('trip-planner.from'));
			toMarker = mapProvider.addPinMarker(selectedTo, $t('trip-planner.to'));

			// fetchTripPlan always resolves (never null/throws), so the itinerary
			// modal opens either with results or a visible error — a shared-link
			// recipient never lands on a blank, dead-end map.
			const data = await fetchTripPlan(selectedFrom, selectedTo, options);
			if (requestId !== planRequestId) return;
			searched = search;
			handleTripPlan({ data });

			if (!data.error) {
				syncTripUrl(options);

				try {
					if (
						!$pinnedTrips.some((pt) =>
							isMatch(pt, { fromCoords: selectedFrom, toCoords: selectedTo })
						)
					) {
						recentTrips.addTrip({
							fromPlace,
							toPlace,
							selectedFrom,
							selectedTo
						});
					}
				} catch (e) {
					console.warn('Failed to save trip to recent history:', e);
				}
			}
		} catch (error) {
			console.error('Unexpected error while planning trip:', error);
		} finally {
			window.removeEventListener('regionChosen', dropPlan);
			if (requestId === planRequestId) {
				loading = false;
			}
		}
	}

	function handleSubmit(event) {
		event.preventDefault();
		if (!canPlan) return;
		planTrip();
	}

	let tabSwitchedHandler;
	let setTripPlanLocationHandler;
	let tripPlanModalClosedHandler;

	// Remove the From/To pins when the itineraries modal closes, but keep the form inputs so the user can tweak options and re-plan in one click. The pins are recreated by planTrip() on the next search.
	function handleTripPlanModalClosed() {
		// This stays mounted while the panel leaves. A trip still being planned would
		// bring the planner back.
		planRequestId++;
		loading = false;
		const result = clearTripPlanPins({ fromMarker, toMarker, mapProvider });
		fromMarker = result.fromMarker;
		toMarker = result.toMarker;
	}

	function handleSetTripPlanLocation(e) {
		const { type, lat, lng, name } = e.detail;
		const coords = { lat, lng };
		const label = name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

		// A lookup in flight is for the location being replaced, so drop it.
		dismissSearchResults(type === 'from');
		linkOptions = null;

		if (type === 'from') {
			fromRequestId++;
			isGeocodingFrom = false;
			if (fromMarker) {
				mapProvider.removePinMarker(fromMarker);
			}
			selectedFrom = coords;
			fromPlace = fromQuery = label;
			fromMarker = mapProvider.addPinMarker(coords, $t('trip-planner.from'));
			fromLocationError = '';
		} else if (type === 'to') {
			toRequestId++;
			isGeocodingTo = false;
			if (toMarker) {
				mapProvider.removePinMarker(toMarker);
			}
			selectedTo = coords;
			toPlace = toQuery = label;
			toMarker = mapProvider.addPinMarker(coords, $t('trip-planner.to'));
			toLocationError = '';
		}

		replanAfterLocationChange();
	}

	// Restore a shared trip from the URL: hydrate the form, drop the pins, and run
	// the search so the recipient lands on the same itinerary. Wrapped in
	// try/catch: this runs from a window event with no caller to report to, so a
	// malformed detail payload must not become an unhandled rejection — planTrip
	// itself already can't throw, but this also guards the destructuring above it.
	// The link's departure is set for the session, or reset to "Leave now" when it is
	// missing or has passed. Its wheelchair, optimize and walking distance options are
	// kept for this trip only, so they never reach the recipient's later trips or
	// saved options.
	async function handleLoadSharedTrip(e) {
		try {
			const { selectedFrom: from, selectedTo: to, fromPlace: fp, toPlace: tp, options } = e.detail;
			cancelPendingLookups();
			if (
				options?.departureType &&
				!isPastDateTimeInput(options.departureDate, options.departureTime, regionTz)
			) {
				tripOptions.setSession('departureType', options.departureType);
				tripOptions.setSession('departureTime', options.departureTime ?? null);
				tripOptions.setSession('departureDate', options.departureDate ?? null);
			} else {
				tripOptions.resetSession();
			}
			fromPlace = fromQuery = fp;
			toPlace = toQuery = tp;
			selectedFrom = from;
			selectedTo = to;
			linkOptions = options ?? null;
			fromLocationError = '';
			toLocationError = '';
			await planTrip();
		} catch (error) {
			console.error('Failed to restore shared trip:', error);
		}
	}

	// A shared link had a "from"/"to" param present but it didn't parse (broken,
	// truncated, out of range). Surface that in the same itinerary modal used for
	// every other trip-planning failure rather than leaving a silent blank map.
	function handleInvalidSharedTrip() {
		handleTripPlan({
			data: { error: { id: 'INVALID_SHARED_LINK', msg: $t('trip-planner.invalid_shared_link') } }
		});
	}

	let optionsButton = $state(null);
	let wasShowingOptions = false;
	$effect(() => {
		if (wasShowingOptions && !isShowingOptions) tick().then(() => optionsButton?.focus());
		wasShowingOptions = isShowingOptions;
	});

	let loadSharedTripHandler;
	let invalidSharedTripHandler;

	onMount(() => {
		if (browser) {
			tabSwitchedHandler = () => {
				clearInput(true);
				clearInput(false);
			};
			setTripPlanLocationHandler = handleSetTripPlanLocation;
			tripPlanModalClosedHandler = handleTripPlanModalClosed;
			loadSharedTripHandler = handleLoadSharedTrip;
			invalidSharedTripHandler = handleInvalidSharedTrip;
			window.addEventListener('tabSwitched', tabSwitchedHandler);
			window.addEventListener('setTripPlanLocation', setTripPlanLocationHandler);
			window.addEventListener('tripPlanModalClosed', tripPlanModalClosedHandler);
			window.addEventListener('loadSharedTrip', loadSharedTripHandler);
			window.addEventListener('invalidSharedTrip', invalidSharedTripHandler);
		}
	});

	onDestroy(() => {
		// A trip still being planned would bring the planner back without its form, or
		// take the URL from whatever is open now.
		planRequestId++;
		fetchFromLocationResults.cancel();
		fetchToLocationResults.cancel();
		// Safety when the plan tab unmounts before tabSwitched runs.
		if (mapProvider && (fromMarker || toMarker)) {
			const result = clearTripPlanPins({ fromMarker, toMarker, mapProvider });
			fromMarker = result.fromMarker;
			toMarker = result.toMarker;
		}
		if (browser) {
			if (tabSwitchedHandler) {
				window.removeEventListener('tabSwitched', tabSwitchedHandler);
			}
			if (setTripPlanLocationHandler) {
				window.removeEventListener('setTripPlanLocation', setTripPlanLocationHandler);
			}
			if (tripPlanModalClosedHandler) {
				window.removeEventListener('tripPlanModalClosed', tripPlanModalClosedHandler);
			}
			if (loadSharedTripHandler) {
				window.removeEventListener('loadSharedTrip', loadSharedTripHandler);
			}
			if (invalidSharedTripHandler) {
				window.removeEventListener('invalidSharedTrip', invalidSharedTripHandler);
			}
		}
	});

	function handleRecentTripSelect(trip) {
		cancelPendingLookups();
		fromPlace = fromQuery = trip.fromPlace;
		toPlace = toQuery = trip.toPlace;
		selectedFrom = trip.fromCoords;
		selectedTo = trip.toCoords;
		linkOptions = null;
		fromLocationError = '';
		toLocationError = '';

		// Auto-run the search
		planTrip();
	}
</script>

{#snippet note(error, isUnpicked, isDismissed, hasNoResults)}
	{#if error}
		<p role="alert" class="mt-2 text-sm text-destructive">{error}</p>
	{:else if isUnpicked && isDismissed}
		<p class="mt-2 text-sm text-muted-foreground">
			{$t('trip-planner.select_location_from_results')}
		</p>
	{:else if isUnpicked && hasNoResults}
		<p class="mt-2 text-sm text-muted-foreground">{$t('trip-planner.no_matches')}</p>
	{/if}
{/snippet}

{#if isShowingOptions}
	<TripOptionsView bind:linkOptions />
{/if}

<div hidden={isShowingOptions}>
	<form onsubmit={handleSubmit}>
		<div class="relative flex items-center rounded-xl bg-muted">
			<div class="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3">
				<TripPlanSearchField
					label={$t('trip-planner.from')}
					inputId="from-location-input"
					isLoading={activeField === 'from' && isLoadingFrom}
					isPending={isLookupPendingFrom}
					results={activeField === 'from' ? fromResults : []}
					bind:value={fromQuery}
					onFocus={() => (activeField = 'from')}
					onInput={(query) => {
						activeField = 'from';
						handleSearchInput(query, true);
					}}
					onClear={() => clearInput(true)}
					onSelect={(location) => selectLocation(location, true)}
					onDismiss={() => dismissSearchResults(true)}
				/>
				<div class="col-span-full ms-9 border-t border-border"></div>
				<TripPlanSearchField
					label={$t('trip-planner.to')}
					inputId="to-location-input"
					isDestination
					isLoading={activeField === 'to' && isLoadingTo}
					isPending={isLookupPendingTo}
					results={activeField === 'to' ? toResults : []}
					bind:value={toQuery}
					onFocus={() => (activeField = 'to')}
					onInput={(query) => {
						activeField = 'to';
						handleSearchInput(query, false);
					}}
					onClear={() => clearInput(false)}
					onSelect={(location) => selectLocation(location, false)}
					onDismiss={() => dismissSearchResults(false)}
				/>
			</div>
			<Button
				aria-label={$t('trip-planner.swap_locations')}
				disabled={!fromPlace && !toPlace}
				onclick={swapLocations}
				size="icon-lg"
				variant="ghost"
			>
				<ArrowDownUp class="size-4.5" />
			</Button>
		</div>
		<!-- The matches hang over these. -->
		<div hidden={isFinding}>
			{@render note(
				fromLocationError,
				isFromEdited && !isLookupPendingFrom && !isLoadingFrom && !isGeocodingFrom,
				fromResultsDismissed || (activeField !== 'from' && fromResults.length > 0),
				fromNoResults
			)}
			{@render note(
				toLocationError,
				isToEdited && !isLookupPendingTo && !isLoadingTo && !isGeocodingTo,
				toResultsDismissed || (activeField !== 'to' && toResults.length > 0),
				toNoResults
			)}
		</div>

		<div hidden={isFinding}>
			{#if changedOptions.length > 0}
				<ul class="mt-3 flex flex-wrap gap-1.5 text-[13px] font-medium">
					{#each changedOptions as option (option)}
						<li class="rounded-full bg-muted px-2.5 py-1">{option}</li>
					{/each}
				</ul>
			{/if}
			<div class="mt-3 flex gap-2 pb-4">
				<Button
					bind:ref={optionsButton}
					class="h-11 px-3.5 text-[15px] font-semibold"
					onclick={() => (isShowingOptions = true)}
					variant="outline"
				>
					{$t('trip-planner.options')}
				</Button>
				<Button
					class="h-auto min-h-11 min-w-0 flex-1 px-3 text-[15px] font-semibold whitespace-normal"
					disabled={!canPlan}
					type="submit"
				>
					{#if loading}
						<LoaderCircle class="size-4 animate-spin" />
						{$t('trip-planner.planning')}…
					{:else}
						{$t('trip-planner.plan_your_trip')}
					{/if}
				</Button>
			</div>
		</div>
	</form>

	<div hidden={isFinding}>
		{@render results?.(toPlace, searchDate)}
		<RecentTripsList onSelect={handleRecentTripSelect} />
	</div>
</div>
