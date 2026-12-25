<script lang="ts">
	import * as Dialog from '$components/ui/dialog';
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';
	import ServiceAlertItem from './ServiceAlertItem.svelte';
	import { t, locale } from 'svelte-i18n';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import {
		orderAlertsByRelevance,
		activeWindowRange,
		normalizeSeverity,
		formatActiveWindowLabel,
		formatCauseLabel,
		formatEffectLabel
	} from '$components/service-alerts/serviceAlertsHelper';
	import type { ServiceAlert } from '$lib/types';

	interface Props {
		routeIds?: string[];
		serviceAlerts?: ServiceAlert[];
		stopId?: string | null;
	}

	const { serviceAlerts = [], stopId = null, routeIds = [] }: Props = $props();

	let isModalOpen = $state(false);
	let modalAlert = $state<ServiceAlert | null>(null);
	let isAlertsHidden = $state(false);
	let currentPage = $state(1);
	const alertsPerPage = 3;

	const region = useCurrentRegion();
	const regionTz = $derived(region.timezone);

	const relevance = $derived(orderAlertsByRelevance(serviceAlerts, { stopId, routeIds }));
	const orderedAlerts = $derived(relevance.ordered);
	const relevantCount = $derived(relevance.relevantCount);
	const showGroups = $derived(relevantCount > 0 && relevantCount < orderedAlerts.length);

	const totalPages = $derived(Math.ceil(orderedAlerts.length / alertsPerPage) || 1);
	const safeCurrentPage = $derived(Math.min(currentPage, totalPages));
	const pageStart = $derived((safeCurrentPage - 1) * alertsPerPage);

	const paginatedAlerts = $derived(orderedAlerts.slice(pageStart, pageStart + alertsPerPage));

	$effect(() => {
		void stopId;
		currentPage = 1;
	});

	$effect(() => {
		if (currentPage > totalPages) {
			currentPage = totalPages;
		}
	});

	const modalSeverity = $derived(modalAlert ? normalizeSeverity(modalAlert) : null);
	const modalWindow = $derived(modalAlert ? activeWindowRange(modalAlert) : null);
	const modalActiveLabel = $derived(formatActiveWindowLabel(modalWindow, $t, regionTz, $locale));
	const modalCause = $derived(modalAlert ? formatCauseLabel(modalAlert.reason, $t) : null);
	const modalEffect = $derived(
		modalAlert ? formatEffectLabel(modalAlert?.consequences?.[0]?.condition, $t) : null
	);

	function openModal(alert: ServiceAlert) {
		modalAlert = alert;
		isModalOpen = true;
	}

	function toggleAlerts() {
		if (isAlertsHidden) {
			isAlertsHidden = false;
			currentPage = 1;
		} else {
			isAlertsHidden = true;
		}
	}

	function goToPage(page: number) {
		currentPage = Math.max(1, Math.min(page, totalPages));
		isAlertsHidden = false;
	}
</script>

