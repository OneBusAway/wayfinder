<!--
	@component
	A route's short name on its color. Flat, so it matches the route's line on the
	map, and one width, so badges line up down a list.
-->
<script lang="ts">
	import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { prioritizedRouteTypeForDisplay } from '$config/routeConfig';
	import { contrastRatio, readableOn } from '$lib/colorUtils';
	import { isLongRouteName } from '$lib/routeUtils';

	interface Props {
		shortName?: string | null;
		/** Hex, with or without "#". */
		color?: string | null;
		textColor?: string | null;
		/** GTFS route type, for the icon that stands in for a name too long to fit. */
		routeType?: number;
		/** That icon itself, when the route has no GTFS type. */
		icon?: IconDefinition;
	}

	let { shortName, color = null, textColor = null, routeType, icon }: Props = $props();

	const MIN_CONTRAST = 4.5;
	const hex = (value: string) => `#${value.replace(/^#/, '')}`;

	const name = $derived(shortName?.trim() ?? '');
	const showsIcon = $derived(!name || isLongRouteName(name));
	const background = $derived(color ? hex(color) : '#374151');
	const foreground = $derived(
		textColor && contrastRatio(hex(textColor), background) >= MIN_CONTRAST
			? hex(textColor)
			: readableOn(background)
	);
</script>

<span
	data-testid="route-badge"
	class="flex h-8 w-14 flex-none items-center justify-center rounded-md px-1 leading-none font-bold whitespace-nowrap dark:ring-1 dark:ring-white/15 dark:ring-inset {name.length >
	6
		? 'text-xs'
		: name.length > 4
			? 'text-[13px]'
			: 'text-[15px]'}"
	style="background-color: {background}; color: {foreground};"
>
	{#if showsIcon}
		<FontAwesomeIcon
			icon={icon ?? prioritizedRouteTypeForDisplay(routeType as number)}
			class="size-4"
		/>
		<span class="sr-only">{name}</span>
	{:else}
		{name}
	{/if}
</span>
