<!--
	@component
	The heading over a list in a panel, with room for a control beside it.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let { text, icon, action }: { text: string; icon?: Snippet; action?: Snippet } = $props();
</script>

<div class="flex min-h-11 items-center justify-between gap-2 px-(--panel-padding)">
	<h3 class="flex items-center gap-1.5 py-2 text-sm font-semibold text-muted-foreground">
		{@render icon?.()}
		{text}
	</h3>
	{@render action?.()}
</div>
