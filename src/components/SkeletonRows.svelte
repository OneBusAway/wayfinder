<!--
	@component
	Stands in for a list of stops or arrivals that is still loading.
-->
<script lang="ts">
	import { t } from 'svelte-i18n';
	import { Skeleton } from '$components/ui/skeleton';

	let { count }: { count: number } = $props();
</script>

<div role="status" aria-busy="true" aria-label={$t('loading')}>
	{#each Array.from({ length: count }, (_, i) => i) as i (i)}
		<div class="flex items-center gap-3.5 border-t border-border px-(--panel-padding) py-4">
			<Skeleton class="h-8 w-14 shrink-0" />
			<div class="flex-1 space-y-2">
				<Skeleton class="h-3.5 w-3/4" />
				<Skeleton class="h-3 w-1/2" />
			</div>
			<Skeleton class="h-6 w-11 shrink-0" />
		</div>
	{/each}
</div>
