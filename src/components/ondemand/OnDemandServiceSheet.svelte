<!-- eslint-disable svelte/block-lang -->
<!--
    @component
    Detail for one on-demand service in a bottom sheet over the map: status and
    how to book, hours, where it goes. Highlights and frames the service's zone
    while open. Status re-evaluates at its next change instant (and when the tab
    becomes visible) without refetching.

    @prop {string} serviceId - combined service id
    @prop {Function} closePane - closes the sheet
    @prop {import('$lib/types').MapProvider | null} mapProvider
    @prop {('peek'|'half'|'full')} snap - Bindable sheet detent
-->
<script>
	import { onDestroy, untrack } from 'svelte';
	import { Clock, Info, Phone, SquareArrowOutUpRight, X } from '@lucide/svelte';
	import { locale, t } from 'svelte-i18n';
	import PanelNote from '$components/PanelNote.svelte';
	import { Button } from '$components/ui/button';
	import BottomSheet from '$components/navigation/BottomSheet.svelte';
	import { keybinding } from '$lib/keybinding';
	import { sheetFitPadding } from '$lib/mapFitPadding.js';
	import {
		fetchService,
		onDemandState,
		setHighlightedService
	} from '$lib/onDemand/onDemandState.svelte.js';
	import { contactBookingRule } from '$lib/onDemand/models.js';
	import { whereSummary, serviceBounds } from '$lib/onDemand/serviceDetails.js';
	import { evaluateAvailability, TIER } from '$lib/onDemand/availability.js';
	import { formatStatus, formatBookingLine, bookingTagKey } from '$lib/onDemand/copy.js';
	import { hoursRows } from '$lib/onDemand/hours.js';
	import { scheduleAt } from '$lib/onDemand/instants.js';
	import { httpUrlOrNull } from '$lib/urls';
	import { isMapLoaded } from '$src/stores/mapStore';

	let { serviceId, closePane, mapProvider = null, snap = $bindable('half') } = $props();

	/** @type {{ kind: 'loading' } | { kind: 'ready', service: any } | { kind: 'notFound' } | { kind: 'error' }} */
	let loadState = $state({ kind: 'loading' });
	let now = $state(Temporal.Now.instant());
	let sheetElement = $state(null);
	let retryCount = $state(0);

	$effect(() => {
		const id = serviceId;
		void retryCount; // Retry re-runs this effect so every load shares its cancellation.
		let cancelled = false;
		// fetchService reads onDemandState.support; a support flip must not re-run the load.
		untrack(() => load(id, () => cancelled));
		return () => {
			cancelled = true;
		};
	});

	async function load(id, isCancelled) {
		loadState = { kind: 'loading' };
		setHighlightedService(null);
		const result = await fetchService(id, 'simplified');
		if (isCancelled()) return;
		if (!result) {
			if (onDemandState.support === 'unsupported') closePane();
			else loadState = { kind: 'error' };
			return;
		}
		if (result.notFound) {
			loadState = { kind: 'notFound' };
			return;
		}
		loadState = { kind: 'ready', service: result.service };
		setHighlightedService(result.service);
	}

	function frame(service, provider) {
		const bounds = serviceBounds(service);
		if (!bounds || !provider.fitToBounds) return;
		const padding = sheetFitPadding(sheetElement);
		provider.fitToBounds(bounds, { padding });
	}

	onDestroy(() => setHighlightedService(null));

	let service = $derived(loadState.kind === 'ready' ? loadState.service : null);

	// Frame once per service, whichever of the load and the map arrives last. On a cold
	// load the provider exists before its map does, and fitToBounds is a no-op until then.
	let framedServiceId = null;
	$effect(() => {
		const readyService = service;
		const provider = mapProvider;
		const mapReady = $isMapLoaded;
		if (!readyService || !provider || !mapReady || readyService.id === framedServiceId) return;
		framedServiceId = readyService.id;
		untrack(() => frame(readyService, provider));
	});

	let availability = $derived(service ? evaluateAvailability(service, now) : null);
	let copyContext = $derived(
		availability?.timeZone
			? { t: $t, locale: $locale ?? 'en', timeZone: availability.timeZone, now }
			: null
	);
	let contact = $derived(service ? contactBookingRule(service) : null);
	let where = $derived(service ? whereSummary(service) : null);
	let hours = $derived(
		service
			? hoursRows(service, {
					locale: $locale ?? 'en',
					today: availability?.today ?? Temporal.Now.plainDateISO()
				})
			: []
	);
	let showStatusLine = $derived(
		availability &&
			(availability.tier === TIER.OPEN_NOW ||
				availability.tier === TIER.SAME_DAY ||
				(availability.tier === TIER.UNKNOWN && availability.status.kind === 'closed'))
	);
	let statusLine = $derived(
		showStatusLine && copyContext ? formatStatus(availability.status, copyContext, 'detail') : null
	);
	let deadlineLine = $derived(
		availability?.tier === TIER.ADVANCE && copyContext
			? formatBookingLine(availability.resolution, copyContext)
			: null
	);
	let bookingLine = $derived(
		availability && copyContext
			? formatBookingLine(availability.resolution, copyContext)
			: $t('ondemand.booking_unknown')
	);
	let tagKey = $derived(availability ? bookingTagKey(availability.bookingTier) : null);
	let serviceUrl = $derived(httpUrlOrNull(service?.url));
	let bookingUrl = $derived(httpUrlOrNull(contact?.bookingUrl));
	let infoUrl = $derived(httpUrlOrNull(contact?.infoUrl));
	let moreInfoUrl = $derived(infoUrl && infoUrl !== serviceUrl ? infoUrl : null);
	let messages = $derived(
		[contact?.message, contact?.pickupMessage, contact?.dropOffMessage].filter(Boolean)
	);

	$effect(() =>
		scheduleAt(availability?.nextChangeInstant ?? null, () => (now = Temporal.Now.instant()))
	);

	$effect(() => {
		const onVisible = () => {
			if (document.visibilityState === 'visible') now = Temporal.Now.instant();
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	});

	function hoursText(row) {
		if (row.kind === 'allHours') return $t('ondemand.all_service_hours');
		if (row.kind === 'noService') return $t('ondemand.no_service');
		const suffix = (nextDay) => (nextDay ? ` ${$t('ondemand.next_day')}` : '');
		return `${row.start}${suffix(row.startNextDay)} – ${row.end}${suffix(row.endNextDay)}`;
	}
</script>

<BottomSheet bind:snap bind:element={sheetElement}>
	{#snippet header()}
		<div class="flex items-start gap-1 px-(--panel-padding) pb-3 md:pt-1.5">
			<h2
				data-panel-heading
				tabindex="-1"
				aria-live="polite"
				class="min-w-0 flex-1 text-xl leading-6.5 font-bold text-balance outline-none"
			>
				{#if service}
					{service.name}
				{:else if loadState.kind === 'loading'}
					<!-- It has the focus as soon as the sheet opens. -->
					<span class="sr-only">{$t('loading')}</span>
				{/if}
			</h2>
			<div class="-me-2.5 -mt-2 flex" use:keybinding={{ code: 'Escape', callback: closePane }}>
				<Button
					aria-label={$t('ondemand.close')}
					class="text-muted-foreground"
					onclick={closePane}
					size="icon-lg"
					variant="ghost"
				>
					<X class="size-5" />
				</Button>
			</div>
		</div>
	{/snippet}

	<div class="space-y-5 py-3">
		{#if loadState.kind === 'notFound'}
			<div class="-mx-(--panel-padding)">
				<PanelNote title={$t('ondemand.not_available')} />
			</div>
		{:else if loadState.kind === 'error'}
			<div class="-mx-(--panel-padding)">
				<PanelNote title={$t('ondemand.load_failed')}>
					<Button onclick={() => (retryCount += 1)} size="lg" variant="outline">
						{$t('ondemand.retry')}
					</Button>
				</PanelNote>
			</div>
		{:else if service}
			<section class="space-y-2">
				{#if tagKey}
					<span
						class="inline-block rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-on-time"
					>
						{$t(tagKey)}
					</span>
				{/if}
				{#if service.description}
					<p class="text-sm text-foreground">{service.description}</p>
				{/if}
				{#if statusLine}
					<p data-testid="ondemand-status" class="text-sm font-medium">
						{statusLine}
					</p>
				{/if}
				{#if contact?.phoneNumber}
					<Button href={`tel:${contact.phoneNumber}`} class="px-5" size="lg">
						<Phone class="h-4 w-4" />
						{$t('ondemand.call', { values: { phone: contact.phoneNumber } })}
					</Button>
				{:else if bookingUrl}
					<Button
						href={bookingUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="px-5"
						size="lg"
					>
						{$t('ondemand.book_online')}
					</Button>
				{/if}
			</section>

			{#if deadlineLine}
				<p data-testid="ondemand-deadline" class="flex items-start gap-2 text-sm">
					<Clock class="mt-0.5 h-4 w-4 shrink-0" />
					<span>{deadlineLine}</span>
				</p>
			{/if}

			{#if where?.show}
				<section>
					<h3 class="mb-1 text-sm font-semibold">
						{$t('ondemand.where')}
					</h3>
					<dl class="space-y-1 text-sm">
						<div>
							<dt class="font-medium">
								{$t('ondemand.service_area')}
							</dt>
							<dd class="text-muted-foreground">
								{where.serviceAreaNames.length
									? where.serviceAreaNames.join(', ')
									: $t('ondemand.zone_count', { values: { count: where.serviceAreaCount } })}
							</dd>
						</div>
						{#if where.dropOffNames?.length}
							<div>
								<dt class="font-medium">{$t('ondemand.drop_off')}</dt>
								<dd class="text-muted-foreground">{where.dropOffNames.join(', ')}</dd>
							</div>
						{/if}
					</dl>
				</section>
			{/if}

			{#if hours.length}
				<section>
					<h3 class="mb-1 text-sm font-semibold">
						{$t('ondemand.when')}
					</h3>
					<dl class="space-y-1 text-sm">
						{#each hours as row, index (index)}
							<div
								class="flex justify-between gap-4 {row.kind === 'noService'
									? 'text-muted-foreground'
									: ''}"
							>
								<dt>{row.days}</dt>
								<dd>{hoursText(row)}</dd>
							</div>
						{/each}
					</dl>
				</section>
			{/if}

			<section class="space-y-2 text-sm">
				<h3 class="font-semibold">{$t('ondemand.how_to_book')}</h3>
				<p class="flex items-start gap-2 text-foreground">
					<Clock class="mt-0.5 h-4 w-4 shrink-0" />
					<span>{bookingLine}</span>
				</p>
				{#if serviceUrl}
					<!-- external URL -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={serviceUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="flex items-center gap-2 text-link hover:underline"
					>
						<SquareArrowOutUpRight class="h-4 w-4" />
						{$t('ondemand.open_agency_website')}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
				{#if moreInfoUrl}
					<!-- external URL -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={moreInfoUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="flex items-center gap-2 text-link hover:underline"
					>
						<Info class="h-4 w-4" />
						{$t('ondemand.more_information')}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				{/if}
			</section>

			{#if messages.length}
				<footer class="space-y-1 text-xs text-muted-foreground">
					{#each messages as message, index (index)}
						<p>{message}</p>
					{/each}
				</footer>
			{/if}
		{/if}
	</div>
</BottomSheet>
