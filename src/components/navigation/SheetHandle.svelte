<!--
	@component
	The grip at the top of a phone's sheet. Arrow keys step between its snap points
	and Home and End go to the ends.
-->
<script lang="ts">
	import { t } from 'svelte-i18n';
	import { SNAP_ORDER, type SheetSnap } from '$lib/sheetDrag.svelte';

	interface Props {
		snap: SheetSnap;
		onkeydown: (event: KeyboardEvent) => void;
	}

	let { snap, onkeydown }: Props = $props();
</script>

<div
	role="slider"
	tabindex="0"
	aria-label={$t('sheet.resize_handle')}
	aria-orientation="vertical"
	aria-valuemin="0"
	aria-valuemax={SNAP_ORDER.length - 1}
	aria-valuenow={SNAP_ORDER.indexOf(snap)}
	aria-valuetext={$t(`sheet.snap_${snap}`)}
	{onkeydown}
	class="mx-auto mb-2 block h-1 w-10 rounded-full bg-input md:hidden"
></div>
