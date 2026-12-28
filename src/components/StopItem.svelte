<!--
	@component
	A stop along a route's line. Picking it shows it on the map, and then its
	arrivals are one more tap away.
-->
<script lang="ts" generics="Stop extends { id: string; name: string }">
	import { t } from 'svelte-i18n';
	import { Button } from '$components/ui/button';

	interface Props {
		stop: Stop;
		color: string;
		isFirst?: boolean;
		isLast?: boolean;
		isSelected?: boolean;
		onSelect: (stop: Stop) => void;
		onSeeArrivals: (stop: Stop) => void;
	}

	let {
		stop,
		color,
		isFirst = false,
		isLast = false,
		isSelected = false,
		onSelect,
		onSeeArrivals
	}: Props = $props();
</script>

<li class="flex items-stretch {isSelected ? 'bg-accent' : ''}" style:--route-color={color}>
	<button
		type="button"
		aria-current={isSelected ? 'true' : undefined}
		onclick={() => onSelect(stop)}
		class="flex min-h-11 min-w-0 flex-1 items-stretch gap-3.5 ps-(--panel-padding) text-start text-[15px] leading-5 transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset {isSelected
			? 'font-semibold'
			: ''}"
	>
		<span class="relative flex w-14 flex-none items-center justify-center" aria-hidden="true">
			<span
				class="absolute w-[3px] bg-(--route-color) {isFirst ? 'top-1/2' : 'top-0'} {isLast
					? 'bottom-1/2'
					: 'bottom-0'}"
			></span>
			<span class="relative size-3.5 rounded-full border-3 border-(--route-color) bg-white"></span>
		</span>
		<span class="self-center py-1.5 pe-3">{stop.name}</span>
	</button>
	{#if isSelected}
		<Button
			class="me-1 self-center px-3 font-semibold text-link"
			onclick={() => onSeeArrivals(stop)}
			size="lg"
			variant="ghost"
		>
			{$t('route_view.see_arrivals')}
		</Button>
	{/if}
</li>
