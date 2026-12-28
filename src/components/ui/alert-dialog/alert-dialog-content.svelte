<script lang="ts">
	import { AlertDialog as AlertDialogPrimitive } from 'bits-ui';
	import { cn, type WithoutChild, type WithoutChildrenOrChild } from '$lib/utils/shadcn.js';
	import AlertDialogOverlay from './alert-dialog-overlay.svelte';
	import AlertDialogPortal from './alert-dialog-portal.svelte';
	import type { ComponentProps } from 'svelte';

	let {
		ref = $bindable(null),
		class: className,
		size = 'default',
		portalProps,
		onOpenAutoFocus,
		...restProps
	}: WithoutChild<AlertDialogPrimitive.ContentProps> & {
		size?: 'default' | 'sm';
		portalProps?: WithoutChildrenOrChild<ComponentProps<typeof AlertDialogPortal>>;
	} = $props();

	// bits-ui focuses the dialog itself on open. Start on Cancel instead, the safe choice.
	function focusCancel(event: Event) {
		onOpenAutoFocus?.(event);
		if (event.defaultPrevented) return;
		const cancel = ref?.querySelector<HTMLElement>('[data-slot="alert-dialog-cancel"]');
		if (!cancel) return;
		event.preventDefault();
		cancel.focus();
	}
</script>

<AlertDialogPortal {...portalProps}>
	<AlertDialogOverlay />
	<AlertDialogPrimitive.Content
		bind:ref
		data-slot="alert-dialog-content"
		data-size={size}
		class={cn(
			'group/alert-dialog-content fixed bottom-4 left-1/2 z-50 grid w-[calc(100%-2rem)] -translate-x-1/2 gap-4 rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none data-[size=default]:max-w-sm data-[size=sm]:max-w-xs sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
			className
		)}
		onOpenAutoFocus={focusCancel}
		{...restProps}
	/>
</AlertDialogPortal>
