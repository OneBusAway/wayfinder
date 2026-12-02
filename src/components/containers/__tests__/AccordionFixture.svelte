<!-- eslint-disable svelte/block-lang -->
<script>
	// @ts-check
	import Accordion from '../Accordion.svelte';
	import AccordionItem from '../AccordionItem.svelte';

	/** @type {{ animate?: boolean, itemNames?: string[] }} */
	let { animate = true, itemNames = ['First route', 'Second route'] } = $props();
	let items = $state(/** @type {string[]} */ ([]));
	let allExpanded = $state(false);
	let accordion = $state(/** @type {ReturnType<typeof Accordion> | undefined} */ (undefined));
</script>

<button onclick={() => accordion?.openAll(animate)}>Expand all</button>
<button onclick={() => accordion?.closeAll(animate)}>Collapse all</button>
<p data-testid="registered-items">{items.length}</p>
<p data-testid="all-expanded">{allExpanded}</p>
<Accordion bind:this={accordion} bind:items bind:allExpanded>
	{#each itemNames as name (name)}
		<AccordionItem>
			{#snippet header(active)}
				<span class:active>{name}</span>
			{/snippet}
			<p>{name} schedule</p>
		</AccordionItem>
	{/each}
</Accordion>
