<!-- eslint-disable svelte/block-lang -->
<script>
	import { removeAgencyPrefix } from '$lib/utils';
	import { adjustColorForDarkMode } from '$lib/colorUtils';

	let { handleModalRouteClick, route } = $props();

	function trimText(value) {
		return typeof value === 'string' ? value.trim() : '';
	}

	function getDisplayRouteName() {
		const shortName = trimText(route.shortName);
		const cleanShortName = removeAgencyPrefix(shortName).trim() || shortName;
		const detail = trimText(route.longName) || trimText(route.description);

		if (detail) {
			const prefix = cleanShortName || trimText(route.agencyInfo?.name);
			return prefix ? `${prefix} - ${detail}` : detail;
		}

		const id = trimText(route.id);
		return cleanShortName || removeAgencyPrefix(id).trim() || id || 'Unnamed route';
	}

	const lightModeColor = route.color ? `#${route.color}` : '#000000';
	const darkModeColor = route.color ? adjustColorForDarkMode(`#${route.color}`) : '#ffffff';
</script>

<button
	type="button"
	class="route-item flex w-full items-center justify-between border-b border-gray-200 bg-[#f9f9f9] p-4 text-left hover:bg-[#e9e9e9] focus:outline-hidden dark:border-[#313135] dark:bg-[#1c1c1c] dark:text-white dark:hover:bg-[#363636]"
	onclick={() => handleModalRouteClick(route)}
>
	<div
		class="text-lg font-semibold text-(--route-color-light) dark:text-(--route-color-dark)"
		style="--route-color-light: {lightModeColor}; --route-color-dark: {darkModeColor}"
	>
		{getDisplayRouteName()}
	</div>
</button>
