<!--
	@component
	Why a stop has no live times, an old schedule or none, and whose problem it is.
	Only in Pocket mode, whose relay knows. Shows nothing when all is well, or when
	there is no answer.
-->
<script lang="ts">
	import { Info } from '@lucide/svelte';
	import { t } from 'svelte-i18n';
	import { isolate } from '$lib/bidi';
	import {
		messagesFor,
		problemsAtStop,
		readProblems,
		type ArrivalNow,
		type FeedProblem
	} from '$lib/pocket/feedProblems';
	import { splitId } from '$lib/pocket/ids';
	import { pocketModeEnabled } from '$lib/pocket/mode';

	interface Props {
		stopId: string;
		/** The routes that serve the stop. */
		routeIds: readonly string[];
		/** The one the rider picked, if any. */
		pickedRouteId?: string | null;
		/** Every arrival at the stop, not only the picked route's. */
		arrivals: readonly ArrivalNow[];
		/**
		 * When the arrivals were fetched, in ms, or null while they still are. The relay
		 * learns what is wrong with live times by fetching them for riders, so it is
		 * asked after each time. They are judged as of then: by the clock, arrivals that
		 * can't be updated would come due and be blamed on an agency by an old answer.
		 */
		updatedAt: number | null;
	}

	let { stopId, routeIds, pickedRouteId = null, arrivals, updatedAt }: Props = $props();

	const regionId = $derived(pocketModeEnabled() ? splitId(stopId)?.regionId : undefined);
	let answer = $state.raw<{ regionId: string; problems: FeedProblem[] } | null>(null);
	const problems = $derived(
		updatedAt !== null && answer && answer.regionId === regionId
			? problemsAtStop(answer.problems, { routeIds, pickedRouteId, arrivals, now: updatedAt })
			: []
	);

	async function ask(regionId: string, signal: AbortSignal) {
		let problems: FeedProblem[] = [];
		try {
			const response = await fetch(`/api/pocket/problems?region=${regionId}`, { signal });
			if (response.ok) problems = readProblems(await response.json());
		} catch {
			// The arrivals are what the rider came for, and they say when they fail.
		}
		if (!signal.aborted) answer = { regionId, problems };
	}

	$effect(() => {
		if (!regionId || updatedAt === null) return;
		const controller = new AbortController();
		ask(regionId, controller.signal);
		return () => controller.abort();
	});
</script>

{#if problems.length > 0}
	<ul class="border-t border-border" data-testid="feed-problems">
		<!-- By index: nothing promises that the relay names a feed and code only once. -->
		{#each problems as problem, index (index)}
			{@const messages = messagesFor(problem)}
			<li class="flex items-start gap-2 px-(--panel-padding) py-3 text-sm text-muted-foreground">
				<Info class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
				{#if messages}
					<p>
						{messages
							.map((message) => $t(message, { values: { name: isolate(problem.name) } }))
							.join(' ')}
					</p>
				{:else}
					<p lang="en" dir="auto">{problem.text}</p>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
