<!-- eslint-disable svelte/block-lang -->
<script>
	import { untrack } from 'svelte';
	import { locale, t } from 'svelte-i18n';
	import * as Dialog from '$components/ui/dialog';
	import {
		tripOptions,
		effectiveDistanceUnit,
		getWalkDistanceOptions,
		snapToClosestOption,
		resolveWalkDistanceForUnit,
		canonicalizeWalkDistance,
		DEFAULT_TRIP_OPTIONS,
		UNIT_METRIC,
		UNIT_IMPERIAL
	} from '$stores/tripOptionsStore';
	import { getTodayDateForInput, getCurrentTimeForInput } from '$lib/dateTimeInput';
	import { env } from '$env/dynamic/public';
	import { notifications } from '$stores/notificationStore';

	let { open = $bindable(false) } = $props();

	const regionTz = env.PUBLIC_OBA_TIMEZONE || undefined;

	// Local state for editing (copy from store)
	let departureType = $state($tripOptions.departureType);
	let departureTime = $state($tripOptions.departureTime || '');
	let departureDate = $state($tripOptions.departureDate || '');
	let wheelchair = $state($tripOptions.wheelchair);
	let optimize = $state($tripOptions.optimize);
	let maxWalkDistance = $state(
		resolveWalkDistanceForUnit($tripOptions.maxWalkDistance, $effectiveDistanceUnit)
	);
	let distanceUnit = $state($tripOptions.distanceUnit); // null = auto, 'metric', or 'imperial'

	// Refresh draft state from the store each time the dialog opens so
	// previously cancelled edits never leak into the next session.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			departureType = $tripOptions.departureType;
			departureTime = $tripOptions.departureTime || '';
			departureDate = $tripOptions.departureDate || '';
			wheelchair = $tripOptions.wheelchair;
			optimize = $tripOptions.optimize;
			distanceUnit = $tripOptions.distanceUnit;
			maxWalkDistance = resolveWalkDistanceForUnit(
				$tripOptions.maxWalkDistance,
				$effectiveDistanceUnit
			);
		});
	});

	// Get the effective unit for display (resolves null to actual unit)
	let displayUnit = $derived(distanceUnit ?? $effectiveDistanceUnit);

	// Walk distance options based on current unit
	let walkDistanceOptions = $derived(getWalkDistanceOptions(displayUnit, $t, $locale));

	// When unit changes, snap the walk distance to the closest option in the new system
	function handleUnitChange(newUnit) {
		const previousUnit = distanceUnit;
		distanceUnit = newUnit;

		// Resolve the actual unit to use (in case newUnit is null/auto)
		const resolvedNewUnit = newUnit ?? $effectiveDistanceUnit;
		const resolvedPreviousUnit = previousUnit ?? $effectiveDistanceUnit;

		// Only snap if the resolved unit actually changes
		if (resolvedNewUnit !== resolvedPreviousUnit) {
			maxWalkDistance = snapToClosestOption(maxWalkDistance, resolvedNewUnit);
		}
	}

	function handleCancel() {
		open = false;
	}

	function handleDone() {
		// Update session values
		tripOptions.setSession('departureType', departureType);
		tripOptions.setSession('departureTime', departureType !== 'now' ? departureTime : null);
		tripOptions.setSession('departureDate', departureType !== 'now' ? departureDate : null);

		// Update persisted values
		// Attempt every update even if an earlier preference could not be saved.
		const persisted = [
			tripOptions.setPersisted('wheelchair', wheelchair),
			tripOptions.setPersisted('optimize', optimize),
			tripOptions.setPersisted(
				'maxWalkDistance',
				canonicalizeWalkDistance(maxWalkDistance, displayUnit)
			),
			tripOptions.setPersisted('distanceUnit', distanceUnit)
		];
		if (persisted.includes(false)) {
			notifications.show({
				message: $t('trip-planner.options_save_failed'),
				variant: 'warning'
			});
		}

		open = false;
	}

	function selectDepartureType(type) {
		departureType = type;
		// Set default time/date when switching from 'now'
		if (type !== 'now' && !departureTime) {
			departureTime = getCurrentTimeForInput(regionTz);
			departureDate = getTodayDateForInput(regionTz);
		}
	}

	// Reset the local editing copies back to defaults. Like every other control
	// in this modal, this is draft-only: nothing is persisted until handleDone()
	// runs, so Cancel still discards the reset and keeps the saved preferences.
	function handleReset() {
		departureType = DEFAULT_TRIP_OPTIONS.departureType;
		departureTime = DEFAULT_TRIP_OPTIONS.departureTime || '';
		departureDate = DEFAULT_TRIP_OPTIONS.departureDate || '';
		wheelchair = DEFAULT_TRIP_OPTIONS.wheelchair;
		optimize = DEFAULT_TRIP_OPTIONS.optimize;
		distanceUnit = DEFAULT_TRIP_OPTIONS.distanceUnit;
		maxWalkDistance = resolveWalkDistanceForUnit(
			DEFAULT_TRIP_OPTIONS.maxWalkDistance,
			distanceUnit ?? $effectiveDistanceUnit
		);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		showCloseButton={false}
		class="flex max-h-[85vh] flex-col gap-0 overflow-hidden bg-white p-0 sm:max-w-md dark:bg-gray-900"
	>
		<!-- Header -->
		<Dialog.Header
			class="mx-0 flex-row items-center justify-between space-y-0 border-b border-gray-200 px-4 py-3 dark:border-gray-700"
		>
			<button
				type="button"
				onclick={handleCancel}
				class="text-base font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400"
			>
				{$t('trip-planner.cancel')}
			</button>
			<Dialog.Title class="text-base font-semibold text-gray-900 dark:text-white">
				{$t('trip-planner.trip_options')}
			</Dialog.Title>
			<button
				type="button"
				onclick={handleDone}
				class="text-base font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
			>
				{$t('trip-planner.done')}
			</button>
		</Dialog.Header>

		<!-- Content -->
		<div class="max-h-[70vh] overflow-y-auto p-4">
			<!-- Departure Time Section -->
			<div class="mb-6">
				<h3
					class="mb-2 text-xs font-medium tracking-wide text-gray-500 uppercase dark:text-gray-400"
				>
					{$t('trip-planner.departure_time')}
				</h3>
				<div class="overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-800">
					<!-- Leave Now -->
					<button
						type="button"
						class="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-200 dark:hover:bg-gray-700"
						onclick={() => selectDepartureType('now')}
					>
						<div class="flex items-center gap-3">
							<span class="text-lg">🕐</span>
							<div>
								<div class="font-medium text-gray-900 dark:text-white">
									{$t('trip-planner.leave_now')}
								</div>
							</div>
						</div>
						{#if departureType === 'now'}
							<span class="text-blue-600 dark:text-blue-400">✓</span>
						{/if}
					</button>

					<div class="mx-4 border-t border-gray-200 dark:border-gray-700"></div>

					<!-- Depart At -->
					<button
						type="button"
						class="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-200 dark:hover:bg-gray-700"
						onclick={() => selectDepartureType('departAt')}
					>
						<div class="flex items-center gap-3">
							<span class="text-lg">🚀</span>
							<div>
								<div class="font-medium text-gray-900 dark:text-white">
									{$t('trip-planner.depart_at')}
								</div>
							</div>
						</div>
						{#if departureType === 'departAt'}
							<span class="text-blue-600 dark:text-blue-400">✓</span>
						{/if}
					</button>

					<div class="mx-4 border-t border-gray-200 dark:border-gray-700"></div>

					<!-- Arrive By -->
					<button
						type="button"
						class="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-200 dark:hover:bg-gray-700"
						onclick={() => selectDepartureType('arriveBy')}
					>
						<div class="flex items-center gap-3">
							<span class="text-lg">🏁</span>
							<div>
								<div class="font-medium text-gray-900 dark:text-white">
									{$t('trip-planner.arrive_by')}
								</div>
							</div>
						</div>
						{#if departureType === 'arriveBy'}
							<span class="text-blue-600 dark:text-blue-400">✓</span>
						{/if}
					</button>
				</div>

				<!-- Time/Date Picker (shown when not "Leave Now") -->
				{#if departureType !== 'now'}
					<div class="mt-3 flex gap-2">
						<input
							type="time"
							bind:value={departureTime}
							aria-label={$t('trip-planner.departure_time')}
							class="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-hidden dark:border-gray-600 dark:bg-gray-800 dark:text-white"
						/>
						<input
							type="date"
							bind:value={departureDate}
							min={getTodayDateForInput(regionTz)}
							aria-label={$t('trip-planner.departure_date')}
							class="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-hidden dark:border-gray-600 dark:bg-gray-800 dark:text-white"
						/>
					</div>
				{/if}
			</div>

			<!-- Wheelchair Accessible Section -->
			<div class="mb-6">
				<div class="overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-800">
					<div class="flex items-center justify-between px-4 py-3">
						<div class="flex items-center gap-3">
							<span class="text-lg">♿</span>
							<div class="font-medium text-gray-900 dark:text-white">
								{$t('trip-planner.wheelchair_accessible')}
							</div>
						</div>
						<!-- Toggle Switch -->
						<button
							type="button"
							role="switch"
							aria-checked={wheelchair}
							aria-label={$t('trip-planner.wheelchair_accessible')}
							onclick={() => (wheelchair = !wheelchair)}
							class="relative h-7 w-12 rounded-full transition-colors duration-200 {wheelchair
								? 'bg-blue-600'
								: 'bg-gray-300 dark:bg-gray-600'}"
						>
							<span
								class="absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform duration-200 {wheelchair
									? 'translate-x-5'
									: 'translate-x-0'}"
							></span>
						</button>
					</div>
				</div>
				<p class="mt-2 px-1 text-xs text-gray-500 dark:text-gray-400">
					{$t('trip-planner.wheelchair_desc')}
				</p>
			</div>

			<!-- Route Optimization Section -->
			<div class="mb-6">
				<h3
					class="mb-2 text-xs font-medium tracking-wide text-gray-500 uppercase dark:text-gray-400"
				>
					{$t('trip-planner.route_optimization')}
				</h3>
				<div class="overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-800">
					<!-- Fastest Trip -->
					<button
						type="button"
						class="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-200 dark:hover:bg-gray-700"
						onclick={() => (optimize = 'fastest')}
					>
						<div class="flex items-center gap-3">
							<span class="text-lg">⏱️</span>
							<div>
								<div class="font-medium text-gray-900 dark:text-white">
									{$t('trip-planner.fastest_trip')}
								</div>
							</div>
						</div>
						{#if optimize === 'fastest'}
							<span class="text-blue-600 dark:text-blue-400">✓</span>
						{/if}
					</button>

					<div class="mx-4 border-t border-gray-200 dark:border-gray-700"></div>

					<!-- Fewest Transfers -->
					<button
						type="button"
						class="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-200 dark:hover:bg-gray-700"
						onclick={() => (optimize = 'fewestTransfers')}
					>
						<div class="flex items-center gap-3">
							<span class="text-lg">🔄</span>
							<div>
								<div class="font-medium text-gray-900 dark:text-white">
									{$t('trip-planner.fewest_transfers')}
								</div>
							</div>
						</div>
						{#if optimize === 'fewestTransfers'}
							<span class="text-blue-600 dark:text-blue-400">✓</span>
						{/if}
					</button>
				</div>
			</div>

			<!-- Walking Distance Section -->
			<div class="mb-6">
				<h3
					class="mb-2 text-xs font-medium tracking-wide text-gray-500 uppercase dark:text-gray-400"
				>
					{$t('trip-planner.walking_distance')}
				</h3>
				<div class="overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-800">
					<div class="flex items-center justify-between px-4 py-3">
						<div class="flex items-center gap-3">
							<span class="text-lg">🚶</span>
							<div class="font-medium text-gray-900 dark:text-white">
								{$t('trip-planner.max_walking_distance')}
							</div>
						</div>
						<select
							bind:value={maxWalkDistance}
							aria-label={$t('trip-planner.max_walking_distance')}
							class="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-hidden dark:border-gray-600 dark:bg-gray-700 dark:text-white"
						>
							{#each walkDistanceOptions as option (option.value)}
								<option value={option.value}>{option.label}</option>
							{/each}
						</select>
					</div>
				</div>
			</div>

			<!-- Distance Unit Section -->
			<div class="mb-2">
				<h3
					class="mb-2 text-xs font-medium tracking-wide text-gray-500 uppercase dark:text-gray-400"
				>
					{$t('trip-planner.distance_unit')}
				</h3>
				<div class="overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-800">
					<!-- Auto-detect -->
					<button
						type="button"
						class="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-200 dark:hover:bg-gray-700"
						onclick={() => handleUnitChange(null)}
					>
						<div class="flex items-center gap-3">
							<span class="text-lg">🌐</span>
							<div>
								<div class="font-medium text-gray-900 dark:text-white">
									{$t('trip-planner.unit_auto')}
								</div>
							</div>
						</div>
						{#if distanceUnit === null}
							<span class="text-blue-600 dark:text-blue-400">✓</span>
						{/if}
					</button>

					<div class="mx-4 border-t border-gray-200 dark:border-gray-700"></div>

					<!-- Metric -->
					<button
						type="button"
						class="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-200 dark:hover:bg-gray-700"
						onclick={() => handleUnitChange(UNIT_METRIC)}
					>
						<div class="flex items-center gap-3">
							<span class="text-lg">📏</span>
							<div>
								<div class="font-medium text-gray-900 dark:text-white">
									{$t('trip-planner.unit_metric')}
								</div>
							</div>
						</div>
						{#if distanceUnit === UNIT_METRIC}
							<span class="text-blue-600 dark:text-blue-400">✓</span>
						{/if}
					</button>

					<div class="mx-4 border-t border-gray-200 dark:border-gray-700"></div>

					<!-- Imperial -->
					<button
						type="button"
						class="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-200 dark:hover:bg-gray-700"
						onclick={() => handleUnitChange(UNIT_IMPERIAL)}
					>
						<div class="flex items-center gap-3">
							<span class="text-lg">📐</span>
							<div>
								<div class="font-medium text-gray-900 dark:text-white">
									{$t('trip-planner.unit_imperial')}
								</div>
							</div>
						</div>
						{#if distanceUnit === UNIT_IMPERIAL}
							<span class="text-blue-600 dark:text-blue-400">✓</span>
						{/if}
					</button>
				</div>
			</div>

			<!-- Reset to defaults -->
			<div class="mt-4 flex justify-center">
				<button
					type="button"
					onclick={handleReset}
					class="rounded text-sm font-medium text-gray-500 underline-offset-2 hover:text-gray-700 hover:underline focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-hidden dark:text-gray-400 dark:hover:text-gray-200"
				>
					{$t('trip-planner.reset_to_defaults')}
				</button>
			</div>
		</div>
	</Dialog.Content>
</Dialog.Root>
