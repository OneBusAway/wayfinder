<!-- eslint-disable svelte/block-lang -->
<script>
	// @ts-check
	import { setContext } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { writable, derived } from 'svelte/store';

	// Store for animation state
	const skipAnimation = writable(false);

	// Track mounted item IDs atomically so concurrent mounts/unmounts never clobber each other.
	const registeredIds = new SvelteSet();

	// Create a store to track multiple active items using a Set
	/** @type {import('svelte/store').Writable<Set<string>>} */
	const activeItems = writable(new Set());

	/**
	 * @typedef {Object} Props
	 * @property {string[]} [items] - Props to track all possible item IDs
	 * @property {boolean} [allExpanded] - Whether every registered item is currently expanded
	 * @property {import('svelte').Snippet} [children]
	 */

	/** @type {Props} */
	let { items = $bindable([]), allExpanded = $bindable(false), children } = $props();

	$effect(() => {
		items = [...registeredIds];
	});

	$effect(() => {
		allExpanded =
			registeredIds.size > 0 && Array.from(registeredIds).every((id) => $activeItems.has(id));
	});

	// Methods to open/close all items
	export const openAll = (animate = true) => {
		skipAnimation.set(!animate);
		activeItems.set(new Set(registeredIds));
		allExpanded = registeredIds.size > 0;
		// Reset skip animation after a short delay
		setTimeout(() => skipAnimation.set(false), 0);
	};

	export const closeAll = (animate = true) => {
		skipAnimation.set(!animate);
		activeItems.set(new Set());
		allExpanded = false;
		// Reset skip animation after a short delay
		setTimeout(() => skipAnimation.set(false), 0);
	};

	// Provide context for child AccordionItems and expose methods
	/** @type {import('$lib/types').AccordionContext} */
	const context = {
		registerItem: (/** @type {string} */ id) => {
			$effect(() => {
				registeredIds.add(id);
				return () => {
					registeredIds.delete(id);
					activeItems.update((current) => {
						if (!current.has(id)) return current;
						// local to this function
						// eslint-disable-next-line svelte/prefer-svelte-reactivity
						const next = new Set(current);
						next.delete(id);
						return next;
					});
				};
			});

			const isActive = derived(activeItems, ($activeItems) => $activeItems.has(id));
			return {
				isActive,
				skipAnimation,
				activate: () => {
					activeItems.update((items) => {
						// local to this function
						// eslint-disable-next-line svelte/prefer-svelte-reactivity
						const newItems = new Set(items);
						if (newItems.has(id)) {
							newItems.delete(id);
						} else {
							newItems.add(id);
						}
						return newItems;
					});
				}
			};
		},
		openAll,
		closeAll
	};
	setContext('accordion', context);
</script>

<div
	class="divide-y divide-gray-200 border-y border-gray-200 dark:divide-gray-700 dark:border-gray-700"
>
	{@render children?.()}
</div>