{#if orderedAlerts.length > 0}
	<div class="relative flex flex-col gap-y-1 rounded-lg bg-white p-4 dark:bg-gray-800">
		<div class="mb-2 flex items-center justify-between">
			<h3 class="font-medium text-gray-700 dark:text-white">
				{$t('service_alerts.service_alerts')} ({orderedAlerts.length})
			</h3>
			<button
				type="button"
				aria-expanded={!isAlertsHidden}
				class="text-sm font-medium text-brand-accent hover:text-brand focus:outline-hidden dark:text-brand dark:hover:text-white"
				onclick={toggleAlerts}
			>
				{isAlertsHidden ? $t('service_alerts.show') : $t('service_alerts.hide')}
			</button>
		</div>

		{#if !isAlertsHidden}
			<div class="space-y-2">
				{#each paginatedAlerts as alert, i (alert.id ?? i)}
					{@const absoluteIndex = pageStart + i}
					{#if showGroups && absoluteIndex === 0}
						<p
							class="px-1 pt-1 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400"
						>
							{$t('service_alerts.affects_this_stop')}
						</p>
					{/if}
					{#if showGroups && absoluteIndex === relevantCount}
						<p
							class="px-1 pt-2 text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400"
						>
							{$t('service_alerts.other_alerts')}
						</p>
					{/if}
					<ServiceAlertItem {alert} {openModal} />
				{/each}
			</div>

			{#if totalPages > 1}
				<div class="mt-3 flex items-center justify-center gap-4">
					<button
						type="button"
						aria-label={$t('service_alerts.previous_page')}
						class="p-1 text-gray-500 hover:text-gray-700 disabled:opacity-50 dark:text-gray-400 dark:hover:text-gray-200"
						onclick={() => goToPage(safeCurrentPage - 1)}
						disabled={safeCurrentPage === 1}
					>
						<ChevronLeft class="rotate-rtl h-4 w-4" aria-hidden="true" />
					</button>
					<span class="text-sm text-gray-700 dark:text-gray-300">
						{$t('service_alerts.page')}
						{safeCurrentPage} of {totalPages}
					</span>
					<button
						type="button"
						aria-label={$t('service_alerts.next_page')}
						class="p-1 text-gray-500 hover:text-gray-700 disabled:opacity-50 dark:text-gray-400 dark:hover:text-gray-200"
						onclick={() => goToPage(safeCurrentPage + 1)}
						disabled={safeCurrentPage === totalPages}
					>
						<ChevronRight class="rotate-rtl h-4 w-4" aria-hidden="true" />
					</button>
				</div>
			{/if}
		{/if}
	</div>
{/if}

<Dialog.Root bind:open={isModalOpen}>
	{#if modalAlert}
		<Dialog.Content class="flex max-h-[85dvh] flex-col sm:max-w-lg">
			<Dialog.Header>
				<Dialog.Title
					>{modalAlert.summary?.value || $t('service_alerts.service_alert')}</Dialog.Title
				>
				{#if modalSeverity}
					<div>
						<span
							class="rounded px-2 py-0.5 text-xs font-semibold tracking-wide uppercase
					{modalSeverity === 'severe'
								? 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200'
								: modalSeverity === 'warning'
									? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200'
									: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200'}"
						>
							{$t(`service_alerts.severity_${modalSeverity}`)}
						</span>
					</div>
				{/if}
			</Dialog.Header>
			<div class="min-h-0 space-y-4 overflow-y-auto">
				{#if !modalAlert.summary?.value}
					<p class="text-gray-500 italic dark:text-gray-400">
						{$t('service_alerts.no_summary')}
					</p>
				{/if}
				<Dialog.Description
					class={modalAlert.description?.value
						? 'text-base leading-relaxed text-gray-800 dark:text-gray-200'
						: 'text-gray-500 italic dark:text-gray-400'}
				>
					{#if modalAlert.description?.value}
						{modalAlert.description.value}
					{:else}
						{$t('service_alerts.no_description')}
					{/if}
				</Dialog.Description>
				{#if modalActiveLabel || modalCause || modalEffect}
					<dl class="space-y-2 text-sm text-gray-700 dark:text-gray-300">
						{#if modalActiveLabel}
							<div>
								<dt class="inline font-medium text-gray-500 dark:text-gray-400">
									{$t('service_alerts.active')}:
								</dt>
								<dd class="ml-1 inline">{modalActiveLabel}</dd>
							</div>
						{/if}
						{#if modalCause}
							<div>
								<dt class="inline font-medium text-gray-500 dark:text-gray-400">
									{$t('service_alerts.cause')}:
								</dt>
								<dd class="ml-1 inline">{modalCause}</dd>
							</div>
						{/if}
						{#if modalEffect}
							<div>
								<dt class="inline font-medium text-gray-500 dark:text-gray-400">
									{$t('service_alerts.effect')}:
								</dt>
								<dd class="ml-1 inline">{modalEffect}</dd>
							</div>
						{/if}
					</dl>
				{/if}
				{#if modalAlert.advice?.value}
					<div class="rounded-lg bg-blue-50 p-4 dark:bg-blue-900/20">
						<p class="text-sm font-medium text-blue-800 dark:text-blue-200">
							{$t('service_alerts.advice')}: {modalAlert.advice.value}
						</p>
					</div>
				{/if}
			</div>
		</Dialog.Content>
	{/if}
</Dialog.Root>
