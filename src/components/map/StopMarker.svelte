<!-- eslint-disable svelte/block-lang -->
<script>
	// @ts-check
	import { FontAwesomeIcon } from '@fortawesome/svelte-fontawesome';
	import { faBus } from '@fortawesome/free-solid-svg-icons';
	import { routeLabel } from '$lib/stopNumber';
	// The direction caret is an inline SVG matching FA's faCaretUp filled triangle.

	/**
	 * @typedef {import('@fortawesome/fontawesome-svg-core').IconDefinition} IconDefinition
	 * @typedef {import('$lib/types').Stop} Stop
	 *
	 * @typedef {Object} Props
	 * @property {Stop} stop
	 * @property {(event: MouseEvent) => void} onClick
	 * @property {() => boolean} [isInteractive] - Whether the marker can be activated or focused
	 * @property {IconDefinition} icon - Font Awesome icon for the route type
	 * @property {boolean} [isHighlighted]
	 * @property {boolean} [showRoutesLabel]
	 * @property {'full'|'routeDot'|'hidden'} [emphasis] - Marker prominence, decided by the map
	 *     layer from the current selection. `full` is the pin used for browsing.
	 * @property {string|null} [dotColor] - Ring color for the `routeDot` tier.
	 */

	/** @type {Props} */
	let {
		stop,
		onClick,
		isInteractive = () => true,
		icon,
		isHighlighted = false,
		showRoutesLabel = false,
		emphasis = 'full',
		dotColor = null
	} = $props();

	const interactive = $derived(isInteractive());

	const MAX_ROUTES_TO_SHOW = 3;
	let isExpanded = $state(false);

	const routeNames = $derived(
		(stop?.routes || [])
			.map((r) => routeLabel(r ?? {}) || r?.code || (r?.id ? String(r.id).split('_').pop() : null))
			.filter(Boolean)
	);

	const displayedRouteNames = $derived(
		isExpanded ? routeNames : routeNames.slice(0, MAX_ROUTES_TO_SHOW)
	);

	const remainingRoutesCount = $derived(Math.max(0, routeNames.length - MAX_ROUTES_TO_SHOW));

	const routesLabelText = $derived(
		displayedRouteNames.length > 0
			? `${displayedRouteNames.join(', ')}${!isExpanded && remainingRoutesCount > 0 ? ' +' + remainingRoutesCount : ''}`
			: ''
	);

	// The selected stop is always among the stops served by the drawn routes, so
	// `emphasis: 'routeDot'` and `isHighlighted` collide by construction. Highlight
	// wins: the stop the rider picked must never be the quietest thing on screen.
	const resolvedEmphasis = $derived(isHighlighted ? 'full' : emphasis);
	const isFullPin = $derived(!isHighlighted && resolvedEmphasis === 'full');

	// Nearly every stop is a bus stop, so only the others say what stops there.
	const isBrowsingDot = $derived(isFullPin && icon.iconName === faBus.iconName);

	const DIRECTIONS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
	const directionIndex = $derived(DIRECTIONS.indexOf(stop?.direction?.toLowerCase() ?? ''));

	const labelPosition = $derived(
		(() => {
			if (!stop?.direction) return 'bottom';
			const dir = stop.direction.toLowerCase();
			// If direction is south/southeast/southwest, position label to the side
			if (dir === 's' || dir === 'se' || dir === 'sw') {
				return 'side';
			}
			return 'bottom';
		})()
	);

	/**
	 * @param {Event} event
	 */
	function toggleRoutesList(event) {
		event.preventDefault();
		event.stopPropagation();

		if (!interactive) return;

		isExpanded = !isExpanded;
	}

	/**
	 * @param {KeyboardEvent} event
	 */
	function handleRoutesLabelKeydown(event) {
		if (!interactive || (event.key !== 'Enter' && event.key !== ' ')) return;

		event.preventDefault();
		event.stopPropagation();
		toggleRoutesList(event);
	}

	$effect(() => {
		if (!showRoutesLabel) {
			isExpanded = false;
		}
	});
