<!--
	@component
	The routes at a stop, to see one of them or all. A list beside the page's content
	on a wide screen; on a phone, a button that opens the same list.
-->
<script lang="ts">
	import { Check, ChevronDown } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import { page } from '$app/stores';
	import RouteBadge from '$components/RouteBadge.svelte';
	import { Button } from '$components/ui/button';
	import { removeAgencyPrefix } from '$lib/routeUtils';
	import { routeLabel } from '$lib/stopNumber';
	import type { StopPageRoute } from '$lib/stopPage';

	interface Props {
		routes: StopPageRoute[];
		/** The one being shown, or null for all of them. */
		routeId: string | null;
	}

	let { routes, routeId }: Props = $props();

	const listId = $props.id();
	let open = $state(false);
	let trigger = $state<HTMLElement | null>(null);

	const picked = $derived(routes.find((route) => route.id === routeId));

	const badgeName = (route: StopPageRoute) => routeLabel(route) || removeAgencyPrefix(route.id);

	/** Where a route goes, as far as the agency says. */
	function summary(route: StopPageRoute): string {
		const longName = route.longName?.trim();
		const description = route.description?.trim();
		// "C-Line Rapid Ride" beside a badge that says "C Line" is no help.
		const isNameAgain = longName && letters(longName).startsWith(letters(badgeName(route)));
		return (
			(isNameAgain && description) ||
			longName ||
			description ||
			$t('route_modal_title', { values: { name: badgeName(route) } })
		);
	}
	const letters = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

	function handlePick() {
		if (!open) return;
		open = false;
		// The list that had the focus is gone.
		trigger?.focus();
	}
</script>

{#snippet badge(route: StopPageRoute)}
	<RouteBadge
		shortName={badgeName(route)}
		color={route.color}
		textColor={route.textColor}
		routeType={route.type}
	/>
{/snippet}

{#snippet option(route: StopPageRoute | null)}
	{@const current = (route?.id ?? null) === routeId}
	<li>
		<!-- A link, so that it works before the page's code has loaded. -->
		<Button
			aria-current={current ? 'true' : undefined}
			class="w-full justify-start gap-3 ps-2 pe-2.5 {current
				? 'font-semibold'
				: 'font-normal text-muted-foreground'}"
			data-sveltekit-keepfocus
			data-sveltekit-noscroll
			data-sveltekit-replacestate
			href={route
				? `${$page.url.pathname}?route=${encodeURIComponent(route.id)}`
				: $page.url.pathname}
			onclick={handlePick}
			size="lg"
			variant={current ? 'secondary' : 'ghost'}
		>
			{#if route}
				{@render badge(route)}
				<span class="min-w-0 flex-1 truncate text-start" title={summary(route)}>
					{summary(route)}
				</span>
			{:else}
				<span class="min-w-0 flex-1 truncate ps-1 text-start">{$t('search.all_routes')}</span>
			{/if}
			{#if current}<Check class="size-4.5 text-link" />{/if}
		</Button>
	</li>
{/snippet}

<Button
	bind:ref={trigger}
	aria-controls={listId}
	aria-expanded={open}
	class="mt-2.5 h-12 w-full justify-start gap-2.5 ps-2 pe-3 text-[15px] font-semibold md:hidden"
	onclick={() => (open = !open)}
	variant="outline"
>
	<span class="sr-only">{$t('routes')}:</span>
	{#if picked}{@render badge(picked)}{/if}
	<span class="min-w-0 flex-1 truncate ps-1 text-start">
		{picked ? summary(picked) : $t('search.all_routes')}
	</span>
	<ChevronDown class="text-muted-foreground {open ? 'rotate-180' : ''}" />
</Button>
<ul
	id={listId}
	aria-label={$t('routes')}
	class="-mx-2 mt-2 flex-col md:mt-3.5 md:flex {open ? 'flex' : 'hidden'}"
>
	{@render option(null)}
	{#each routes as route (route.id)}
		{@render option(route)}
	{/each}
</ul>
