<script lang="ts">
	import { locale, t } from 'svelte-i18n';
	import { Button } from '$components/ui/button';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import type { ServiceAlert } from '$lib/types';
	import { httpUrlOrNull } from '$lib/urls';
	import {
		activeWindowRange,
		formatActiveWindowLabel,
		formatCauseLabel,
		formatEffectLabel,
		normalizeSeverity
	} from './serviceAlertsHelper';
	import { SEVERITY_ICON } from './severityIcon';

	let { alert }: { alert: ServiceAlert } = $props();

	const region = useCurrentRegion();
	const severity = $derived(normalizeSeverity(alert));
	const Icon = $derived(SEVERITY_ICON[severity].icon);
	const url = $derived(httpUrlOrNull(alert.url?.value?.trim()));
	const facts = $derived(
		[
			{
				label: $t('service_alerts.active'),
				value: formatActiveWindowLabel(activeWindowRange(alert), $t, region.timezone, $locale)
			},
			{ label: $t('service_alerts.cause'), value: formatCauseLabel(alert.reason, $t) },
			{
				label: $t('service_alerts.effect'),
				value: formatEffectLabel(alert.consequences?.[0]?.condition, $t)
			}
		].filter(({ value }) => value)
	);
</script>

<div class="space-y-4 px-(--panel-padding) pt-4 pb-5">
	<p class="flex items-center gap-2 text-sm font-semibold">
		<Icon class="size-4 {SEVERITY_ICON[severity].color}" aria-hidden="true" />
		{$t(`service_alerts.severity_${severity}`)}
	</p>
	<p
		class="text-base whitespace-pre-line {alert.description?.value ? '' : 'text-muted-foreground'}"
	>
		{alert.description?.value || $t('service_alerts.no_description')}
	</p>
	{#if facts.length}
		<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
			{#each facts as { label, value } (label)}
				<dt class="text-muted-foreground">{label}</dt>
				<dd>{value}</dd>
			{/each}
		</dl>
	{/if}
	{#if alert.advice?.value}
		<div class="rounded-lg bg-muted p-3.5 text-sm">
			<p class="font-semibold">{$t('service_alerts.advice')}</p>
			<p>{alert.advice.value}</p>
		</div>
	{/if}
	{#if url}
		<Button href={url} target="_blank" rel="noopener noreferrer" variant="outline">
			{$t('service_alerts.more_info')}
		</Button>
	{/if}
</div>
