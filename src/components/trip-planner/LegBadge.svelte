<!--
	@component
	The badge of the route a leg of a trip is on, in the color of its line on the map.
-->
<script lang="ts">
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
	import RouteBadge from '$components/RouteBadge.svelte';
	import type { ItineraryLeg } from '$lib/types';
	import { legColors } from './legColors';
	import { getLegModeIcon } from './legModeIcon';

	interface Props {
		/** Not a walk, which has no route. */
		leg: ItineraryLeg;
		isDark?: boolean;
	}

	let { leg, isDark = false }: Props = $props();

	const colors = $derived(legColors(leg, isDark));
</script>

<RouteBadge
	shortName={leg.routeShortName || leg.routeLongName}
	color={colors.badgeBg}
	textColor={colors.badgeFg}
	icon={getLegModeIcon(leg.mode) as IconDefinition}
/>
