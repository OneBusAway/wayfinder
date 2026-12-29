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
		class="max-h-(--bits-popover-content-available-height) w-auto min-w-50 gap-0 overflow-y-auto rounded-xl p-1.5"
		collisionPadding={16}
		portalProps={{ disabled: true }}
		role="dialog"
		sideOffset={18}
	>
		{#each links as { key, value, current } (key)}
			<!-- external URL -->
			<Button
				aria-current={current ? 'page' : undefined}
				href={value}
				onclick={closePopover}
				size="menu"
				variant="menu"
			>
				{$t(key, { default: key })}
			</Button>
		{/each}
	</Popover.Content>
</Popover.Root>
