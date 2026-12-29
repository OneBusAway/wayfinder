<!--
	@component
	One direction of a route on a stop's schedule: the route, where it goes, and its next
	and last departures. Opens to the whole day's.
-->
<script lang="ts">
	import { fade } from 'svelte/transition';
	import { t } from 'svelte-i18n';
	import RouteBadge from '$components/RouteBadge.svelte';
	import DepartureTimes from '$components/schedule-for-stop/DepartureTimes.svelte';
	import * as Accordion from '$components/ui/accordion';
	import { isolate } from '$lib/bidi';
	import { formatSecondsFromMidnight } from '$lib/dateTimeFormat';
	import { departuresOf, type Departure } from '$lib/departureBoard';
	import { isLongRouteName } from '$lib/routeUtils';
	import type { RouteSchedule } from '$lib/scheduleForStop';

	interface Props {
		schedule: RouteSchedule;
		/** Identifies the row in its accordion. */
		value: string;
		open: boolean;
		/** Minutes into the service day, when it has begun. */
		nowMinute: number | null;
	}

	let { schedule, value, open, nowMinute }: Props = $props();

	const route = $derived(schedule.route);
	const departures = $derived(departuresOf(schedule));
	const next = $derived(
		(nowMinute !== null && departures.find(({ minute }) => minute >= nowMinute)) || null
	);
	// On a day that hasn't begun, the first is the one to know.
	const upcoming = $derived(nowMinute === null ? departures[0] : next);
	const last = $derived(departures.at(-1));
</script>

{#snippet labeledTime(key: string, departure: Departure, timeClass: string)}
	<!-- Translated around a line break, which marks the time's place so it can be styled. -->
	{@const [before, after] = $t(key, { values: { time: '\n' } }).split('\n')}
	<bdi>
		{before}<bdi class="whitespace-nowrap {timeClass}"
			>{formatSecondsFromMidnight(departure.minute * 60)}</bdi
		>{after}
		{#if departure.isShortLine}
			<!-- This one doesn't get to where the row says. -->
			({$t('schedule_for_stop.short_line_to', {
				values: { destination: isolate(departure.destination) }
			})})
		{/if}
	</bdi>
{/snippet}

<Accordion.Item {value} class="border-b border-border">
	<Accordion.Trigger level={2} variant="row" class="gap-3.5">
		<RouteBadge
			shortName={route.name}
			color={route.color}
			textColor={route.textColor}
			routeType={route.type}
		/>
		<span class="flex min-w-0 flex-1 flex-col gap-0.5">
			<span class="text-base leading-snug font-semibold text-balance">{schedule.headsign}</span>
			{#if isLongRouteName(route.name)}
				<!-- The badge has it for screen readers. -->
				<span class="truncate text-sm font-normal text-muted-foreground" aria-hidden="true">
					{route.name}
				</span>
			{/if}
			{#if last}
				<span class="text-sm font-normal text-muted-foreground">
					{#if upcoming}
						{@render labeledTime(
							nowMinute === null ? 'schedule_for_stop.first' : 'schedule_for_stop.next',
							upcoming,
							'font-semibold text-foreground'
						)}
						<span aria-hidden="true">· </span>
					{/if}
					{@render labeledTime('schedule_for_stop.last', last, '')}
				</span>
			{/if}
		</span>
	</Accordion.Trigger>
	<Accordion.Content class="px-(--panel-padding) pb-4">
		<!-- Closed content stays mounted, and a busy stop has thousands of times. The
		     fade keeps these until the row has closed. -->
		{#if open}
			<div out:fade={{ duration: 200 }}>
				<DepartureTimes {departures} {next} {nowMinute} />
			</div>
		{/if}
	</Accordion.Content>
</Accordion.Item>
