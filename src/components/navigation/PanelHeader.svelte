<!--
	@component
	The top of a panel opened from another: one way back, which Escape takes too, and
	what the panel shows.
-->
<script lang="ts">
	import { ChevronLeft } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import { t } from 'svelte-i18n';
	import { Button } from '$components/ui/button';
	import { keybinding } from '$lib/keybinding';

	interface Props {
		title: string;
		onBack: () => void;
		badge?: Snippet;
		actions?: Snippet;
	}

	let { title, onBack, badge, actions }: Props = $props();
</script>

<div
	class="flex items-center gap-0.5 px-1 pb-1.5 md:px-2 md:pt-2.5 md:pb-2"
	use:keybinding={{ code: 'Escape', callback: onBack }}
>
	<Button aria-label={$t('sheet.back')} onclick={onBack} size="icon-lg" variant="ghost">
		<ChevronLeft class="rotate-rtl size-5" />
	</Button>
	{@render badge?.()}
	<h2
		data-panel-heading
		tabindex="-1"
		class="min-w-0 flex-1 text-balance outline-none {badge
			? 'px-2.5 text-base leading-snug font-semibold'
			: 'text-xl font-bold'}"
	>
		{title}
	</h2>
	{@render actions?.()}
</div>
