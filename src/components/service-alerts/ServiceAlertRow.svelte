<!--
	@component
	A service alert in a list, led by how bad it is.
-->
<script lang="ts">
	import { ChevronRight } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import ListRow from '$components/ListRow.svelte';
	import type { ServiceAlert } from '$lib/types';
	import { normalizeSeverity } from './serviceAlertsHelper';
	import { SEVERITY_ICON } from './severityIcon';

	interface Props {
		alert: ServiceAlert;
		title: string;
		subtitle?: string | null;
		onclick: () => void;
		compact?: boolean;
	}

	let { alert, title, subtitle, onclick, compact = false }: Props = $props();

	const severity = $derived(normalizeSeverity(alert));
	const Icon = $derived(SEVERITY_ICON[severity].icon);
</script>

<ListRow {title} {subtitle} {onclick} {compact}>
	{#snippet leading()}
		<Icon class="size-5 {SEVERITY_ICON[severity].color}" aria-hidden="true" />
		<span class="sr-only">{$t(`service_alerts.severity_${severity}`)}&#32;</span>
	{/snippet}
	{#snippet trailing()}
		<ChevronRight class="rotate-rtl size-4 flex-none text-muted-foreground" aria-hidden="true" />
	{/snippet}
</ListRow>
