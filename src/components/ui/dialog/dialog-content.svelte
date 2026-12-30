<script lang="ts">
	import { Dialog as DialogPrimitive } from 'bits-ui';
	import { X as XIcon } from '@lucide/svelte';
	import { Button } from '$components/ui/button';
	import { cn, type WithoutChildrenOrChild } from '$lib/utils/shadcn.js';
	import * as Dialog from './index';
	import DialogPortal from './dialog-portal.svelte';
	import { setDialogContentContext } from './context';
	import type { Snippet } from 'svelte';
	import type { ComponentProps } from 'svelte';

	let {
		ref = $bindable(null),
		class: className,
		portalProps,
		children,
		showCloseButton = true,
		side = 'center',
		...restProps
	}: WithoutChildrenOrChild<DialogPrimitive.ContentProps> & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof DialogPortal>>;
		children: Snippet;
		showCloseButton?: boolean;
		/** 'bottom' makes it a sheet, for phones. */
		side?: 'center' | 'bottom';
	} = $props();

	setDialogContentContext({
		get showCloseButton() {
			return showCloseButton;
		}
	});
</script>

<DialogPortal {...portalProps}>
	<Dialog.Overlay />
	<DialogPrimitive.Content
		bind:ref
		data-slot="dialog-content"
		class={cn(
			// Not fade-in-0: the focus moves in as the dialog opens, and if a text field gets it
			// while transparent, Safari on iOS scrolls the page instead of what's in the dialog
			// until the keyboard closes. That happens when the fade starts at 1%, but not at 5%.
			'fixed z-50 bg-popover text-sm text-popover-foreground ring-1 ring-foreground/10 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-10',
			side === 'center' &&
				'top-1/2 left-1/2 grid w-full max-w-[calc(100%_-_2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl p-4 duration-100 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 sm:max-w-sm',
			side === 'bottom' &&
				'inset-x-0 bottom-0 flex max-h-[75dvh] flex-col rounded-t-2xl duration-200 data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom motion-reduce:animate-none!',
			className
		)}
		{...restProps}
	>
		{@render children?.()}
		{#if showCloseButton}
			<DialogPrimitive.Close data-slot="dialog-close">
				{#snippet child({ props })}
					<Button variant="ghost" class="absolute top-2 right-2" size="icon-sm" {...props}>
						<XIcon />
						<span class="sr-only">Close</span>
					</Button>
				{/snippet}
			</DialogPrimitive.Close>
		{/if}
	</DialogPrimitive.Content>
</DialogPortal>
