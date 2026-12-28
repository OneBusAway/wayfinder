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
		/** How much a phone's sheet covers before it can be measured, in CSS. */
		firstSheetHeight?: string;
		/** The map can be seen. */
		isMapShown?: boolean;
	}

	let {
		mapProvider = $bindable(null),
		isMapShown = $bindable(false),
		firstSheetHeight = '0px',
		onMapFailed,
		...mapViewProps
	}: Props = $props();

	/** Long enough to see, and hear, that the retry was tried. */
	const OFFLINE_RETRY_MS = 500;

	let status = $state<'loading' | 'shown' | 'failed'>('loading');
	/** Set when only the streets are missing from a map that otherwise works. */
	let reloadStreets: (() => void) | undefined;

	function setStatus(next: typeof status) {
		status = next;
		isMapShown = next === 'shown';
	}

	onMount(() => {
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
	});

	async function retry() {
		setStatus('loading');
		if (reloadStreets) {
			reloadStreets();
			return;
		}
		// Browsers can refuse to ask again for a script that failed, so a map that never
		// started needs a fresh page. Offline that would lose the arrivals as well.
		if (navigator.onLine) {
			location.reload();
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, OFFLINE_RETRY_MS));
		setStatus('failed');
	}

	function reload(event: MouseEvent) {
		// The address may have changed since the link was made.
		event.preventDefault();
		location.reload();
	}
</script>

<div
	class="absolute inset-0 md:[--first-sheet-height:0px]"
	style:--first-sheet-height={firstSheetHeight}
>
	<MapPlaceholder />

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
				onMapFailed={(reload) => {
					reloadStreets = reload;
					setStatus('failed');
					onMapFailed?.(reload);
				}}
			/>
		</div>
	{/if}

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
