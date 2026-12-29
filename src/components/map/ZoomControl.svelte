<!--
	@component
	Zoom in/out buttons shared by every map provider. Each provider mounts this
	over its own map and owns its placement.
-->
<script lang="ts" module>
	/** What a map provider implements to use these buttons. */
	export interface ZoomableMap {
		getMaxZoom: () => number;
		getMinZoom: () => number;
		getZoom: () => number;
		/** Calls back on every zoom change; returns a function that stops it. */
		onZoomChange: (callback: () => void) => () => void;
		zoomBy: (delta: number) => void;
	}
</script>

<script lang="ts">
	import { Button } from '$components/ui/button';
	import * as ButtonGroup from '$components/ui/button-group';
	import { Minus, Plus } from '@lucide/svelte';
	import { createSubscriber } from 'svelte/reactivity';
	import { t } from 'svelte-i18n';

	interface Props {
		mapProvider: ZoomableMap;
	}

	let { mapProvider }: Props = $props();

	// Matches Leaflet's built-in control: holding Shift zooms three steps at once.
	const SHIFT_MULTIPLIER = 3;

	const subscribeToZoom = createSubscriber((update) => mapProvider.onZoomChange(update));

	let canZoomIn = $derived.by(() => {
		subscribeToZoom();
		return mapProvider.getZoom() < mapProvider.getMaxZoom();
	});

	let canZoomOut = $derived.by(() => {
		subscribeToZoom();
		return mapProvider.getZoom() > mapProvider.getMinZoom();
	});

	function zoomDelta(event: MouseEvent) {
		return event.shiftKey ? SHIFT_MULTIPLIER : 1;
	}
</script>

<!-- aria-disabled, not disabled, so the focused button keeps focus at the zoom limit. -->
<!-- A phone zooms by pinching, and has no room for them above a sheet. -->
<ButtonGroup.Root class="rounded-lg bg-background max-md:hidden" orientation="vertical">
	<Button
		aria-disabled={!canZoomIn}
		aria-label={$t('map.zoom_in')}
		class="aria-disabled:pointer-events-none aria-disabled:opacity-50"
		onclick={(event: MouseEvent) => {
			if (!canZoomIn) return;
			mapProvider.zoomBy(zoomDelta(event));
		}}
		size="icon"
		title={$t('map.zoom_in')}
		variant="outline"
	>
		<Plus />
	</Button>
	<Button
		aria-disabled={!canZoomOut}
		aria-label={$t('map.zoom_out')}
		class="aria-disabled:pointer-events-none aria-disabled:opacity-50"
		onclick={(event: MouseEvent) => {
			if (!canZoomOut) return;
			mapProvider.zoomBy(-zoomDelta(event));
		}}
		size="icon"
		title={$t('map.zoom_out')}
		variant="outline"
	>
		<Minus />
	</Button>
</ButtonGroup.Root>