</script>

<div class="marker-container">
	{#if resolvedEmphasis !== 'hidden'}
		<!-- The button keeps its 32px box in every tier. Collapsing the *icon* to a
		     dot is the whole point, but collapsing the hit target with it would put
		     the control under the WCAG 2.5.8 minimum and make it unusable on touch. -->
		<button
			class="marker-hit-area h-8 w-8"
			onclick={onClick}
			aria-label={stop.name}
			disabled={!interactive}
		>
			{#if isHighlighted}
				<!-- Not an icon: the bus is what a rider looks for on the map, and this isn't one. -->
				<span class="selected-dot"></span>
				<span class="selected-label" aria-hidden="true">{stop.name}</span>
			{:else if isBrowsingDot}
				<span class="stop-dot">
					{#if directionIndex >= 0}
						<span class="stop-dot-pointer" style:rotate="{directionIndex * 45}deg"></span>
					{/if}
				</span>
			{:else if isFullPin}
				<span class="custom-marker border-border">
					<span class="bus-icon">
						<FontAwesomeIcon {icon} />
						{#if stop.direction}
							<span class="direction-arrow {stop.direction.toLowerCase()}">
								<!-- 12.5x20 matches the old faCaretUp element box (0.625em x 1em at
								     the .direction-arrow font-size: 20px), so the eight positional
								     offsets below stay correct without retuning them. -->
								<svg
									width="12.5"
									height="20"
									viewBox="0 0 24 24"
									fill="currentColor"
									aria-hidden="true"
								>
									<polygon points="12,4 22,20 2,20" />
								</svg>
							</span>
						{/if}
					</span>
				</span>
			{:else}
				<span class="emphasis-dot route-dot" style={dotColor ? `border-color: ${dotColor};` : ''}
				></span>
			{/if}
		</button>
	{/if}

	{#if isFullPin && showRoutesLabel && routesLabelText}
		<div
			role="button"
			tabindex={interactive ? 0 : -1}
			class="routes-label {isExpanded ? 'expanded' : ''} position-{labelPosition}"
			onclick={toggleRoutesList}
			onkeydown={handleRoutesLabelKeydown}
			aria-expanded={isExpanded}
			aria-disabled={!interactive}
			aria-label={isExpanded ? 'Collapse route list' : `Show all ${routeNames.length} routes`}
		>
			<span class="label-text">{routesLabelText}</span>
			{#if remainingRoutesCount > 0 && !isExpanded}
				<span class="expand-indicator" title="Click to see all routes">⋯</span>
			{/if}
		</div>
	{/if}
</div>

<style lang="postcss">
	@reference '../../app.css';

	.marker-container {
		position: relative;
		display: inline-block;
		pointer-events: none;
	}

	.marker-container > * {
		pointer-events: auto;
	}

	.marker-hit-area {
		display: flex;
		justify-content: center;
		align-items: center;
		background: none;
		border: none;
		padding: 0;
		position: relative;
	}

	.marker-hit-area:not(:disabled):hover {
		cursor: pointer;
	}

	.custom-marker {
		@apply h-8 w-8 rounded-md border-2 bg-popover text-popover-foreground;
		display: flex;
		justify-content: center;
		align-items: center;
		position: relative;
	}

	.emphasis-dot {
		border-radius: 50%;
		display: block;
		flex: none;
	}

	/* "Beads on a string" along the drawn route: reads as a stop on a line the
	   rider cares about, without competing with the line itself. */
	.route-dot {
		height: 14px;
		width: 14px;
		background: #fff;
		border-width: 2.5px;
		border-style: solid;
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.28);
	}

	.stop-dot {
		@apply bg-link;
		position: relative;
		height: 14px;
		width: 14px;
		border: 2.5px solid #fff;
		border-radius: 50%;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.4);
	}

	.marker-hit-area:not(:disabled):hover .stop-dot {
		scale: 1.25;
	}

	/* Turns about the middle of the dot, just clear of its edge. */
	.stop-dot-pointer {
		position: absolute;
		inset: -8px;
	}

	.stop-dot-pointer::before {
		content: '';
		position: absolute;
		top: 0;
		left: 50%;
		translate: -50% 0;
		border: 4px solid transparent;
		border-top: 0;
		border-bottom: 5px solid #fff;
		filter: drop-shadow(0 0 1px rgb(0 0 0 / 0.6));
	}

	.selected-dot {
		@apply bg-link;
		height: 22px;
		width: 22px;
		border: 3px solid #fff;
		border-radius: 50%;
		box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
		display: flex;
	}

	.selected-dot::after {
		content: '';
		margin: auto;
		height: 6px;
		width: 6px;
		border-radius: 50%;
		background: #fff;
	}

	/* On a phone the name is in the sheet, and there is no room for it here. */
	.selected-label {
		@apply hidden text-foreground md:block;
		position: absolute;
		inset-inline-start: calc(100% + 4px);
		white-space: nowrap;
		pointer-events: none;
		font-size: 14px;
		line-height: 18px;
		font-weight: 600;
		text-shadow:
			0 0 3px var(--background),
			0 0 3px var(--background),
			0 0 5px var(--background);
	}

	.bus-icon {
		font-size: 18px;
	}

	.direction-arrow {
		position: absolute;
		font-size: 20px;
	}

	.direction-arrow.n {
		top: -20px;
		left: 8px;
		transform: rotate(0deg);
	}
	.direction-arrow.ne {
		top: -18px;
		right: -10px;
		transform: rotate(45deg);
	}
	.direction-arrow.e {
		right: -13px;
		top: 0px;
		transform: rotate(90deg);
	}
	.direction-arrow.se {
		bottom: -17px;
		right: -10px;
		transform: rotate(135deg);
	}
	.direction-arrow.s {
		bottom: -20px;
		left: 8px;
		transform: rotate(180deg);
	}
	.direction-arrow.sw {
		bottom: -18px;
		left: -10px;
		transform: rotate(225deg);
	}
	.direction-arrow.w {
		left: -13px;
		top: 0px;
		transform: rotate(270deg);
	}
	.direction-arrow.nw {
		top: -17px;
		left: -10px;
		transform: rotate(315deg);
	}

	.routes-label {
		background: none;
		border: none;
		padding: 0;
		margin: 0;
		font: inherit;
		cursor: pointer;

		position: absolute;
		@apply text-xs font-semibold;
		color: #1f2937;
		/* Map-label halo (like iOS): outline the text against the map instead
		   of drawing a bubble behind it. */
		--halo-color: rgba(255, 255, 255, 0.95);
		text-shadow:
			0 0 3px var(--halo-color),
			0 0 3px var(--halo-color),
			0 1px 2px var(--halo-color),
			0 -1px 2px var(--halo-color),
			1px 0 2px var(--halo-color),
			-1px 0 2px var(--halo-color);
		pointer-events: auto;
		z-index: 10;
		/* Absolutely-positioned inside the ~32px marker container, so without an
		   explicit width the label shrink-wraps to the container's width and
		   wraps after nearly every token. */
		width: max-content;
		max-width: 140px;
		text-align: center;
		white-space: normal;
		line-height: 1.3;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.25rem;
		outline: none;
	}

	:global(.dark) .routes-label {
		color: #fff;
		--halo-color: rgba(0, 0, 0, 0.9);
	}

	.routes-label:focus {
		outline: 2px solid;
		@apply outline-brand;
		outline-offset: 2px;
	}

	.routes-label.position-bottom {
		top: calc(100% + 6px);
		left: 50%;
		transform: translateX(-50%);
	}

	.routes-label.position-side {
		top: 50%;
		left: calc(100% + 6px);
		transform: translateY(-50%);
	}

	.routes-label.expanded {
		max-width: 220px;
	}

	.expand-indicator {
		@apply text-sm font-bold;
		transition: color 0.2s ease;
		flex-shrink: 0;
	}

	.routes-label:hover .expand-indicator,
	.routes-label:hover .label-text {
		@apply text-brand;
	}
</style>
