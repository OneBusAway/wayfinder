<!--
	@component
	One leg of a trip: when it starts, what to do, and the turns or stops along it. Drawn
	as on the map: rides in their route's color, walks as a dotted line.
-->
<script lang="ts">
	import { ChevronDown, CircleArrowRight, Footprints } from '@lucide/svelte';
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { slide } from 'svelte/transition';
	import { locale, t } from 'svelte-i18n';
	import { Button } from '$components/ui/button';
	import { isolate } from '$lib/bidi';
	import { msToTimeString } from '$lib/dateTimeFormat';
	import { formatDistance } from '$lib/distanceUtils';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import type { ItineraryLeg } from '$lib/types';
	import { effectiveDistanceUnit } from '$stores/tripOptionsStore';
	import LegBadge from './LegBadge.svelte';
	import { legColors } from './legColors';
	import { getLegModeIcon } from './legModeIcon';
	import { walkStepHeading, walkStepInstruction } from './walkStep';
	import { walkStepIcon } from './walkStepIcon';

	interface Props {
		leg: ItineraryLeg;
		index: number;
		expandedSteps: Record<number, boolean>;
		toggleSteps: (index: number) => void;
		/** The vehicle carries on as another route, so the rider stays in their seat. */
		isInterline?: boolean;
		nextLegRouteName?: string;
		/** What the rider calls the leg's end, when it's where the trip ends. */
		destination?: string;
		isDark?: boolean;
	}

	let {
		leg,
		index,
		expandedSteps,
		toggleSteps,
		isInterline = false,
		nextLegRouteName = '',
		destination,
		isDark = false
	}: Props = $props();

	const region = useCurrentRegion();
	const isWalking = $derived(leg.mode === 'WALK');
	const colors = $derived(legColors(leg, isDark));
	const isExpanded = $derived(!!expandedSteps[index]);
	const steps = $derived(isWalking ? (leg.steps ?? []) : []);
	const stops = $derived(isWalking ? [] : (leg.intermediateStops ?? []));
	const distanceText = (meters: number) =>
		formatDistance(meters, $effectiveDistanceUnit, $t, $locale);

	const instruction = $derived.by(() => {
		const place = destination || leg.to?.name;
		const n = Math.round(leg.duration / 60);
		const key = isWalking ? 'walk' : 'ride';
		return place
			? $t(`trip-planner.${key}_to`, { values: { n, place: isolate(place) } })
			: $t(`trip-planner.${key}`, { values: { n } });
	});
	const toggleText = $derived.by(() => {
		if (stops.length > 0) {
			return $t('trip_details.collapsed_stops', { values: { count: stops.length } });
		}
		return isExpanded ? $t('trip-planner.hide_steps') : $t('trip-planner.show_steps');
	});
</script>

<div class="flex gap-3 text-[15px] leading-snug">
	<span class="w-17 flex-none pt-1.5 text-sm leading-[1.4] text-muted-foreground tabular-nums">
		{leg.startTime == null ? '—' : msToTimeString(leg.startTime, region.timezone)}
	</span>

	<div aria-hidden="true" class="flex w-8 flex-none flex-col items-center">
		{#if isWalking}
			<span
				data-testid="leg-icon"
				class="flex size-8 flex-none items-center justify-center rounded-full bg-secondary text-foreground"
			>
				<Footprints class="size-4.5" />
			</span>
			<span
				data-testid="leg-line"
				class="my-1 flex-1 border-s-4 border-dotted border-muted-foreground/70"
			></span>
		{:else}
			<span
				data-testid="leg-icon"
				class="flex size-8 flex-none items-center justify-center rounded-full"
				style="background-color: #{colors.badgeBg}; color: #{colors.badgeFg};"
			>
				<FontAwesomeIcon icon={getLegModeIcon(leg.mode)} class="size-4" />
			</span>
			<span
				data-testid="leg-line"
				class="-my-1 w-1.5 flex-1"
				style="background-color: {colors.line};"
			></span>
		{/if}
	</div>

	<div class="flex min-w-0 flex-1 flex-col items-start gap-1 pb-5 {isWalking ? 'pt-[5px]' : ''}">
		{#if isWalking}
			<p class="font-medium">{instruction}</p>
			<p class="text-sm text-muted-foreground">{distanceText(leg.distance)}</p>
		{:else}
			<LegBadge {leg} {isDark} writesLongName />
			{#if leg.headsign}
				<p class="mt-0.5 font-medium">
					{$t('trip-planner.toward', { values: { headsign: isolate(leg.headsign) } })}
				</p>
			{/if}
			<p class={leg.headsign ? 'text-sm text-muted-foreground' : 'font-medium'}>{instruction}</p>
		{/if}

		{#if isInterline}
			<p class="flex gap-2 text-sm font-medium">
				<CircleArrowRight class="rotate-rtl mt-0.5 size-4 shrink-0 text-muted-foreground" />
				{$t('trip-planner.stay_on_board', { values: { route: isolate(nextLegRouteName) } })}
			</p>
		{/if}

		{#if steps.length > 0 || stops.length > 0}
			<Button
				aria-expanded={isExpanded}
				class="-ms-2.5 h-9 px-2.5 text-link pointer-coarse:h-11"
				onclick={() => toggleSteps(index)}
				variant="ghost"
			>
				{toggleText}
				<ChevronDown class="size-4 transition-transform {isExpanded ? 'rotate-180' : ''}" />
			</Button>
		{/if}
		{#if isExpanded && steps.length > 0}
			<ol class="flex w-full flex-col gap-2.5 text-sm" transition:slide={{ duration: 200 }}>
				{#each steps as step, stepIndex (stepIndex)}
					{@const TurnIcon = walkStepIcon(step)}
					<li class="flex gap-2.5">
						<TurnIcon aria-hidden="true" class="mt-0.5 size-4 flex-none text-muted-foreground" />
						<div class="min-w-0">
							<p>{walkStepInstruction(step, $t)}</p>
							<p class="flex gap-x-3 text-muted-foreground">
								<span>{distanceText(step.distance ?? 0)}</span>
								<span>{walkStepHeading(step, $t)}</span>
							</p>
						</div>
					</li>
				{/each}
			</ol>
		{:else if isExpanded && stops.length > 0}
			<!-- Reaches back over the line, for the stops' dots on it. -->
			<ol
				class="-ms-11 flex w-[calc(100%+--spacing(11))] flex-col gap-2 text-sm"
				transition:slide={{ duration: 200 }}
			>
				{#each stops as stop, stopIndex (stopIndex)}
					{@const stopTime = stop.departure ?? stop.arrival}
					<li class="relative flex items-baseline justify-between gap-3 ps-11">
						<span
							aria-hidden="true"
							data-testid="leg-stop"
							class="absolute start-[11px] top-[5px] size-2.5 rounded-full border-2 bg-white"
							style="border-color: {colors.line};"
						></span>
						<span>{stop.name ?? '—'}</span>
						{#if stopTime != null}
							<span class="shrink-0 text-muted-foreground tabular-nums">
								{msToTimeString(stopTime, region.timezone)}
							</span>
						{/if}
					</li>
				{/each}
			</ol>
		{/if}
	</div>
</div>
