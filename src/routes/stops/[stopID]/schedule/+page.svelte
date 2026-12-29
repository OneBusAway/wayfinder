<script lang="ts">
	import { t } from 'svelte-i18n';
	import { page } from '$app/stores';
	import DatePicker from '$components/DatePicker.svelte';
	import PanelNote from '$components/PanelNote.svelte';
	import SkeletonRows from '$components/SkeletonRows.svelte';
	import RouteScheduleRow from '$components/schedule-for-stop/RouteScheduleRow.svelte';
	import StopPage from '$components/stops/StopPage.svelte';
	import * as Accordion from '$components/ui/accordion';
	import { Button } from '$components/ui/button';
	import { getWeekStartsOn } from '$config/calendarConfig';
	import { minutesIntoServiceDay } from '$lib/departureBoard';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import {
		dateToServiceDay,
		fetchScheduleForStop,
		getRouteSchedules,
		type RouteSchedule,
		serviceDayToDate
	} from '$lib/scheduleForStop';
	import { pickedRouteId } from '$lib/stopPage';

	let { data } = $props();

	const region = useCurrentRegion();
	const regionTz = $derived(region.timezone);

	// Today's schedules come from the server, already grouped. Other dates
	// replace them here in the browser only, so a refresh always starts from today.
	let selectedDate: Date = $derived(serviceDayToDate(data.serviceDay));

	// Null when a request for another date fails.
	let schedules: RouteSchedule[] | null = $derived(data.schedules);
	let loading = $state(false);

	// Aborted when a newer date is requested so a slow response for an older
	// date can't overwrite the current one.
	let scheduleRequestController: AbortController | null = null;

	// New `data` (another stop) resets the date and schedule above, so a date
	// still loading for the old data is stale. Leaving the page cancels it too.
	$effect(() => {
		void data;
		return () => {
			scheduleRequestController?.abort();
			loading = false;
		};
	});

	// The stop doesn't vary by date, so it comes from the server's data, which a
	// failed request for another date can't clear.
	const stop = $derived(data.stop);
	const stopId = $derived(data.stopId);

	const routeId = $derived(pickedRouteId($page.url, stop.routeIds));
	const rows = $derived(
		(schedules ?? [])
			.filter((schedule) => !routeId || schedule.route.id === routeId)
			// Two directions of a route can go by the same name.
			.map((schedule, index) => ({ key: `${schedule.route.id} ${index}`, schedule }))
	);

	// A row that has the page to itself starts open. Another date, stop or route starts over.
	let openRows: string[] = $derived(rows.length === 1 ? [rows[0].key] : []);
	const allOpen = $derived(openRows.length === rows.length);

	const CLOCK_TICK_MS = 10_000;
	let now = $state(Date.now());
	$effect(() => {
		const clock = setInterval(() => (now = Date.now()), CLOCK_TICK_MS);
		return () => clearInterval(clock);
	});
	// The day the rows are for, which while another date loads isn't the selected one.
	let shownDay: string = $derived(data.serviceDay);
	const nowMinute = $derived(minutesIntoServiceDay(shownDay, now, regionTz));

	function selectDate(date: Date) {
		selectedDate = date;
		loadSchedule(dateToServiceDay(date));
	}

	async function loadSchedule(serviceDay: string) {
		scheduleRequestController?.abort();
		const requestController = new AbortController();
		scheduleRequestController = requestController;
		loading = true;
		try {
			const result = await fetchScheduleForStop(fetch, stopId, serviceDay, {
				signal: requestController.signal
			});
			if (requestController.signal.aborted) return;
			schedules = getRouteSchedules(result, serviceDay, regionTz);
			shownDay = serviceDay;
		} catch (error) {
			if (requestController.signal.aborted) return;
			console.error('Error fetching schedules:', error);
			// Don't leave the previous date's schedules looking current.
			schedules = null;
		} finally {
			if (scheduleRequestController === requestController) {
				loading = false;
			}
		}
	}
</script>

<svelte:head>
	<title>{stop.name} - {$t('schedule_for_stop.route_schedules')}</title>
	<link
		rel="manifest"
		href="/api/manifest?start=/stops/{encodeURIComponent(stopId)}/schedule&name={encodeURIComponent(
			stop.name
		)}"
	/>
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-status-bar-style" content="default" />
	<meta name="apple-mobile-web-app-title" content={stop.name} />
</svelte:head>

<StopPage current="schedule" {stop} routes={data.routes ?? []} {routeId}>
	<div
		class="flex flex-wrap items-center justify-between gap-2 border-b border-border px-(--panel-padding) py-3"
	>
		<DatePicker
			bind:value={() => selectedDate, selectDate}
			class="h-11 w-44"
			timeZone={regionTz}
			weekStartsOn={getWeekStartsOn()}
		/>
		<!-- It says "all routes", which beside one picked route would read as going back to them. -->
		{#if rows.length > 1 && !routeId}
			<Button
				class="-me-3 px-3 font-semibold text-link"
				disabled={loading}
				onclick={() => (openRows = allOpen ? [] : rows.map(({ key }) => key))}
				size="lg"
				variant="ghost"
			>
				{allOpen
					? $t('schedule_for_stop.collapse_all_routes')
					: $t('schedule_for_stop.show_all_routes')}
			</Button>
		{/if}
	</div>

	<div aria-busy={loading}>
		{#if rows.length}
			<!-- While another date loads, these stay in place, dimmed, until its schedules arrive. -->
			<div
				class="transition-opacity {loading ? 'opacity-50' : ''}"
				data-testid="route-schedules"
				inert={loading}
			>
				{#key schedules}
					<Accordion.Root type="multiple" bind:value={openRows}>
						{#each rows as { key, schedule } (key)}
							<RouteScheduleRow {schedule} value={key} open={openRows.includes(key)} {nowMinute} />
						{/each}
					</Accordion.Root>
				{/key}
			</div>
		{:else if loading}
			<div class="-mt-px"><SkeletonRows count={4} /></div>
		{:else if !schedules}
			<!-- Only a failed request for another date leaves no schedule. -->
			<div role="alert">
				<PanelNote
					title={$t('schedule_for_stop.schedules_load_failed')}
					hint={$t('arrivals.check_connection')}
				>
					<Button
						onclick={() => loadSchedule(dateToServiceDay(selectedDate))}
						size="lg"
						variant="outline"
					>
						{$t('search.retry')}
					</Button>
				</PanelNote>
			</div>
		{:else}
			<PanelNote title={$t('schedule_for_stop.no_schedules_available')} />
		{/if}
	</div>
</StopPage>
