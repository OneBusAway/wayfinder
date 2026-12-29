<script lang="ts">
	import { PUBLIC_OBA_LOGO_URL, PUBLIC_NAV_BAR_LINKS } from '$env/static/public';

	import { browser } from '$app/environment';
	import { page } from '$app/stores';
	import { t } from 'svelte-i18n';
	import OverflowMenu from './OverflowMenu.svelte';
	import RegionPicker from './RegionPicker.svelte';
	import LanguageSwitcher from './LanguageSwitcher/LanguageSwitcher.svelte';
	import { Button, buttonVariants } from '$components/ui/button/';
	import { PHONE_QUERY } from '$lib/viewport';
	import { MediaQuery } from 'svelte/reactivity';
	import { useCurrentRegion } from '$lib/pocket/currentRegion.svelte';

	const showRegionName = __SHOW_REGION_NAME_IN_NAV_BAR__;
	const region = useCurrentRegion();

	let isDarkMode = $state(false);

	$effect(() => {
		isDarkMode = document.documentElement.classList.contains('dark');

		const handleThemeChange = (e: CustomEvent<{ darkMode: boolean }>) => {
			isDarkMode = e.detail.darkMode;
		};
		window.addEventListener('themeChange', handleThemeChange);

		return () => window.removeEventListener('themeChange', handleThemeChange);
	});

	let logoUrl = $derived(
		isDarkMode && __OBA_LOGO_URL_DARK__ ? __OBA_LOGO_URL_DARK__ : PUBLIC_OBA_LOGO_URL
	);

	// As laid out below: gap-1, and the overflow button at its largest.
	const LINK_GAP = 4;
	const OVERFLOW_BUTTON_WIDTH = 44;
	const isPhone = new MediaQuery(PHONE_QUERY, false);

	const links = Object.entries<string>(
		PUBLIC_NAV_BAR_LINKS ? JSON.parse(PUBLIC_NAV_BAR_LINKS) : {}
	).map(([key, value]) => ({ key, value }));

	// What the logo and the language switcher leave.
	let linksWidth = $state(0);
	let linkWidths = $state<number[]>([]);

	const fitting = $derived.by(() => {
		const widthOf = (count: number) =>
			linkWidths.slice(0, count).reduce((sum, width) => sum + width + LINK_GAP, -LINK_GAP);
		// Until they're measured, and on the server, there's no telling.
		if (!linksWidth || linkWidths.length < links.length) return 0;
		if (widthOf(links.length) <= linksWidth) return links.length;
		// One link beside a menu of the rest is only clutter on a phone.
		if (isPhone.current) return 0;
		let count = links.length - 1;
		while (count > 0 && widthOf(count) + LINK_GAP + OVERFLOW_BUTTON_WIDTH > linksWidth) count--;
		return count;
	});
	const isMeasured = $derived(linksWidth > 0);

	// The map is the home page, and has an address for each stop opened on it.
	const pathOf = (url: URL) => url.pathname.replace(/^\/map\/.*/, '/').replace(/(?!^)\/$/, '');
	// Not URL.canParse(), which Safari only has from 17.
	const parseUrl = (value: string, base: URL) => {
		try {
			return new URL(value, base);
		} catch {
			return null;
		}
	};
	const shownLinks = $derived(
		links.map((link) => {
			const url = parseUrl(link.value, $page.url);
			return {
				...link,
				current: url?.origin === $page.url.origin && pathOf(url) === pathOf($page.url)
			};
		})
	);

	function handleHomeClick(e: MouseEvent) {
		if (!browser) return;
		if (
			e &&
			(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
		) {
			return;
		}
		window.dispatchEvent(new CustomEvent('openStopsTab'));
	}
</script>

<header
	class="relative z-9999 flex h-14 flex-none items-center gap-2 border-b border-black/25 bg-brand-accent ps-4 pe-1.5 text-brand-accent-foreground md:gap-4 dark:border-border dark:bg-surface-dark dark:text-surface-foreground-dark"
>
	{#if logoUrl || region.name}
		<div class="flex min-w-0 items-center gap-1">
			<!-- FIXME: navigation path not built with resolve() -->
			<!-- eslint-disable svelte/no-navigation-without-resolve -->
			<a
				href="/"
				onclick={handleHomeClick}
				class="flex h-11 items-center gap-2.5 rounded-lg outline-offset-2 outline-current focus-visible:outline-2 md:gap-3 {logoUrl
					? 'min-w-9'
					: 'min-w-0'}"
			>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
				<!-- Short of room, the name gives way before the logo, which has to stay legible. -->
				{#if logoUrl}
					<img
						alt=""
						class="h-9 w-auto min-w-9 rounded-xs object-contain object-left rtl:object-right"
						src={logoUrl}
					/>
				{/if}
				{#if region.pocketMode}
					<span class="sr-only">{$t('regions.home')}</span>
				{:else if region.name}
					<!-- Its own direction, so that a name cut short loses its end and not its start. -->
					<span
						dir="auto"
						class={showRegionName
							? 'shrink-3 truncate text-[1.0625rem] font-bold tracking-tight md:text-lg'
							: 'sr-only'}
					>
						{region.name}
					</span>
				{/if}
			</a>
			{#if region.pocketMode}
				<RegionPicker showName={showRegionName} />
			{/if}
		</div>
	{/if}

	<nav
		aria-label={$t('navigation.main_navigation')}
		class="flex flex-1 items-center justify-end gap-1 {links.length ? 'min-w-11' : 'min-w-0'}"
		bind:clientWidth={linksWidth}
	>
		{#each shownLinks.slice(0, fitting) as { key, value, current } (key)}
			<Button
				href={value}
				size="nav"
				variant="nav"
				aria-current={current ? 'page' : undefined}
				class="relative"
			>
				{$t(key, { default: key })}
				{#if current}
					<span
						class="absolute inset-x-3 -bottom-1.5 h-0.75 rounded-t-full bg-current md:-bottom-2.5"
					></span>
				{/if}
			</Button>
		{/each}

		{#if isMeasured && fitting < links.length}
			<OverflowMenu links={shownLinks.slice(fitting)} />
		{/if}
	</nav>

	<!-- The same buttons, never seen, to know how wide each link would be. -->
	{#if links.length}
		<div aria-hidden="true" class="invisible absolute start-0 top-0 h-0 w-0 overflow-hidden" inert>
			<div class="flex w-max">
				{#each links as { key }, i (key)}
					<span
						class={buttonVariants({ size: 'nav', variant: 'nav' })}
						bind:offsetWidth={linkWidths[i]}
					>
						{$t(key, { default: key })}
					</span>
				{/each}
			</div>
		</div>
		<span aria-hidden="true" class="hidden h-5 w-px flex-none bg-current/30 md:block"></span>
	{/if}

	<LanguageSwitcher />
</header>
