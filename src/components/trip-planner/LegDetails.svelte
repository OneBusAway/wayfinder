<!--
	@component
	One leg of a trip: when it starts, what to do, and the turns or stops along it.
-->
<script lang="ts">
	import { ChevronDown, CircleArrowRight } from '@lucide/svelte';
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
	import { walkStepHeading, walkStepInstruction } from './walkStep';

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
	<span class="w-17 flex-none text-sm leading-[1.4] text-muted-foreground tabular-nums">
		{leg.startTime == null ? '—' : msToTimeString(leg.startTime, region.timezone)}
	</span>

	<div class="flex min-w-0 flex-1 flex-col items-start gap-1">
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
					<li>
						<p>{walkStepInstruction(step, $t)}</p>
						<p class="flex gap-x-3 text-muted-foreground">
							<span>{distanceText(step.distance ?? 0)}</span>
							<span>{walkStepHeading(step, $t)}</span>
						</p>
					</li>
				{/each}
			</ol>
		{:else if isExpanded && stops.length > 0}
			<ol class="flex w-full flex-col gap-2 text-sm" transition:slide={{ duration: 200 }}>
				{#each stops as stop, stopIndex (stopIndex)}
					{@const stopTime = stop.departure ?? stop.arrival}
					<li class="flex items-baseline justify-between gap-3">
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
