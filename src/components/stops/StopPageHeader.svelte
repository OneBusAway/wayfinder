<!--
	@component
	The stop a page is about: the way back to the map, its name, number and
	direction, and its routes.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from 'svelte-i18n';
	import { ArrowLeft } from '@lucide/svelte';
	import RouteBadge from '$components/RouteBadge.svelte';
	import CompassArrow from '$components/controls/CompassArrow.svelte';
	import FavoriteToggle from '$components/favorites/FavoriteToggle.svelte';
	import StopRoutePicker from '$components/stops/StopRoutePicker.svelte';
	import { Button } from '$components/ui/button';
	import { mapStopPath } from '$lib/mapStopUrl.js';
	import type { ListedRoute } from '$lib/routeHeading';
	import { compareRoutes } from '$lib/routeUtils';
	import { routeBadgeName } from '$lib/stopNumber';
	import { stopSubtitle } from '$lib/utils';

	interface Props {
		stop: {
			id: string;
			name: string;
			code?: string | null;
			direction?: string;
			lat: number;
			lon: number;
			routeIds?: string[];
		};
		/** From the response's references, which can have other stops' routes too. */
		routes?: ListedRoute[];
		/** The route being shown, or null for all of them. */
		routeId?: string | null;
		/** The address of this page for one of the routes, or for all of them. */
		routeHref: (routeId: string | null) => string;
		/** Beside the way back to the map. */
		actions?: Snippet;
	}

	let { stop, routes = [], routeId = null, routeHref, actions }: Props = $props();

	// In the same order as the rest of the app.
	const stopRoutes = $derived(
		routes.filter((route) => stop.routeIds?.includes(route.id)).sort(compareRoutes)
	);
	const onlyRoute = $derived(stopRoutes.length === 1 ? stopRoutes[0] : null);
	const subtitle = $derived(stopSubtitle(stop, $t));
</script>

<div class="-mx-3 flex flex-wrap items-center justify-between">
	<Button
		class="px-3 font-semibold text-link"
		href={mapStopPath(stop.id)}
		size="lg"
		variant="ghost"
	>
		<ArrowLeft class="rotate-rtl" />
		{$t('navigation.back_to_map')}
	</Button>
	{@render actions?.()}
</div>

<div class="flex items-start justify-between gap-2">
	<h1
		class="min-w-0 text-xl leading-6.5 font-bold tracking-tight text-pretty break-words md:text-2xl md:leading-7.5"
	>
		{stop.name}
	</h1>
	<FavoriteToggle
		type="stop"
		id={stop.id}
		name={stop.name}
		code={stop.code}
		direction={stop.direction}
		lat={stop.lat}
		lon={stop.lon}
		routeIds={stop.routeIds ?? []}
		class="-me-3 -mt-2"
	/>
</div>

{#if subtitle || onlyRoute}
	<div class="mt-1.5 flex items-center gap-2 text-sm text-muted-foreground">
		{#if onlyRoute}
			<span class="me-1 flex text-foreground">
				<RouteBadge
					shortName={routeBadgeName(onlyRoute)}
					color={onlyRoute.color}
					textColor={onlyRoute.textColor}
					routeType={onlyRoute.type}
					writesLongName
				/>
			</span>
		{/if}
		{#if subtitle}
			<CompassArrow stopDirection={stop.direction} />
			<p>{subtitle}</p>
		{/if}
	</div>
{/if}

{#if stopRoutes.length > 1}
	<StopRoutePicker routes={stopRoutes} {routeId} {routeHref} />
{/if}
