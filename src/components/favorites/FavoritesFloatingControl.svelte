<!--
	@component
	Favorites map control: opens a panel with FavoritesList. Placement is owned by
	the parent (in-flow below search on small screens; map top-right on desktop).
-->
<script lang="ts">
	import { Button } from '$components/ui/button';
	import * as ButtonGroup from '$components/ui/button-group';
	import * as Popover from '$components/ui/popover/index';
	import type { RouteFavorite, StopFavorite } from '$lib/types';
	import FavoritesList from '$components/favorites/FavoritesList.svelte';
	import { Star } from '@lucide/svelte';
	import { favorites } from '$stores/favoritesStore';
	import { t } from 'svelte-i18n';

	interface Props {
		/**
		 * Called with a route favorite when selected
		 */
		onRouteClick?: (routeFavorite: RouteFavorite) => void;
		/**
		 * Called with a stop favorite when selected
		 */
		onStopClick?: (stopFavorite: StopFavorite) => void;
	}

	let { onStopClick, onRouteClick }: Props = $props();

	let count = $derived($favorites.length);
	let isOpen = $state(false);
	let restoreFocus = true;
	let toggleLabel = $derived(isOpen ? $t('favorites.close_panel') : $t('favorites.open_panel'));

	function closeWithoutFocus() {
		restoreFocus = false;
		isOpen = false;
	}

	function handleStopClick(item: StopFavorite) {
		closeWithoutFocus();
		onStopClick?.(item);
	}

	function handleRouteClick(item: RouteFavorite) {
		closeWithoutFocus();
		onRouteClick?.(item);
	}

	function handleCloseAutoFocus(event: Event) {
		const shouldRestore = restoreFocus;
		restoreFocus = true;
		if (!shouldRestore) {
			event.preventDefault();
		}
	}
</script>

<div class="pointer-events-auto relative">
	<Popover.Root bind:open={isOpen}>
		<Popover.Trigger>
			{#snippet child({ props })}
				<ButtonGroup.Root class="rounded-lg bg-background">
					<Button
						{...props}
						aria-label={toggleLabel}
						class="relative"
						size="icon-lg"
						title={toggleLabel}
						variant="outline"
					>
						<Star fill="currentColor" />
						{#if count > 0}
							<span
								class="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-accent px-1 text-[10px] font-bold text-white"
							>
								{count > 99 ? '99+' : count}
							</span>
						{/if}
					</Button>
				</ButtonGroup.Root>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content
			align="end"
			aria-label={$t('favorites.title')}
			class="max-h-[min(24rem,70vh)] w-[min(20rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border border-gray-300 bg-popover/95 p-3 backdrop-blur-xs dark:border-gray-600"
			portalProps={{ disabled: true }}
			role="dialog"
			onCloseAutoFocus={handleCloseAutoFocus}
		>
			<FavoritesList onStopClick={handleStopClick} onRouteClick={handleRouteClick} />
		</Popover.Content>
	</Popover.Root>
</div>
