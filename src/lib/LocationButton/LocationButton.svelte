<script lang="ts">
	import { Button } from '$components/ui/button';
	import * as ButtonGroup from '$components/ui/button-group';
	import { cn } from '$lib/utils/shadcn.js';
	import { LocateFixed } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { t } from 'svelte-i18n';
	import { notifications } from '$stores/notificationStore';

	interface Props {
		class?: string;
		handleLocationObtained: (latitude: number, longitude: number) => void;
	}

	let { class: className, handleLocationObtained }: Props = $props();

	// Finding the rider can take many seconds (a permission prompt, a slow fix). A
	// region picked from the list meanwhile is the newer choice: the map stays there.
	let regionPicks = 0;
	onMount(() => {
		const countPick = () => (regionPicks += 1);
		window.addEventListener('regionChosen', countPick);
		return () => window.removeEventListener('regionChosen', countPick);
	});

	function handleClick() {
		if (!navigator.geolocation) {
			notifications.show({ message: $t('map.location_failed') });
			return;
		}

		const picksBefore = regionPicks;
		navigator.geolocation.getCurrentPosition(
			(position) => {
				if (regionPicks !== picksBefore) return;
				const { latitude, longitude } = position.coords;
				handleLocationObtained(latitude, longitude);
			},
			() => {
				notifications.show({ message: $t('map.location_failed') });
			}
		);
	}
</script>

<ButtonGroup.Root
	class={cn(
		'absolute end-3 z-5 rounded-lg bg-background max-md:top-3 md:end-2.5 md:bottom-28',
		className
	)}
>
	<Button
		aria-label={$t('map.find_my_location')}
		class="max-md:size-11 max-md:[&_svg]:size-5"
		onclick={handleClick}
		size="icon"
		title={$t('map.find_my_location')}
		variant="outline"
	>
		<LocateFixed />
	</Button>
</ButtonGroup.Root>
