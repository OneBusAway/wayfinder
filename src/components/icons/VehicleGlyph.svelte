<!--
	@component
	The vehicle from its map marker, small and flat, for beside text.
-->
<script lang="ts">
	import { vehicleGlyph, vehicleGlyphInks } from '$lib/MapHelpers/vehicleIcon';

	interface Props {
		routeType?: number;
		/** The color it sits on. */
		color: string;
		class?: string;
	}

	let { routeType, color, class: className = '' }: Props = $props();

	const glyph = $derived(vehicleGlyph(routeType));
	const inks = $derived(vehicleGlyphInks(color));
</script>

<svg viewBox="0 0 {glyph.width} {glyph.height}" class={className} aria-hidden="true">
	<path d={glyph.windows} fill={inks.windows} />
	<path d={glyph.body} fill={inks.body[1]} />
</svg>
