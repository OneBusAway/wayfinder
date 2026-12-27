<!--
	@component
	What a trip is planned with. Every choice counts as soon as it's made, so there's
	nothing to confirm on the way out.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { locale, t } from 'svelte-i18n';
	import SegmentedControl from '$components/SegmentedControl.svelte';
	import { Button } from '$components/ui/button';
	import { Input } from '$components/ui/input';
	import { NativeSelect, NativeSelectOption } from '$components/ui/native-select';
	import * as RadioGroup from '$components/ui/radio-group';
	import { Switch } from '$components/ui/switch';
	import { getCurrentTimeForInput, getTodayDateForInput } from '$lib/dateTimeInput';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import {
		canonicalizeWalkDistance,
		DEFAULT_TRIP_OPTIONS,
		effectiveDistanceUnit,
		getWalkDistanceOptions,
		resolveWalkDistanceForUnit,
		snapToClosestOption,
		tripOptions,
		UNIT_IMPERIAL,
		UNIT_METRIC
	} from '$stores/tripOptionsStore';

	interface Props {
		/** Kept by the form, because a shared trip's link can ask for it too. */
		wheelchair: boolean;
		onWheelchairChange: (wheelchair: boolean) => void;
	}

	let { wheelchair, onWheelchairChange }: Props = $props();

	const UNIT_AUTO = 'auto';
	const id = $props.id();
	const region = useCurrentRegion();
	const walkDistance = $derived(
		resolveWalkDistanceForUnit($tripOptions.maxWalkDistance, $effectiveDistanceUnit)
	);
	const units = $derived([
		{ value: UNIT_AUTO, label: $t('trip-planner.unit_auto') },
		{ value: UNIT_METRIC, label: $t('trip-planner.unit_metric') },
		{ value: UNIT_IMPERIAL, label: $t('trip-planner.unit_imperial') }
	]);

	let view: HTMLElement;
	onMount(() => view.focus());

	function setDepartureType(type: string) {
		if (type === 'now') {
			tripOptions.resetSession();
			return;
		}
		tripOptions.setSession('departureType', type);
		if (!$tripOptions.departureTime) {
			tripOptions.setSession('departureTime', getCurrentTimeForInput(region.timezone));
			tripOptions.setSession('departureDate', getTodayDateForInput(region.timezone));
		}
	}

	function setWalkDistance(meters: number) {
		tripOptions.setPersisted(
			'maxWalkDistance',
			canonicalizeWalkDistance(meters, $effectiveDistanceUnit)
		);
	}

	function setUnit(unit: string) {
		const [previousUnit, previousDistance] = [$effectiveDistanceUnit, walkDistance];
		tripOptions.setPersisted('distanceUnit', unit === UNIT_AUTO ? null : unit);
		if ($effectiveDistanceUnit !== previousUnit) {
			setWalkDistance(snapToClosestOption(previousDistance, $effectiveDistanceUnit));
		}
	}

	function reset() {
		tripOptions.resetSession();
		onWheelchairChange(DEFAULT_TRIP_OPTIONS.wheelchair);
		for (const key of ['optimize', 'maxWalkDistance', 'distanceUnit'] as const) {
			tripOptions.setPersisted(key, DEFAULT_TRIP_OPTIONS[key]);
		}
	}
</script>

{#snippet heading(text: string, headingId = '')}
	<h3 id={headingId || undefined} class="text-sm font-semibold text-muted-foreground">{text}</h3>
{/snippet}

<div
	bind:this={view}
	tabindex="-1"
	class="-mx-(--panel-padding) outline-none *:border-t *:border-border *:px-(--panel-padding) *:py-4"
>
	<section class="flex flex-col gap-2.5">
		{@render heading($t('trip-planner.departure_time'))}
		<SegmentedControl
			label={$t('trip-planner.departure_time')}
			options={[
				{ value: 'now', label: $t('trip-planner.leave_now') },
				{ value: 'departAt', label: $t('trip-planner.depart_at') },
				{ value: 'arriveBy', label: $t('trip-planner.arrive_by') }
			]}
			value={$tripOptions.departureType}
			onChange={setDepartureType}
		/>
		{#if $tripOptions.departureType !== 'now'}
			<div class="flex gap-2">
				<Input
					type="time"
					aria-label={$t('trip-planner.departure_time')}
					class="h-11 flex-1 px-3 md:text-base dark:[color-scheme:dark]"
					bind:value={() => $tripOptions.departureTime ?? '',
					(time) => tripOptions.setSession('departureTime', time)}
				/>
				<Input
					type="date"
					aria-label={$t('trip-planner.departure_date')}
					class="h-11 flex-1 px-3 md:text-base dark:[color-scheme:dark]"
					min={getTodayDateForInput(region.timezone)}
					bind:value={() => $tripOptions.departureDate ?? '',
					(date) => tripOptions.setSession('departureDate', date)}
				/>
			</div>
		{/if}
	</section>

	<section class="flex flex-col gap-2.5">
		{@render heading($t('trip-planner.route_optimization'))}
		<SegmentedControl
			label={$t('trip-planner.route_optimization')}
			options={[
				{ value: 'fastest', label: $t('trip-planner.fastest_trip') },
				{ value: 'fewestTransfers', label: $t('trip-planner.fewest_transfers') }
			]}
			value={$tripOptions.optimize}
			onChange={(optimize) => tripOptions.setPersisted('optimize', optimize)}
		/>
	</section>

	<div class="flex items-center gap-4">
		<label for="{id}-wheelchair" class="min-w-0 flex-1 text-base font-medium">
			{$t('trip-planner.wheelchair_accessible')}
			<span id="{id}-wheelchair-hint" class="block text-sm font-normal text-muted-foreground">
				{$t('trip-planner.wheelchair_desc')}
			</span>
		</label>
		<Switch
			id="{id}-wheelchair"
			aria-label={$t('trip-planner.wheelchair_accessible')}
			aria-describedby="{id}-wheelchair-hint"
			bind:checked={() => wheelchair, onWheelchairChange}
			size="lg"
		/>
	</div>

	<div class="flex items-center gap-4">
		<label for="{id}-walk" class="min-w-0 flex-1 text-base font-medium">
			{$t('trip-planner.max_walking_distance')}
		</label>
		<NativeSelect
			id="{id}-walk"
			class="[&_select]:h-11 [&_select]:text-base"
			bind:value={() => walkDistance, setWalkDistance}
		>
			{#each getWalkDistanceOptions($effectiveDistanceUnit, $t, $locale) as option (option.value)}
				<NativeSelectOption value={option.value}>{option.label}</NativeSelectOption>
			{/each}
		</NativeSelect>
	</div>

	<section class="flex flex-col gap-1.5">
		{@render heading($t('trip-planner.distance_unit'), `${id}-unit`)}
		<RadioGroup.Root
			aria-labelledby="{id}-unit"
			class="gap-0"
			bind:value={() => $tripOptions.distanceUnit ?? UNIT_AUTO, setUnit}
		>
			{#each units as { value, label } (value)}
				<div class="flex items-center gap-3">
					<RadioGroup.Item id="{id}-{value}" {value} class="size-5" />
					<label for="{id}-{value}" class="flex min-h-11 flex-1 items-center text-base">
						{label}
					</label>
				</div>
			{/each}
		</RadioGroup.Root>
	</section>

	<div>
		<Button class="-ms-2.5 h-11 px-2.5 font-semibold text-link" onclick={reset} variant="ghost">
			{$t('trip-planner.reset_to_defaults')}
		</Button>
	</div>
</div>
