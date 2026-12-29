<script lang="ts" module>
	import { type VariantProps, tv } from 'tailwind-variants';
	import { cn, type WithElementRef } from '$lib/utils/shadcn.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	export const buttonVariants = tv({
		base: "focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 rounded-lg border border-transparent bg-clip-padding text-sm font-medium focus-visible:ring-3 aria-invalid:ring-3 active:not-aria-[haspopup]:translate-y-px [&_svg:not([class*='size-'])]:size-4 group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all outline-none select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
		defaultVariants: {
			variant: 'default',
			size: 'default'
		},
		variants: {
			variant: {
				default:
					'bg-primary text-primary-foreground shadow-xs hover:bg-[color-mix(in_oklch,var(--primary),black_12%)]',
				outline:
					'border-input bg-(--outline-button-background,var(--background)) shadow-xs hover:bg-muted hover:text-foreground dark:bg-input/30 dark:hover:bg-input/50 aria-expanded:bg-muted aria-expanded:text-foreground',
				secondary:
					'bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
				ghost:
					'hover:bg-muted hover:text-foreground dark:hover:bg-muted/50 aria-expanded:bg-muted aria-expanded:text-foreground',
				destructive:
					'bg-destructive text-white hover:bg-[color-mix(in_oklch,var(--destructive),black_15%)] focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 focus-visible:border-destructive/40',
				// On the navigation bar, in whatever color its text is.
				nav: 'hover:bg-current/12 active:bg-current/16 aria-expanded:bg-current/16 focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current focus-visible:outline-solid',
				// A row of a menu, which is on a popover.
				menu: 'rounded-md hover:bg-muted aria-selected:bg-muted aria-[current=page]:bg-muted dark:hover:bg-secondary dark:aria-selected:bg-secondary dark:aria-[current=page]:bg-secondary',
				link: 'text-link underline-offset-2 underline hover:decoration-2'
			},
			size: {
				default:
					'h-10 gap-1.5 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3',
				sm: 'h-8 gap-1 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
				lg: 'h-11 gap-2 px-6 has-data-[icon=inline-end]:pr-5 has-data-[icon=inline-start]:pl-5',
				nav: 'h-11 min-w-11 gap-1.5 px-2.5 md:h-9 md:min-w-9 md:gap-2 md:px-3',
				menu: 'h-11 justify-start gap-2 px-2.5 text-base md:h-9 md:text-sm',
				icon: 'size-10 rounded-full in-data-[slot=button-group]:rounded-lg',
				'icon-sm': 'size-8 rounded-full in-data-[slot=button-group]:rounded-lg',
				'icon-lg': 'size-11 rounded-full in-data-[slot=button-group]:rounded-lg'
			}
		}
	});

	export type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];
	export type ButtonSize = VariantProps<typeof buttonVariants>['size'];

	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<HTMLAnchorAttributes> & {
			variant?: ButtonVariant;
			size?: ButtonSize;
		};
</script>

<script lang="ts">
	let {
		class: className,
		variant = 'default',
		size = 'default',
		ref = $bindable(null),
		href = undefined,
		type = 'button',
		disabled,
		children,
		onclick,
		...restProps
	}: ButtonProps = $props();
</script>

{#if href}
	<!-- `href` is passed through as-is; callers resolve internal routes with resolve() -->
	<!-- eslint-disable svelte/no-navigation-without-resolve -->
	<a
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		href={disabled ? undefined : href}
		aria-disabled={disabled}
		role={disabled ? 'link' : undefined}
		tabindex={disabled ? -1 : undefined}
		onclick={disabled ? undefined : onclick}
		{...restProps}
	>
		{@render children?.()}
	</a>
	<!-- eslint-enable svelte/no-navigation-without-resolve -->
{:else}
	<button
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		{type}
		{disabled}
		{onclick}
		{...restProps}
	>
		{@render children?.()}
	</button>
{/if}
