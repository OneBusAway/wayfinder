<!--
	@component
	Sits on the map when an opened arrival's vehicle is too far off to show with
	the stop, and moves the map between the two.
-->
<script lang="ts">
	import { locale, t } from 'svelte-i18n';
	import { Button } from '$components/ui/button';
	import { effectiveDistanceUnit } from '$stores/tripOptionsStore';
	import { formatDistance } from '$lib/distanceUtils';
	import { vehicleName } from '$lib/vehicleName';

	interface Props {
		meters: number;
		routeType?: number;
		vehicleId?: string | null;
		/** The map is showing the vehicle. */
		isShown: boolean;
		onShow: () => void;
		onBack: () => void;
	}

	let { meters, routeType, vehicleId, isShown, onShow, onBack }: Props = $props();
</script>

<div
	role="status"
	class="pointer-events-auto flex max-w-full items-center gap-1 rounded-lg bg-popover ps-3.5 text-sm text-popover-foreground shadow-lg"
>
	<span>
		{$t('map.vehicle_distance', {
			values: {
				vehicle: vehicleName(routeType, vehicleId, $t),
				distance: formatDistance(meters, $effectiveDistanceUnit, $t, $locale)
			}
		})}
	</span>
	<Button
		class="px-3 font-semibold text-link"
		onclick={isShown ? onBack : onShow}
		size="lg"
		variant="ghost"
	>
		{$t(isShown ? 'map.back_to_stop' : 'map.show_on_map')}
	</Button>
</div>
