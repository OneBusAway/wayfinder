<!-- eslint-disable svelte/block-lang -->
<!-- src/routes/(map)/map/stops/[stopID]/+page.svelte -->
<!--
    "/map/stops/{id}" — the map with this stop's sheet open. The map and sheet are
    rendered by the (map) layout (MapExperience) based on the URL; this page only
    emits the head tags a shared link needs, which SSR from the server load.
-->
<script>
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';

	const region = useCurrentRegion();

	let { data } = $props();
	let stop = $derived(data.stopData);
</script>

<svelte:head>
	<title>{stop?.name ?? region.name}</title>
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="default" />
	<meta name="apple-mobile-web-app-title" content={stop?.name ?? region.name} />
</svelte:head>
