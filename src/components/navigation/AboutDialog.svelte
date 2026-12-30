<!--
	@component
	The About button, and the dialog it opens. Nothing at all unless the deployment
	has a text for it (ABOUT_MARKDOWN_FILE).
-->
<script lang="ts">
	import aboutHtml from 'virtual:about';
	import { Button } from '$components/ui/button';
	import * as Dialog from '$components/ui/dialog';
	import { Info } from '@lucide/svelte';
	import { t } from 'svelte-i18n';

	let textEl = $state<HTMLElement | null>(null);

	// Not its first link, which can be a long way down. From here the arrow keys scroll.
	function focusText(event: Event) {
		event.preventDefault();
		textEl?.focus();
	}
</script>

{#if aboutHtml}
	<Dialog.Root>
		<Dialog.Trigger>
			{#snippet child({ props })}
				<Button {...props} class="max-md:-me-2" size="nav" variant="nav">
					<!-- On a phone there's only room for an icon. -->
					<Info aria-hidden="true" class="size-5 md:hidden" />
					<span class="max-md:sr-only">{$t('header.about')}</span>
				</Button>
			{/snippet}
		</Dialog.Trigger>
		<Dialog.Content
			class="flex max-h-[min(40rem,calc(100dvh_-_6rem))] flex-col sm:max-w-lg"
			onOpenAutoFocus={focusText}
		>
			<Dialog.Header>
				<Dialog.Title>{$t('header.about')}</Dialog.Title>
			</Dialog.Header>
			<div
				bind:this={textEl}
				class="-mx-4 -mb-4 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 text-[0.9375rem] leading-relaxed outline-none [&_a]:text-link [&_a]:underline [&_a]:underline-offset-2 [&_a]:hover:decoration-2 [&_h1]:mt-6 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mt-6 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-semibold [&_img]:max-w-full [&_li]:mt-1 [&_ol]:list-decimal [&_ol]:ps-5 [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:ps-5 [&>:first-child]:mt-0"
				tabindex="-1"
			>
				<!-- Written by whoever built the site; see scripts/aboutPlugin.ts. -->
				<!-- eslint-disable-next-line svelte/no-at-html-tags -->
				{@html aboutHtml}
			</div>
		</Dialog.Content>
	</Dialog.Root>
{/if}
