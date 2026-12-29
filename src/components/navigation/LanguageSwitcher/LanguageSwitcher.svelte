<script lang="ts">
	import * as Dialog from '$components/ui/dialog';
	import * as Popover from '$components/ui/popover/index';
	import { Button } from '$components/ui/button/';
	import { languages } from '$lib/i18n';
	import { PHONE_QUERY } from '$lib/viewport';
	import { locale, t } from 'svelte-i18n';
	import { browser } from '$app/environment';
	import { env } from '$env/dynamic/public';
	import { Check, ChevronDown, Languages, X } from '@lucide/svelte';
	import { MediaQuery } from 'svelte/reactivity';

	type Language = (typeof languages)[number];

	let isOpen = $state(false);
	let listEl = $state<HTMLElement | null>(null);

	// There's room for a menu from md up. Below that, the list is a sheet.
	const isPhone = new MediaQuery(PHONE_QUERY, false);

	// Safe wrapper for $t() to handle cases where i18n locale is not yet initialized
	// example: during error page hydration. Falls back to the translation key.
	function safeTranslate(key: string, options: Parameters<typeof $t>[1] | undefined = undefined) {
		try {
			const tFn = $t;
			return typeof tFn === 'function' ? tFn(key, options) : key;
		} catch (e) {
			console.warn(`[i18n fallback] Error translating ${key}:`, (e as Error).message);
			return key;
		}
	}

	// A language's name in a format: "native", "english", "native-english",
	// "english-native" or "code". The formats with both names give two, unless
	// they're the same ("English (English)").
	function languageNames({ code, nativeName, englishName }: Language, format: string) {
		const native = { text: nativeName, lang: code };
		const english = { text: englishName, lang: 'en' };
		if (format === 'code') return [{ text: code.toUpperCase(), lang: undefined }];
		if (format === 'native' || nativeName === englishName) return [native];
		if (format === 'english') return [english];
		return format === 'english-native' ? [english, native] : [native, english];
	}

	function formatLanguage(lang: Language, format: string) {
		const [name, hint] = languageNames(lang, format);
		return hint ? `${name.text} (${hint.text})` : name.text;
	}

	// Get language display for button (top menu)
	// Default: "native"
	const buttonFormat = env.PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT || 'native';

	// Get language display for dropdown menu
	// Default: "native-english"
	const menuFormat = env.PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT || 'native-english';

	// The language for a locale code, handling variants (e.g., 'en-US' -> 'en')
	function findLanguage(localeCode: string) {
		return (
			// Codes like 'zh-CN' and 'zh-TW' are languages of their own.
			languages.find((l) => l.code === localeCode) ??
			languages.find((l) => l.code === localeCode.split('-')[0])
		);
	}

	// Check if language switcher is enabled (defaults to true if not set)
	const isEnabled = env.PUBLIC_LANGUAGE_SWITCHER_ENABLED !== 'false';

	const current = $derived(findLanguage($locale || 'en'));
	const buttonLabel = $derived(current ? formatLanguage(current, buttonFormat) : 'EN');

	// Starts at the language in use, which can be a long way down.
	function focusCurrent(event: Event) {
		const option = listEl?.querySelector<HTMLElement>('[aria-selected="true"]');
		if (!option) return;
		event.preventDefault();
		option.focus();
	}

	function handleLanguageSelect(langCode: string) {
		if (browser) {
			locale.set(langCode);
			try {
				localStorage.setItem('locale', langCode);
			} catch (e) {
				console.warn('Unable to save language preference to localStorage:', (e as Error).message);
			}
		}
		isOpen = false;
	}
</script>

{#snippet trigger(props: Record<string, unknown>)}
	<Button {...props} aria-haspopup="listbox" size="nav" variant="nav">
		<Languages class="size-5 md:size-4.5" />
		<!-- A name can be too long for a phone, where the code has to do. -->
		<span class="font-semibold md:hidden">{current?.code.toUpperCase() ?? 'EN'}</span>
		<span class="hidden md:inline">{buttonLabel}</span>
		<ChevronDown class="hidden size-3.5 md:block" />
	</Button>
{/snippet}

{#snippet options()}
	{#each languages as lang (lang.code)}
		{@const [name, hint] = languageNames(lang, menuFormat)}
		{@const selected = lang === current}
		<Button
			aria-label={formatLanguage(lang, menuFormat)}
			aria-selected={selected ? true : undefined}
			class="min-w-0"
			onclick={() => handleLanguageSelect(lang.code)}
			role="option"
			size="menu"
			variant="menu"
		>
			<Check class="text-link {selected ? '' : 'invisible'}" />
			<span lang={name.lang}>{name.text}</span>
			{#if hint}
				<span
					class="ms-auto truncate text-sm font-normal text-muted-foreground md:text-[0.8125rem]"
					lang={hint.lang}>{hint.text}</span
				>
			{/if}
		</Button>
	{/each}
{/snippet}

{#if isEnabled}
	{@const triggerLabel = safeTranslate('language_switcher.select_language', {
		values: { language: buttonLabel }
	})}
	{@const listLabel = safeTranslate('language_switcher.available_languages')}
	{#if isPhone.current}
		<Dialog.Root bind:open={isOpen}>
			<Dialog.Trigger aria-label={triggerLabel}>
				{#snippet child({ props })}{@render trigger(props)}{/snippet}
			</Dialog.Trigger>
			<Dialog.Content onOpenAutoFocus={focusCurrent} showCloseButton={false} side="bottom">
				<div class="flex flex-none items-center justify-between border-b py-2 ps-5 pe-2">
					<Dialog.Title class="text-lg font-semibold">{listLabel}</Dialog.Title>
					<Dialog.Close>
						{#snippet child({ props })}
							<Button
								{...props}
								aria-label={safeTranslate('sheet.close')}
								size="icon-lg"
								variant="ghost"
							>
								<X class="size-5" />
							</Button>
						{/snippet}
					</Dialog.Close>
				</div>
				<div
					bind:this={listEl}
					aria-label={listLabel}
					class="flex min-h-0 flex-col overflow-y-auto overscroll-contain px-2.5 pt-1.5 pb-[calc(1rem+env(safe-area-inset-bottom))]"
					role="listbox"
				>
					{@render options()}
				</div>
			</Dialog.Content>
		</Dialog.Root>
	{:else}
		<Popover.Root bind:open={isOpen}>
			<Popover.Trigger aria-label={triggerLabel}>
				{#snippet child({ props })}{@render trigger(props)}{/snippet}
			</Popover.Trigger>
			<Popover.Content
				bind:ref={listEl}
				align="end"
				aria-label={listLabel}
				class="grid max-h-(--bits-popover-content-available-height) w-146 grid-flow-col grid-cols-2 gap-x-1.5 gap-y-0 overflow-y-auto rounded-xl p-1.5"
				collisionPadding={16}
				onOpenAutoFocus={focusCurrent}
				portalProps={{ disabled: true }}
				role="listbox"
				sideOffset={18}
				style="grid-template-rows: repeat({Math.ceil(languages.length / 2)}, auto)"
			>
				{@render options()}
			</Popover.Content>
		</Popover.Root>
	{/if}
{/if}
