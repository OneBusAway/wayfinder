<script lang="ts">
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import { t } from 'svelte-i18n';
	import { page } from '$app/stores';
	import '$lib/i18n.js';
	import ArrivalsUpdated from '$components/stops/ArrivalsUpdated.svelte';
	import StopPage from '$components/stops/StopPage.svelte';
	import StopPane from '$components/stops/StopPane.svelte';
	import { loadSurveys } from '$lib/Surveys/surveyUtils.js';
	import { getUserId } from '$lib/utils/user.js';
	import analytics from '$lib/Insights';
	import { analyticsDistanceToStop } from '$lib/Insights/insightsUtils.js';
	import { pickedRouteId } from '$lib/stopPage';
	import { userLocation } from '$src/stores/userLocationStore.js';

	let { data } = $props();
	const stop = $derived(data.stopData.entry);
	let arrivalsAndDeparturesResponse = $state(data.arrivalsAndDeparturesResponse ?? null);
	const routes = $derived(data.stopData.references?.routes ?? []);
	const routeId = $derived(pickedRouteId($page.url, stop.routeIds));

	let stopPane = $state<ReturnType<typeof StopPane> | null>(null);
	let loading = $state(false);
	// StopPane keeps this up to date, but on the server the header renders before it does.
	let lastUpdated = $state<number | null>(data.arrivalsAndDeparturesResponse?.currentTime ?? null);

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
	<title>{stop.name} - {$t('arrivals_and_departures_for_stop.title')}</title>
	<link
		rel="manifest"
		href="/api/manifest?start=/stops/{encodeURIComponent(stop.id)}&name={encodeURIComponent(
			stop.name
		)}"
	/>
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="default" />
	<meta name="apple-mobile-web-app-title" content={stop.name} />
</svelte:head>

<StopPage current="arrivals" {stop} {routes} {routeId}>
	{#snippet actions()}
		<ArrivalsUpdated
			{lastUpdated}
			{loading}
			onRefresh={() => stopPane?.refresh()}
			stopId={stop.id}
		/>
	{/snippet}
	<!-- Up a pixel, so the first row's line and the tabs' are one. -->
	<div class="-mt-px px-(--panel-padding)">
		<StopPane
			bind:this={stopPane}
			{stop}
			{routeId}
			showHeroCard={false}
			bind:arrivalsAndDeparturesResponse
			bind:loading
			bind:lastUpdated
		/>
	</div>
</StopPage>
