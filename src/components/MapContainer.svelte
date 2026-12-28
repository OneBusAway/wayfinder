<!--
	@component
	The map, and what stands in for it until it can be seen: a pattern of streets, which
	it fades in over, with a note when that takes long or fails.
-->
<script lang="ts">
	import '$lib/i18n.js';
	import MapLoadingNote from './map/MapLoadingNote.svelte';
	import MapPlaceholder from './map/MapPlaceholder.svelte';
	import MapView from './map/MapView.svelte';
	import { createMapProvider } from '$lib/mapProviderFactory.js';
	import type { MapProvider } from '$lib/types';
	import { env } from '$env/dynamic/public';
	import { PUBLIC_OBA_MAP_PROVIDER } from '$env/static/public';
	import { page } from '$app/stores';
	import { onMount, type ComponentProps } from 'svelte';
	import { t } from 'svelte-i18n';

	interface Props
		extends Omit<ComponentProps<typeof MapView>, 'mapProvider' | 'isShown' | 'onMapShown'> {
		mapProvider?: MapProvider | null;
		/** The map can be seen. */
		isMapShown?: boolean;
		/** Called before a map that failed is started over, with a new provider. */
		onRetry?: () => void;
	}

	let {
		mapProvider = $bindable(null),
		isMapShown = $bindable(false),
		onMapFailed,
		onRetry,
		...mapViewProps
	}: Props = $props();

	let status = $state<'loading' | 'shown' | 'failed'>('loading');
	let hasRetried = false;

	function setStatus(next: typeof status) {
		status = next;
		isMapShown = next === 'shown';
	}

	function start() {
		setStatus('loading');
		mapProvider = createMapProvider(
			PUBLIC_OBA_MAP_PROVIDER,
			{
				googleApiKey: env.PUBLIC_OBA_GOOGLE_MAPS_API_KEY,
				arcgisApiKey: env.PUBLIC_ARCGIS_API_KEY,
				arcgisCustomBasemap: {
					url: env.PUBLIC_ARCGIS_CUSTOM_BASEMAP_URL,
					darkUrl: env.PUBLIC_ARCGIS_CUSTOM_BASEMAP_DARK_URL,
					mode: env.PUBLIC_ARCGIS_CUSTOM_BASEMAP_MODE
				}
			},
			mapViewProps.handleStopMarkerSelect
		) as MapProvider;
	}

	function retry() {
		// Some browsers never ask again for a script that failed, so a second failure
		// needs a fresh page. Offline that would lose the arrivals as well.
		if (hasRetried && navigator.onLine) {
			location.reload();
			return;
		}
		hasRetried = true;
		onRetry?.();
		start();
	}

	function reload(event: MouseEvent) {
		// The address may have changed since the link was made.
		event.preventDefault();
		location.reload();
	}

	onMount(start);
</script>

<!-- A phone's sheet covers this much before its height can be measured: see BottomSheet
     and SearchPane. -->
<div
	class="absolute inset-0 md:[--first-sheet-height:0px]"
	style:--first-sheet-height={mapViewProps.stop ? '55%' : 'min(340px, 55%)'}
>
	<MapPlaceholder />

	{#key mapProvider}
		{#if mapProvider}
			<div
				class="absolute inset-0 transition-opacity duration-600 ease-out motion-reduce:transition-none {status ===
				'shown'
					? ''
					: 'invisible opacity-0'}"
				data-testid="map"
			>
				<MapView
					{...mapViewProps}
					{mapProvider}
					isShown={status === 'shown'}
					onMapShown={() => setStatus('shown')}
					onMapFailed={() => {
						setStatus('failed');
						onMapFailed?.();
					}}
				/>
			</div>
		{/if}
	{/key}

	{#if status === 'loading'}
		<MapLoadingNote
			action={$t('map.reload')}
			class="shown-when-slow"
			href={$page.url.pathname + $page.url.search}
			onclick={reload}
			text={$t('map.loading_slow')}
		/>
		<noscript>
			<style>
				.shown-when-slow {
					display: none !important;
				}
			</style>
			<MapLoadingNote text={$t('map.needs_javascript')} />
		</noscript>
	{:else if status === 'failed'}
		<MapLoadingNote
			action={$t('search.retry')}
			onclick={retry}
			role="alert"
			text={$t('map.load_failed')}
		/>
	{/if}

	<!-- Always mounted, so a screen reader announces it when it's filled in. -->
	<p class="sr-only" role="status">{status === 'shown' ? $t('map.loaded') : ''}</p>
</div>
