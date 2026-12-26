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
		overlayProps,
		children,
		showCloseButton = true,
		...restProps
	}: WithoutChildrenOrChild<DialogPrimitive.ContentProps> & {
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof DialogPortal>>;
		overlayProps?: WithoutChildrenOrChild<DialogPrimitive.OverlayProps>;
		children: Snippet;
		showCloseButton?: boolean;
	} = $props();

	setDialogContentContext({
		get showCloseButton() {
			return showCloseButton;
		}
	});
</script>

<DialogPortal {...portalProps}>
	<Dialog.Overlay {...overlayProps} />
	<DialogPrimitive.Content
		bind:ref
		data-slot="dialog-content"
		class={cn(
			'fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%_-_2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-sm',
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
