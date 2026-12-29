<!--
	@component
	Sits where the map will be, to say that it's slow or couldn't load, with a way to do
	something about it. Centered on what the panel leaves of the map.
-->
<script lang="ts">
	import { Button } from '$components/ui/button';
	import { cn } from '$lib/utils/shadcn';

	interface Props {
		text: string;
		action?: string;
		/** Makes the action a link, which works without the page's code. */
		href?: string;
		onclick?: (event: MouseEvent) => void;
		role?: 'status' | 'alert';
		class?: string;
	}

	let { text, action, href, onclick, role = 'status', class: className }: Props = $props();
</script>

<div
	{role}
	class={cn(
		'absolute inset-x-3 bottom-[calc(var(--sheet-inset,var(--first-sheet-height,0px))+0.75rem)] z-5 mx-auto flex min-h-13 max-w-100 items-center justify-between gap-3 rounded-lg border border-input bg-popover py-1 ps-4 pe-1 text-sm text-popover-foreground shadow-lg md:start-[calc(var(--panel-width)+0.75rem)] md:bottom-7',
		className
	)}
>
	<span class={action ? '' : 'py-2 pe-3'}>{text}</span>
	{#if action}
		<Button
			class="px-3 font-semibold text-link"
			data-sveltekit-reload
			{href}
			{onclick}
			size="lg"
			variant="ghost"
		>
			{action}
		</Button>
	{/if}
</div>
