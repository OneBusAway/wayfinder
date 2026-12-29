import { onMount } from 'svelte';

// Only ever set in the browser: on the server this would be shared between visitors.
let hydrated = $state(false);

/**
 * Whether the page's code is running. Until then the server's markup is only a picture
 * of the app: its buttons do nothing yet, and what the browser keeps for the rider,
 * such as their favorites, hasn't been read. Call it while a component initializes.
 */
export function useHydrated(): { readonly current: boolean } {
	onMount(() => {
		hydrated = true;
	});
	return {
		get current() {
			return hydrated;
		}
	};
}
