<!-- eslint-disable svelte/block-lang -->
<script>
	import StopPane from '$components/stops/StopPane.svelte';
	import StopPageHeader from '$components/stops/StopPageHeader.svelte';
	import StandalonePage from '$components/StandalonePage.svelte';
	import '$lib/i18n.js';
	import { t, isLoading } from 'svelte-i18n';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import { loadSurveys } from '$lib/Surveys/surveyUtils.js';
	import { getUserId } from '$lib/utils/user.js';
	import analytics from '$lib/Insights';
	import { analyticsDistanceToStop } from '$lib/Insights/insightsUtils.js';
	import { userLocation } from '$src/stores/userLocationStore.js';

	let { data } = $props();
	const stop = $derived(data.stopData.entry);
	let arrivalsAndDeparturesResponse = $state(data.arrivalsAndDeparturesResponse ?? null);
	const routes = $derived(data.stopData.references?.routes ?? []);

	onMount(() => {
		const currentUserLocation = get(userLocation);
		const distanceCategory = analyticsDistanceToStop(
			currentUserLocation.lat,
			currentUserLocation.lng,
			stop.lat,
			stop.lon
		);
		analytics.reportStopViewed(stop.id, distanceCategory);
		loadSurveys(stop, getUserId());
	});
</script>

<svelte:head>
	<title>{stop.name}{$isLoading ? '' : ` - ${$t('arrivals_and_departures_for_stop.title')}`}</title>
	<link
		rel="manifest"
		href="/api/manifest?start={encodeURIComponent(
			`/stops/${encodeURIComponent(stop.id)}`
		)}&name={encodeURIComponent(stop.name)}"
	/>
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="default" />
	<meta name="apple-mobile-web-app-title" content={stop.name} />
</svelte:head>

<StandalonePage>
	<StopPageHeader
		stopName={stop.name}
		stopId={stop.id}
		stopDirection={stop.direction}
		stopLat={stop.lat}
		stopLon={stop.lon}
		stopCode={stop.code}
		routeIds={stop.routeIds ?? []}
		{routes}
	/>
	<StopPane {stop} showHeroCard={false} bind:arrivalsAndDeparturesResponse />
</StandalonePage>
