<!--
	@component
	A route in a list: its badge, and where it goes.
-->
<script lang="ts" generics="Route extends ListedRoute">
	import type { Snippet } from 'svelte';
	import { t } from 'svelte-i18n';
	import ListRow from '$components/ListRow.svelte';
	import RouteBadge from '$components/RouteBadge.svelte';
	import { type ListedRoute, routeHeading } from '$lib/routeHeading';

	interface Props {
		route: Route;
		onclick: (route: Route) => void;
		action?: Snippet;
	}

	let { route, onclick, action }: Props = $props();

	const heading = $derived(routeHeading(route, $t));
</script>

<ListRow title={heading.title} subtitle={heading.subtitle} {action} onclick={() => onclick(route)}>
	{#snippet leading()}
		<RouteBadge
			shortName={heading.shortName}
			color={route.color}
			textColor={route.textColor}
			routeType={route.type}
		/>
	{/snippet}
</ListRow>
