<!--
	@component
	A route direction's departures for the day in four parts: side by side where there's
	room, and otherwise one above the other, each opening on its own.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { t } from 'svelte-i18n';
	import { ChevronDown } from '@lucide/svelte';
	import { isolate } from '$lib/bidi';
	import { formatClockTime } from '$lib/dateTimeFormat';
	import { dayParts, type Departure, type Frequency } from '$lib/departureBoard';

	interface Props {
		/** The whole day's, soonest first. */
		departures: Departure[];
		/** The soonest that hasn't left, when that's known. */
		next: Departure | null;
		/** Minutes into the service day, when it has begun. */
		nowMinute: number | null;
	}

	let { departures, next, nowMinute }: Props = $props();

	const id = $props.id();
	const parts = $derived(dayParts(departures));

	// Decided once, so a part doesn't close on a rider who is reading it.
	let open = $state(untrack(initiallyOpen));
	function initiallyOpen(): Record<string, boolean> {
		// Once the last has left, the part it was in says more than a morning long gone.
		const shown = next ?? departures.at(nowMinute === null ? 0 : -1);
		const part = parts.find((candidate) => shown && candidate.departures.includes(shown));
		return part ? { [part.name]: true } : {};
	}

	// Trips that end early are marked with a letter for where they end.
	const earlyEnds = $derived([
		...new Set(departures.filter((d) => d.isShortLine).map((d) => d.destination))
	]);
	const letterOf = (destination: string) =>
		String.fromCodePoint('a'.codePointAt(0)! + (earlyEnds.indexOf(destination) % 26));

	function frequencyText(frequency: Frequency): string {
		switch (frequency.kind) {
			case 'steady':
				return $t('schedule_for_stop.every_about', { values: { minutes: frequency.minutes } });
			case 'range':
				return $t('schedule_for_stop.every_range', {
					values: { min: frequency.min, max: frequency.max }
				});
			default:
				return frequency.count
					? $t('schedule_for_stop.departure_count', { values: { count: frequency.count } })
					: $t('schedule_for_stop.no_departures');
		}
	}
</script>

<div class="@container">
	{#if earlyEnds.length}
		<div class="pb-3 text-sm text-muted-foreground">
			<p>{$t('schedule_for_stop.short_line_notice')}</p>
			<ul>
				{#each earlyEnds as destination (destination)}
					<li>
						<sup class="font-semibold text-foreground">{letterOf(destination)}</sup>
						{$t('schedule_for_stop.short_line_to', {
							values: { destination: isolate(destination) }
						})}
					</li>
				{/each}
			</ul>
		</div>
	{/if}

	<div class="@[600px]:grid @[600px]:grid-cols-4 @[600px]:gap-4.5">
		{#each parts as part (part.name)}
			{@const name = $t(`schedule_for_stop.${part.name}`)}
			{@const frequency = frequencyText(part.frequency)}
			<section class="min-w-0 border-t border-border @[600px]:border-t-0">
				<h3 class="text-sm @[600px]:hidden">
					<button
						type="button"
						aria-controls="{id}-{part.name}"
						aria-expanded={Boolean(open[part.name])}
						class="flex min-h-12 w-full items-center gap-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
						onclick={() => (open[part.name] = !open[part.name])}
					>
						<span class="font-semibold">{name}</span>
						<span class="flex-1 text-muted-foreground">{frequency}</span>
						<ChevronDown
							class="size-4 shrink-0 text-muted-foreground {open[part.name] ? 'rotate-180' : ''}"
							aria-hidden="true"
						/>
					</button>
				</h3>
				<div class="mb-2.5 hidden border-b border-border pb-2 @[600px]:block">
					<h3 class="text-sm font-semibold">{name}</h3>
					<p class="text-[13px] leading-4.5 text-muted-foreground">{frequency}</p>
				</div>

				<div
					id="{id}-{part.name}"
					class="flex-col gap-2 text-sm leading-5.5 tabular-nums @[600px]:flex @[600px]:pb-0 {part
						.hours.length
						? 'pb-4'
						: ''} {open[part.name] ? 'flex' : 'hidden'}"
				>
					{#each part.hours as { hour, departures: inHour }, index (hour)}
						<!-- Before the first hour past midnight. -->
						{#if hour >= 24 && !(part.hours[index - 1]?.hour >= 24)}
							<h4 class="pt-1.5 text-[13px] leading-5 text-muted-foreground">
								{$t('schedule_for_stop.after_midnight')}
							</h4>
						{/if}
						<ul class="flex flex-wrap gap-x-1 gap-y-0.5">
							{#each inHour as departure, position (position)}
								{@const isNext = departure === next}
								{@const isPast = nowMinute !== null && departure.minute < nowMinute}
								<li
									class="min-w-10.5 whitespace-nowrap {isPast ? 'text-muted-foreground' : ''}"
									data-next={isNext ? '' : undefined}
								>
									{#if isNext}
										<span class="sr-only">
											{$t('schedule_for_stop.next', { values: { time: '' } })}
										</span>
									{/if}
									<span
										class={isNext
											? '-mx-0.5 rounded-sm bg-link px-0.5 py-0.5 font-bold text-background'
											: ''}>{formatClockTime(departure.minute)}</span
									>{#if departure.isShortLine}
										<sup class="font-semibold" aria-hidden="true"
											>{letterOf(departure.destination)}</sup
										><span class="sr-only"
											>{$t('schedule_for_stop.short_line_to', {
												values: { destination: departure.destination }
											})}</span
										>
									{/if}
								</li>
							{/each}
						</ul>
					{/each}
				</div>
			</section>
		{/each}
	</div>
</div>
