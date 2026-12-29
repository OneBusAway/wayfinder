<script lang="ts">
	import { Button } from '$components/ui/button/';
	import { Ellipsis } from '@lucide/svelte';
	import * as Popover from '$components/ui/popover/index';
	import { t } from 'svelte-i18n';

	interface Props {
		links: { key: string; value: string; current?: boolean }[];
	}

	const { links = [] }: Props = $props();

	let isOpen = $state(false);

	function closePopover() {
		isOpen = false;
	}
</script>

<Popover.Root bind:open={isOpen}>
	<Popover.Trigger aria-label={$t('navigation.more_options')}>
		{#snippet child({ props })}
			<Button {...props} class="md:px-0" size="nav" variant="nav">
				<Ellipsis class="size-5" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content
		align="end"
		aria-label={$t('navigation.options')}
		class="w-auto min-w-50 gap-0 rounded-xl p-1.5"
		portalProps={{ disabled: true }}
		role="dialog"
		sideOffset={16}
	>
		{#each links as { key, value, current } (key)}
			<!-- external URL -->
			<Button
				aria-current={current ? 'page' : undefined}
				class="h-11 justify-start rounded-md px-3 text-base aria-[current=page]:bg-muted md:h-10 md:text-sm dark:hover:bg-secondary dark:aria-[current=page]:bg-secondary"
				href={value}
				onclick={closePopover}
				variant="ghost"
			>
				{$t(key, { default: key })}
			</Button>
		{/each}
	</Popover.Content>
</Popover.Root>
