<!-- eslint-disable svelte/block-lang -->
<script>
	import Header from '$components/navigation/Header.svelte';
	import 'temporal-polyfill/global';
	import '../app.css';
	import { config } from '@fortawesome/fontawesome-svg-core';
	import '@fortawesome/fontawesome-svg-core/styles.css';
	import '$lib/i18n';
	import { isRTL } from '$lib/i18n';
	import { locale, t } from 'svelte-i18n';
	import { onMount } from 'svelte';
	import analytics from '$lib/Insights';
	import { reportRegionViews } from '$lib/Insights/regionViews.svelte';
	import { initSystemTheme } from '$lib/systemTheme.js';
	import { env } from '$env/dynamic/public';
	import { page } from '$app/stores';
	import { adoptPageData, useCurrentRegion } from '$lib/pocket/currentRegion.svelte';
	import Toast from '$components/notification/Toast.svelte';

	const faviconUrl = env.PUBLIC_FAVICON_URL || '/favicon.png';
	const appleTouchIconUrl = env.PUBLIC_APPLE_TOUCH_ICON_URL || '/apple-touch-icon.png';

	/**
	 * @typedef {Object} Props
	 * @property {import('svelte').Snippet} [children]
	 */

	/** @type {Props} */
	let { children } = $props();
	// Take the region from the first page's data before anything renders, then from
	// any later page whose address names one.
	useCurrentRegion();
	$effect.pre(() => adoptPageData($page.data?.pocket));

	reportRegionViews();

	config.autoAddCss = false; // Tell Font Awesome to skip adding the CSS automatically since it's being imported above

	onMount(() => {
		initSystemTheme();

		locale.subscribe((lang) => {
			const root = document.documentElement;
			root.dir = isRTL(lang) ? 'rtl' : 'ltr';
			root.classList.toggle('rtl', isRTL(lang));
		});

		// A stop's page reports its own view.
		if ($page.route?.id !== '/stops/[stopID]') analytics.reportPageView('/');
	});
</script>

<svelte:head>
	<link rel="icon" type="image/png" sizes="32x32" href={faviconUrl} />
	<link rel="apple-touch-icon" sizes="180x180" href={appleTouchIconUrl} />
</svelte:head>

<div class="flex h-dvh w-full flex-col">
	<a
		href="#main-content"
		class="sr-only z-99999 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-black focus:shadow-lg focus:ring-2 focus:ring-blue-500 dark:focus:bg-gray-900 dark:focus:text-white dark:focus:ring-blue-400"
	>
		{$t('skip_to_main_content')}
	</a>
	<Header />
	<main id="main-content" tabindex="-1" class="relative flex-1 overflow-hidden">
		{@render children?.()}
	</main>
	<Toast />
</div>
