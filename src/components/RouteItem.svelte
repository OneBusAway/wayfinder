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
		disabled?: boolean;
		isLoading?: boolean;
		/** Called as the pointer or the focus comes to the route, and as it leaves. */
		onpoint?: (isPointed: boolean) => void;
	}

	let { route, onclick, action, disabled = false, isLoading = false, onpoint }: Props = $props();

	const heading = $derived(routeHeading(route, $t));
</script>

<ListRow
	title={heading.title}
	subtitle={heading.subtitle}
	{action}
	{disabled}
	{isLoading}
	{onpoint}
	opens={`route:${route.id}`}
	onclick={() => onclick(route)}
>
	{#snippet leading()}
		<RouteBadge
			shortName={heading.shortName}
			color={route.color}
			textColor={route.textColor}
			routeType={route.type}
		/>
	{/snippet}
</ListRow>
