<!--
	@component
	The routes at a stop, to see one of them or all. A list beside the page's content
	on a wide screen; on a phone, a button that opens the same list.
-->
<script lang="ts">
	import { Check, ChevronDown } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import RouteBadge from '$components/RouteBadge.svelte';
	import { Button } from '$components/ui/button';
	import { routeHeading, type ListedRoute } from '$lib/routeHeading';
	import { isLongRouteName } from '$lib/routeUtils';
	import { routeBadgeName } from '$lib/stopNumber';

	interface Props {
		routes: ListedRoute[];
		/** The one being shown, or null for all of them. */
		routeId: string | null;
		/** The page's address for one of them, or for all. */
		routeHref: (routeId: string | null) => string;
	}

	let { routes, routeId, routeHref }: Props = $props();

	const listId = $props.id();
	let open = $state(false);
	let trigger = $state<HTMLElement | null>(null);

	const picked = $derived(routes.find((route) => route.id === routeId));

	/** Where a route goes, as far as the agency says. */
	function summary(route: ListedRoute): string {
		const name = routeBadgeName(route);
		const description = route.description?.trim();
		// "C-Line Rapid Ride" beside a badge that says "C Line" is no help.
		if (!startsWithName(route.longName, name) || !description) return routeHeading(route, $t).title;
		// A name that is too long for the badge leaves only an icon there.
		return isLongRouteName(name) ? `${name} - ${description}` : description;
	}

	/** Whether a long name opens with the short one as whole words, however it's punctuated. */
	function startsWithName(longName: string | null | undefined, name: string): boolean {
		const letters = name.match(/[\p{L}\p{N}]/gu) ?? [];
		// "Eastgate" doesn't say "E" again, nor "10th Ave" say "1".
		const pattern = `^[^\\p{L}\\p{N}]*${letters.join('[^\\p{L}\\p{N}]*')}(?![\\p{L}\\p{N}])`;
		return new RegExp(pattern, 'iu').test(longName ?? '');
	}

	function handlePick() {
		if (!open) return;
		open = false;
		// The list that had the focus is gone.
		trigger?.focus();
	}
</script>

{#snippet badge(route: ListedRoute)}
	<RouteBadge
		shortName={routeBadgeName(route)}
		color={route.color}
		textColor={route.textColor}
		routeType={route.type}
	/>
{/snippet}

{#snippet option(route: ListedRoute | null)}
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
			href={routeHref(route?.id ?? null)}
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
