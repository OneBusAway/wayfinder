<!-- eslint-disable svelte/block-lang -->
<!--
    @component
    On-demand services available at a stop. Fetches each of the stop's
    onDemandServiceIds once per id set (the arrivals poll re-renders the stop
    every 30 s without refetching). A service that fails to load is left out;
    the card never shows an error because the arrivals are the page.

    @prop {Object} stop - OBA stop; reads stop.onDemandServiceIds
    @prop {(id: string) => void} [onSelectService] - opens the service in place (map sheet); links navigate otherwise
    @prop {Array} services - Bindable; the services that loaded
-->
<script>
	import { untrack } from 'svelte';
	import { Phone } from '@lucide/svelte';
	import { locale, t } from 'svelte-i18n';
	import { Button } from '$components/ui/button';
	import { fetchService, onDemandState } from '$lib/onDemand/onDemandState.svelte.js';
	import { contactBookingRule, onDemandServiceIds } from '$lib/onDemand/models.js';
	import { evaluateAvailability, sortByAvailability } from '$lib/onDemand/availability.js';
	import { formatStatus } from '$lib/onDemand/copy.js';
	import { minInstant, scheduleAt } from '$lib/onDemand/instants.js';
	import { onDemandServicePath } from '$lib/urls';

	let { stop, onSelectService = null, services = $bindable([]) } = $props();

	let now = $state(Temporal.Now.instant());
	let idsKey = $derived([...onDemandServiceIds(stop)].sort().join('|'));
	let isSupported = $derived(onDemandState.support !== 'unsupported');

	$effect(() => {
		const key = idsKey;
		services = [];
		if (!key || !isSupported) return;
		let cancelled = false;
		// fetchService reads onDemandState.support; only the id set and support verdict may re-run this.
		untrack(() => loadServices(key.split('|'), () => cancelled));
		return () => {
			cancelled = true;
		};
	});

	async function loadServices(ids, isCancelled) {
		const results = await Promise.all(ids.map((id) => fetchService(id, 'none')));
		if (isCancelled()) return;
		services = results.filter((result) => result?.service).map((result) => result.service);
	}

	let rows = $derived(
		sortByAvailability(
			services.map((service) => ({ service, availability: evaluateAvailability(service, now) })),
			$locale ?? undefined
		)
	);

	$effect(() => {
		const next = minInstant(rows.map((row) => row.availability.nextChangeInstant));
		return scheduleAt(next, () => (now = Temporal.Now.instant()));
	});

	function statusLine(availability) {
		if (!availability.timeZone) return null;
		const ctx = { t: $t, locale: $locale ?? 'en', timeZone: availability.timeZone, now };
		return formatStatus(availability.status, ctx, 'row');
	}

	function select(event, id) {
		if (!onSelectService) return;
		event.preventDefault();
		onSelectService(id);
	}
</script>

{#if isSupported && rows.length}
	<section class="-mx-(--panel-padding) border-t border-border pt-3.5">
		<h3 class="px-(--panel-padding) pb-2 text-sm font-semibold text-muted-foreground">
			{$t('ondemand.card_title')}
		</h3>
		<ul>
			{#each rows as { service, availability } (service.id)}
				{@const phone = contactBookingRule(service)?.phoneNumber}
				{@const status = statusLine(availability)}
				<li class="flex items-center border-t border-border pe-1.5 md:pe-2.5">
					<!-- FIXME: navigation path not built with resolve() -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={onDemandServicePath(service.id)}
						onclick={(event) => select(event, service.id)}
						class="flex min-h-14 min-w-0 flex-1 flex-col justify-center gap-0.5 px-(--panel-padding) py-2 transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					>
						<span class="text-base leading-snug font-medium">{service.name}</span>
						{#if status}
							<span class="text-sm text-muted-foreground">{status}</span>
						{/if}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{#if phone}
						<Button
							href={`tel:${phone}`}
							aria-label={$t('ondemand.call', { values: { phone } })}
							class="text-link"
							size="icon-lg"
							variant="ghost"
						>
							<Phone class="size-5" />
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}
