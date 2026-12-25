<script lang="ts">
	import { Button } from '$components/ui/button';
	import * as ButtonGroup from '$components/ui/button-group';
	import { cn } from '$lib/utils/shadcn.js';
	import { LocateFixed } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { t } from 'svelte-i18n';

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
			alert('Geolocation is not supported by this browser.');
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
				alert('Unable to retrieve your location.');
			}
		);
	}
</script>

<ButtonGroup.Root
	class={cn('absolute right-2.5 bottom-24 z-5 rounded-lg bg-background', className)}
>
	<Button
		aria-label={$t('map.find_my_location')}
		onclick={handleClick}
		size="icon"
		title={$t('map.find_my_location')}
		variant="outline"
	>
		<LocateFixed />
	</Button>
</ButtonGroup.Root>
