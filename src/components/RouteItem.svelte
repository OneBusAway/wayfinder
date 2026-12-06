<!-- eslint-disable svelte/block-lang -->
<script>
	import { removeAgencyPrefix } from '$lib/utils';
	import { adjustColorForDarkMode } from '$lib/colorUtils';

	let { handleModalRouteClick, route } = $props();

	function getDisplayRouteName() {
		const shortName = route.shortName?.trim();
		const cleanShortName = shortName ? removeAgencyPrefix(shortName)?.trim() : null;
		const routeName = route.longName?.trim() || route.description?.trim();

		// with short name + long name/description
		if (cleanShortName && routeName) {
			return `${cleanShortName} - ${routeName}`;
		}

		// only short name
		if (cleanShortName) {
			return cleanShortName;
		}

		//with  long name/description without short name
		if (routeName) {
			const agencyName = route.agencyInfo?.name?.trim();

			return agencyName ? `${agencyName} - ${routeName}` : routeName;
		}

		// with no usable names — fall back to route id
		return route.id || 'Unknown route';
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
