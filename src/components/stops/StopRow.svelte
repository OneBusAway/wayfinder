<!--
	@component
	A stop in a list, with the routes that stop there and the next one due. Looks
	that up itself, and keeps it current while it's on screen.
-->
<script lang="ts" module>
	import type { ListedRoute } from '$lib/routeHeading';

	interface ListedStop {
		id: string;
		name: string;
		code?: string | null;
		direction?: string | null;
		routes?: ListedRoute[] | null;
	}
</script>

<script lang="ts" generics="Stop extends ListedStop">
	import type { ArrivalAndDepartureListResponse } from 'onebusaway-sdk/resources/arrival-and-departure';
	import { untrack } from 'svelte';
	import { t } from 'svelte-i18n';
	import StopSignIcon from '$components/icons/StopSignIcon.svelte';
	import RouteBadge from '$components/RouteBadge.svelte';
	import TimeSourceIcon from '$components/TimeSourceIcon.svelte';
	import { delayTextClass } from '$lib/arrivalTimes';
	import { useHomeMemory } from '$lib/homeMemory';
	import { nextArrivalFrom } from '$lib/nextArrival';
	import { fetchInTurn } from '$lib/requestQueue';
	import { compareRoutes } from '$lib/routeUtils';
	import { routeBadgeName } from '$lib/stopNumber';
	import { stopSubtitle } from '$lib/utils';

	interface Props {
		stop: Stop;
		/** How far away it is, when that's known. */
		distance?: string | null;
		/** Set to leave the server to something more pressing for now. */
		isWaiting?: boolean;
		onclick: (stop: Stop) => void;
	}

	let { stop, distance = null, isWaiting = false, onclick }: Props = $props();

	const TICK_MS = 30_000;
	const REFRESH_MS = 60_000;
	/** Past this, times that couldn't be refreshed say too little to show. */
	const MAX_AGE_MS = 180_000;
	const MAX_BADGES = 7;

	const memory = useHomeMemory();
	const seen = untrack(() => memory?.arrivals.get(stop.id));
	let response = $state.raw<ArrivalAndDepartureListResponse | null>(seen?.response ?? null);
	let loadedAt = $state(seen?.loadedAt ?? 0);
	let now = $state(Date.now());
	let element: HTMLElement | null = $state(null);
	let isOnScreen = $state(false);
	/** When it asked for what it has. Not reactive. */
	let requestedAt = seen?.requestedAt ?? 0;

	$effect(() => {
		if (!element) return;
		const observer = new IntersectionObserver((entries) => {
			isOnScreen = entries.at(-1)?.isIntersecting ?? false;
		});
		observer.observe(element);
		return () => observer.disconnect();
	});

	$effect(() => {
		if (!isOnScreen || isWaiting) return;
		const { id } = stop;
		const url = `/api/oba/arrivals-and-departures-for-stop/${id}`;
		const abortController = new AbortController();

		let isLoading = false;

		async function load() {
			const startedAt = Date.now();
			isLoading = true;
			try {
				const answer = await fetchInTurn(url, abortController.signal);
				if (!answer.ok) throw new Error(`Status ${answer.status}`);
				const body = await answer.json();
				if (abortController.signal.aborted) return;
				response = body;
				requestedAt = startedAt;
				now = loadedAt = Date.now();
				memory?.arrivals.set(id, { response: body, requestedAt, loadedAt });
			} catch (error) {
				// The row still opens the stop, which reports what's wrong.
				if (!abortController.signal.aborted) {
					console.warn(`Could not load the next arrival at ${stop.id}:`, error);
				}
			} finally {
				isLoading = false;
			}
		}

		const refresh = () => {
			// Reading `now` here would run the effect again at every tick, and call off a
			// request still waiting for its turn.
			const time = Date.now();
			now = time;
			if (!document.hidden && !isLoading && time - requestedAt >= REFRESH_MS) load();
		};
		refresh();
		const interval = setInterval(refresh, TICK_MS);
		// Nothing is loaded while hidden, so what's shown is old when the rider comes back.
		document.addEventListener('visibilitychange', refresh);
		return () => {
			clearInterval(interval);
			document.removeEventListener('visibilitychange', refresh);
			abortController.abort();
		};
	});

	const next = $derived(now - loadedAt < MAX_AGE_MS ? nextArrivalFrom(response, now) : null);
	const color = $derived.by(() => {
		if (!next?.isPredicted) return 'text-muted-foreground';
		return next.isHeadway ? 'text-foreground' : delayTextClass(next.delay);
	});
	const status = $derived.by(() => {
		if (!next || (next.isPredicted && next.isHeadway)) return '';
		if (!next.isPredicted) return $t('status.scheduled');
		if (next.delay === 0) return $t('status.on_time');
		return $t(
			next.delay > 0 ? 'status.late_without_arrive_depart' : 'status.early_without_arrive_depart',
			{ values: { delay: Math.abs(next.delay) } }
		);
	});

	const routeName = $derived.by(() => {
		const name = next?.routeName ?? '';
		return /^\d+$/.test(name) ? $t('route_modal_title', { values: { name } }) : name;
	});

	// A saved stop only has the ids of its routes, so they come with its arrivals.
	const routes = $derived.by((): ListedRoute[] => {
		if (stop.routes?.length) return stop.routes;
		const { stops = [], routes = [] } = response?.data?.references ?? {};
		const ids = new Set(stops.find(({ id }) => id === stop.id)?.routeIds);
		return routes.filter(({ id }) => ids.has(id));
	});
	const sortedRoutes = $derived([...routes].sort(compareRoutes));
	const subtitle = $derived([stopSubtitle(stop, $t), distance].filter(Boolean).join(', '));
