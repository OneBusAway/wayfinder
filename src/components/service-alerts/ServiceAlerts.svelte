<!--
	@component
	One row for all the alerts at a stop. A single alert opens to its details; several
	open as a list, those about this stop or its routes first.
-->
<script lang="ts">
	import { ChevronLeft } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import { Button } from '$components/ui/button';
	import * as Dialog from '$components/ui/dialog';
	import type { ServiceAlert } from '$lib/types';
	import ServiceAlertDetails from './ServiceAlertDetails.svelte';
	import ServiceAlertRow from './ServiceAlertRow.svelte';
	import { orderAlertsByRelevance } from './serviceAlertsHelper';

	interface Props {
		serviceAlerts?: ServiceAlert[];
		stopId?: string | null;
		routeIds?: string[];
	}

	const { serviceAlerts = [], stopId = null, routeIds = [] }: Props = $props();

	let isOpen = $state(false);
	/** The alert being read, or null for the list. Alerts refreshed meanwhile don't change it. */
	let shown = $state.raw<ServiceAlert | null>(null);

	const relevance = $derived(orderAlertsByRelevance(serviceAlerts, { stopId, routeIds }));
	const alerts = $derived(relevance.ordered);
	const isSingle = $derived(alerts.length === 1);
	const canGoBack = $derived(shown !== null && alerts.length > 1);
	const groups = $derived.by(() => {
		const relevant = alerts.slice(0, relevance.relevantCount);
		const others = alerts.slice(relevance.relevantCount);
		if (!relevant.length || !others.length) return [{ heading: null, alerts }];
		return [
			{ heading: $t('service_alerts.affects_this_stop'), alerts: relevant },
			{ heading: $t('service_alerts.other_alerts'), alerts: others }
		];
	});

	$effect.pre(() => {
		void stopId;
		isOpen = false;
	});

	// Every alert on the list can expire while it's open.
	$effect.pre(() => {
		if (!alerts.length && !shown) isOpen = false;
	});

	const headline = (alert: ServiceAlert) =>
		alert.summary?.value || alert.description?.value || $t('service_alerts.service_alert');

	function open() {
		shown = isSingle ? alerts[0] : null;
		isOpen = true;
	}
</script>

{#if alerts.length}
	<ServiceAlertRow
		alert={alerts[0]}
		title={isSingle
			? $t('service_alerts.service_alert')
			: $t('service_alerts.count', { values: { count: alerts.length } })}
		subtitle={headline(alerts[0])}
		onclick={open}
	/>
{/if}

<Dialog.Root bind:open={isOpen}>
	<Dialog.Content class="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
		<Dialog.Header
			class="mx-0 flex-row items-start gap-1 py-4 pe-12 {canGoBack
				? 'ps-2'
				: 'ps-(--panel-padding)'}"
		>
			{#if canGoBack}
				<Button
					aria-label={$t('sheet.back')}
					class="-my-2.5"
					onclick={() => (shown = null)}
					size="icon-lg"
					variant="ghost"
				>
					<ChevronLeft class="rotate-rtl size-5" />
				</Button>
			{/if}
			<Dialog.Title class="text-lg leading-snug font-bold">
				{shown
					? shown.summary?.value || $t('service_alerts.service_alert')
					: $t('service_alerts.service_alerts')}
			</Dialog.Title>
		</Dialog.Header>
		<div class="min-h-0 overflow-y-auto">
			{#if shown}
				<ServiceAlertDetails alert={shown} />
			{:else}
				{#each groups as { heading, alerts: grouped } (heading)}
					{#if heading}
						<h3 class="px-(--panel-padding) pt-4 pb-2 text-sm font-semibold text-muted-foreground">
							{heading}
						</h3>
					{/if}
					{#each grouped as alert, i (alert.id ?? i)}
						<ServiceAlertRow
							{alert}
							compact
							title={headline(alert)}
							onclick={() => (shown = alert)}
						/>
					{/each}
				{/each}
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
