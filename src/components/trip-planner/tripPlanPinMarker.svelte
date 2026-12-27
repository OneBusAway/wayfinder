<!--
	@component
	One end of a trip on the map: a dot like the open stop's, and which end it is.
-->
<script lang="ts">
	let { text }: { text: string } = $props();
</script>

<div class="absolute size-0">
	<span
		class="absolute top-0 left-0 flex size-5.5 -translate-1/2 rounded-full border-3 border-white bg-link shadow-[0_1px_4px_rgb(0_0_0/.45)] after:m-auto after:size-1.5 after:rounded-full after:bg-white"
	></span>
	<span
		class="absolute start-4 top-0 -translate-y-1/2 text-sm font-semibold whitespace-nowrap text-foreground [text-shadow:0_0_3px_var(--background),0_0_3px_var(--background),0_0_5px_var(--background)]"
	>
		{text}
	</span>
</div>
