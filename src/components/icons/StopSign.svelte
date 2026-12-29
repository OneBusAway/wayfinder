<!--
	@component
	A stop's sign, as SVG to go inside an <svg>: what stops there, and a small point
	toward where it goes. Its middle is at the origin.
-->
<script lang="ts">
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
	import { isBusIcon, signGlyph, signPath } from '$lib/MapHelpers/stopSign';

	interface Props {
		icon: IconDefinition;
		direction?: string | null;
		/** An outline and a shadow, to stand out from a map. */
		isOnMap?: boolean;
	}

	let { icon, direction = null, isOnMap = false }: Props = $props();

	const path = $derived(signPath(direction, !isBusIcon(icon)));
	const glyph = $derived(signGlyph(icon));
</script>

{#if isOnMap}
	<path
		class="stroke-black/22 dark:stroke-transparent"
		d={path}
		fill="none"
		stroke-width="5.5"
		stroke-linejoin="round"
	/>
	<path
		class="fill-background stroke-background"
		d={path}
		stroke-width="4"
		stroke-linejoin="round"
	/>
{/if}
<path class="fill-link" data-part="sign" d={path} />
<path class="fill-background" data-part="glyph" d={glyph.d} transform={glyph.transform} />
