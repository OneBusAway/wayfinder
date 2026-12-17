<script lang="ts">
	import { Button } from '$components/ui/button';
	import * as ButtonGroup from '$components/ui/button-group';
	import { cn } from '$lib/utils/shadcn.js';
	import { LocateFixed } from '@lucide/svelte';
	import { t } from 'svelte-i18n';

	interface Props {
		class?: string;
		handleLocationObtained: (latitude: number, longitude: number) => void;
	}

	let { class: className, handleLocationObtained }: Props = $props();

	function handleClick() {
		if (!navigator.geolocation) {
			alert('Geolocation is not supported by this browser.');
			return;
		}

		navigator.geolocation.getCurrentPosition(
			(position) => {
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