</script>

<button
	bind:this={element}
	data-opens={`stop:${stop.id}`}
	type="button"
	onclick={() => onclick(stop)}
	class="flex min-h-15 w-full items-center gap-3.5 border-t border-border px-(--panel-padding) py-2.5 text-start transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
>
	<StopSignIcon stop={{ direction: stop.direction, routes }} />
	<!-- The spaces keep the parts of the button's name apart. -->
	<span class="flex min-w-0 flex-1 flex-col gap-px">
		<span class="text-base leading-snug font-semibold text-foreground">{stop.name}&#32;</span>
		<span class="text-sm text-muted-foreground">{subtitle}&#32;</span>
		{#if sortedRoutes.length > 0}
			<span class="flex flex-wrap items-center gap-1 pt-1">
				{#each sortedRoutes.slice(0, MAX_BADGES) as route (route.id)}
					<RouteBadge
						shortName={routeBadgeName(route)}
						color={route.color}
						textColor={route.textColor}
						routeType={route.type}
						size="sm"
					/>{/each}
				{#if sortedRoutes.length > MAX_BADGES}
					<span class="text-xs font-semibold text-muted-foreground"
						>+{sortedRoutes.length - MAX_BADGES}</span
					>
				{/if}
			</span>
		{/if}
	</span>
	{#if next}
		<span
			data-testid="next-arrival"
			class="flex max-w-24 flex-none flex-col items-end text-end text-[13px] leading-[18px]"
		>
			<span
				class="flex items-start gap-1 text-lg leading-6 font-semibold whitespace-nowrap tabular-nums {color}"
			>
				{#if next.minutes === 0}
					<span class="inline-block first-letter:uppercase">{$t('time.now')}</span>
				{:else}
					<bdi>{next.minutes} {$t('time.min')}</bdi>
				{/if}
				<span class="pt-1"><TimeSourceIcon isLive={next.isPredicted} /></span>
			</span>
			<!-- The icon already says that a time is only the scheduled one. -->
			{#if status}
				<span
					aria-hidden={next.isPredicted ? undefined : 'true'}
					class="inline-block first-letter:uppercase {color}">{status}</span
				>
			{/if}
			{#if routeName}
				<span class="line-clamp-2 text-muted-foreground"> {routeName}</span>
			{/if}
		</span>
	{/if}
</button>
