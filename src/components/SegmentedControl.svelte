<!--
	@component
	A choice of one from two or three, all of them in view.
-->
<script lang="ts" generics="Value extends string">
	import * as ToggleGroup from '$components/ui/toggle-group';

	interface Props {
		label: string;
		options: { value: Value; label: string }[];
		value: Value;
		onChange: (value: Value) => void;
	}

	let { label, options, value, onChange }: Props = $props();
</script>

<!-- Pressing the picked one again would leave none picked, so that's ignored. -->
<ToggleGroup.Root
	type="single"
	aria-label={label}
	class="w-full items-stretch rounded-[10px] bg-muted p-1 dark:bg-black/35"
	spacing={1}
	bind:value={() => value, (next) => next && onChange(next as Value)}
>
	{#each options as option (option.value)}
		<ToggleGroup.Item
			value={option.value}
			class="h-auto min-h-11 min-w-0 flex-1 shrink rounded-[7px] px-2 py-1 text-sm leading-tight font-semibold text-balance whitespace-normal text-muted-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs dark:data-[state=on]:bg-accent"
		>
			{option.label}
		</ToggleGroup.Item>
	{/each}
</ToggleGroup.Root>
