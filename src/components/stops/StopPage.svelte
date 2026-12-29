<!--
	@component
	The frame of a stop's own pages: the stop on one side, and on the other tabs
	for its arrivals and its schedule. One above the other on a phone.
-->
<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import { t } from 'svelte-i18n';
	import StopPageHeader from '$components/stops/StopPageHeader.svelte';
	import TabContainer from '$components/tabs/TabContainer.svelte';
	import TabLink from '$components/tabs/TabLink.svelte';
	import { stopPagePath } from '$lib/stopPage';

	interface Props extends Omit<ComponentProps<typeof StopPageHeader>, 'routeHref'> {
		current: 'arrivals' | 'schedule';
		children: Snippet;
	}

	let { current, children, stop, routeId = null, ...header }: Props = $props();

	const page = $derived(current === 'schedule' ? current : undefined);
</script>

<div class="h-full overflow-y-auto">
	<div
		class="mx-auto max-w-260 pb-10 md:grid md:grid-cols-[296px_minmax(0,1fr)] md:items-start md:gap-10 md:p-5"
	>
		<div class="px-(--panel-padding) pt-1 pb-3 md:p-0">
			<StopPageHeader
				{stop}
				{routeId}
				routeHref={(picked) => stopPagePath(stop.id, { page, routeId: picked })}
				{...header}
			/>
		</div>
		<div class="min-w-0">
			<!-- Above the content, whose first line would cover the current tab's. -->
			<nav class="relative z-10" aria-label={$t('stop_details.stop_info')}>
				<TabContainer>
					<TabLink href={stopPagePath(stop.id, { routeId })} current={current === 'arrivals'}>
						{$t('stop_page.arrivals')}
					</TabLink>
					<TabLink
						href={stopPagePath(stop.id, { page: 'schedule', routeId })}
						current={current === 'schedule'}
					>
						{$t('stop_page.schedule')}
					</TabLink>
				</TabContainer>
			</nav>
			{@render children()}
		</div>
	</div>
</div>
