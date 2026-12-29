<script lang="ts">
	import * as Accordion from '$components/ui/accordion';
	import type { RouteSchedule } from '$lib/scheduleForStop';
	import RouteScheduleRow from '../RouteScheduleRow.svelte';

	interface Props {
		schedule: RouteSchedule;
		nowMinute: number | null;
		open?: boolean;
	}

	let { schedule, nowMinute, open = true }: Props = $props();
</script>

<Accordion.Root type="multiple" value={open ? ['row'] : []}>
	<RouteScheduleRow {schedule} {nowMinute} {open} value="row" />
</Accordion.Root>
