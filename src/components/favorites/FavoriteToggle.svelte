<!-- eslint-disable svelte/block-lang -->
<!--
	@component
	Star button that toggles a stop or route in the favorites store.
	Membership is derived from `$favorites` — no local isFavorite state.

	@prop {'stop'|'route'} type
	@prop {string} id - Full agency-prefixed OBA id
	@prop {string} [name] - Stop name (required for type=stop)
	@prop {string|null} [code]
	@prop {string|null} [direction]
	@prop {number} [lat] - Required for type=stop
	@prop {number} [lon] - Required for type=stop
	@prop {string[]|null} [routeIds] - Routes serving the stop (type=stop)
	@prop {string} [shortName] - Required for type=route
	@prop {string|null} [longName]
	@prop {string|null} [description]
	@prop {number|null} [routeType]
	@prop {string|null} [color] - Route color, hex (type=route)
	@prop {string|null} [textColor]
	@prop {boolean} [disabled]
	@prop {string} [class] - Extra classes on the button
-->
<script>
	import { Star } from '@lucide/svelte';
	import { Button } from '$components/ui/button';
	import { t } from 'svelte-i18n';
	import { favorites } from '$stores/favoritesStore';
	import { notifyFavoriteSaved, notifyFavoriteRemoved } from '$lib/favoriteNotifications';

	let {
		type,
		id,
		name = null,
		code = null,
		direction = null,
		lat = null,
		lon = null,
		routeIds = null,
		shortName = null,
		longName = null,
		description = null,
		routeType = null,
		color = null,
		textColor = null,
		disabled = false,
		class: className = ''
	} = $props();

	// Read membership from the writable array (not a Set derived store) so the
	// auto-subscription always invalidates when favorites.toggle() writes.
	let isFav = $derived($favorites.some((f) => f.type === type && f.id === id));

	let label = $derived(isFav ? $t('favorites.remove') : $t('favorites.add'));
	function handleClick() {
		const result = favorites.toggle({
			type,
			id,
			name,
			code,
			direction,
			lat,
			lon,
			routeIds,
			shortName,
			longName,
			description,
			routeType,
			color,
			textColor
		});

		if (result === 'added') {
			notifyFavoriteSaved();
		} else if (result === 'removed') {
			notifyFavoriteRemoved();
		}
	}
</script>

<Button
	aria-label={label}
	aria-pressed={isFav}
	{disabled}
	class="{isFav ? 'text-link' : 'text-muted-foreground'} {className}"
	onclick={handleClick}
	size="icon-lg"
	title={label}
	variant="ghost"
>
	<Star class="size-5" fill={isFav ? 'currentColor' : 'none'} />
</Button>
