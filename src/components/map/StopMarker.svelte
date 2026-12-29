<!-- eslint-disable svelte/block-lang -->
<script>
	// @ts-check
	import StopSign from '$components/icons/StopSign.svelte';
	import {
		directionDegrees,
		dotRadius as dotRadiusOf,
		HOLE_RADIUS,
		isBusIcon,
		pointsDown,
		SIGN_HEIGHT,
		signCenterY,
		signWidth
	} from '$lib/MapHelpers/stopSign';
	import { hiddenRouteCount, routesLabelText, stopRouteNames } from '$lib/MapHelpers/routesLabel';
	import { ROOMY } from '$lib/MapHelpers/signPlacement';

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
	 *     layer from the current selection. `full` is the sign used for browsing.
	 * @property {string|null} [dotColor] - Ring color for the `routeDot` tier.
	 * @property {import('$lib/MapHelpers/signPlacement').SignPlacement} [placement] - How the sign
	 *     fits in among the others: see signPlacement.ts.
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
		dotColor = null,
		placement = ROOMY
	} = $props();

	const uid = $props.id();

	const interactive = $derived(isInteractive());

	let isExpanded = $state(false);

	const routeNames = $derived(stopRouteNames(stop));
	const remainingRoutesCount = $derived(hiddenRouteCount(routeNames));
	const labelText = $derived(routesLabelText(routeNames, isExpanded));

	// The selected stop is always among the stops served by the drawn routes, so
	// `emphasis: 'routeDot'` and `isHighlighted` collide by construction. Highlight
	// wins: the stop the rider picked must never be the quietest thing on screen.
	const resolvedEmphasis = $derived(isHighlighted ? 'full' : emphasis);
	const isFullPin = $derived(!isHighlighted && resolvedEmphasis === 'full');

	const isWide = $derived(!isBusIcon(icon));
	const degrees = $derived(directionDegrees(stop?.direction));

	const SELECTED_SCALE = 1.5;
	const PRESS_MARGIN = 3;
	const MIN_PRESS_SIZE = 24;

	// Clear of the lines and vehicles around the open stop. A point at the bottom
	// needs a little more pole.
	const rise = $derived(isHighlighted ? (pointsDown(stop?.direction) ? 14 : 9) : placement.rise);
	const isSign = $derived(resolvedEmphasis === 'full' && rise !== null);
	const scale = $derived(isHighlighted ? SELECTED_SCALE : 1);
	const signY = $derived(signCenterY(rise ?? 0));
	const dotRadius = $derived(dotRadiusOf(isWide));

	/** What can be pressed: the sign and its pole, or a fingertip around a dot. */
	const press = $derived.by(() => {
		if (!isSign) {
			const size = isFullPin ? MIN_PRESS_SIZE : 32;
			return { width: size, height: size, left: -size / 2, top: -size / 2 };
		}
		const width = (signWidth(isWide) + PRESS_MARGIN * 2) * scale;
		const top = (signY - SIGN_HEIGHT / 2 - PRESS_MARGIN) * scale;
		return { width, height: 4 * scale - top, left: -width / 2, top };
	});

	/** @param {MouseEvent} event */
	function handleClick(event) {
		if (interactive) onClick(event);
	}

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

<!-- Has no size, and is right on the stop's place on the map. Everything is drawn
     around that. -->
<div class="marker-container">
	{#if resolvedEmphasis !== 'hidden'}
		<!-- A dot can be pressed well beyond its edge: on its own it would be under
		     the WCAG 2.5.8 minimum, and unusable by touch. -->
		<!-- Not `disabled`: opening a stop changes every marker at once, and each change
		     to that has Safari check the page against every :has(:disabled) again. -->
		<button
			class="marker-hit-area"
			style:width="{press.width}px"
			style:height="{press.height}px"
			style:left="{press.left}px"
			style:top="{press.top}px"
			onclick={handleClick}
			tabindex={interactive ? 0 : -1}
			aria-label={stop.name}
			aria-disabled={!interactive}
		>
			{#if resolvedEmphasis === 'routeDot'}
				<span class="emphasis-dot route-dot" style={dotColor ? `border-color: ${dotColor};` : ''}
				></span>
			{/if}
		</button>

		{#if isSign}
			<svg aria-hidden="true" class="drawing {isHighlighted ? 'selected-sign' : 'stop-sign'}">
				<defs>
					<radialGradient id="{uid}-hole" cx="0.5" cy="0.2" r="0.8">
						<stop offset="0.6" stop-color="var(--hole-deep)" />
						<stop offset="0.92" stop-color="var(--hole-lit)" />
					</radialGradient>
					<linearGradient
						id="{uid}-pole"
						gradientUnits="userSpaceOnUse"
						x1="0"
						y1="-1.6"
						x2="0"
						y2="1.4"
					>
						<stop offset="0" stop-color="var(--pole)" />
						<stop offset="1" stop-color="var(--pole-end)" />
					</linearGradient>
				</defs>
				<g transform="scale({scale})">
					<circle
						r={HOLE_RADIUS}
						fill="url(#{uid}-hole)"
						stroke="var(--hole-rim)"
						stroke-width="0.5"
					/>
					<path data-part="pole" d="M-1.1 1.4V{signY}H1.1V1.4Z" fill="url(#{uid}-pole)" />
					<g transform="translate(0 {signY})">
						<StopSign {icon} direction={stop?.direction} isOnMap />
					</g>
				</g>
			</svg>
		{:else if isFullPin}
			<svg aria-hidden="true" class="drawing stop-dot">
				{#snippet dot()}
					<circle r={dotRadius} />
					{#if degrees !== null}
						<path
							data-part="point"
							d="M-3 {1.5 - dotRadius}L0 {-dotRadius - 3.5}L3 {1.5 - dotRadius}Z"
							transform="rotate({degrees})"
						/>
					{/if}
				{/snippet}
				<g class="fill-background stroke-background" stroke-width="3" stroke-linejoin="round">
					{@render dot()}
				</g>
				<g class="fill-link">{@render dot()}</g>
			</svg>
		{/if}

		{#if isHighlighted}
			<span
				class="selected-label"
				aria-hidden="true"
				style:top="{signY * SELECTED_SCALE - 9}px"
				style:inset-inline-start="{(signWidth(isWide) / 2) * SELECTED_SCALE + 14}px"
				>{stop.name}</span
			>
		{:else if isFullPin && placement.label}
			<span
				class="station-label"
				aria-hidden="true"
				style:left="{placement.label.x}px"
				style:top="{placement.label.y}px">{stop.name}</span
			>
		{/if}
	{/if}

	{#if isFullPin && placement.hasRoutesRoom && showRoutesLabel && labelText}
		<div
			role="button"
			tabindex={interactive ? 0 : -1}
			class="routes-label {isExpanded ? 'expanded' : ''}"
			onclick={toggleRoutesList}
			onkeydown={handleRoutesLabelKeydown}
			aria-expanded={isExpanded}
			aria-disabled={!interactive}
			aria-label={isExpanded ? 'Collapse route list' : `Show all ${routeNames.length} routes`}
		>
			<span class="label-text">{labelText}</span>
			{#if remainingRoutesCount > 0 && !isExpanded}
				<span class="expand-indicator" title="Click to see all routes">⋯</span>
			{/if}
		</div>
	{/if}
</div>

<style lang="postcss">
	@reference '../../app.css';

	.marker-container {
		--hole-deep: #263147;
		--hole-lit: #8f99ab;
		--hole-rim: #263147;
		--pole: #16191c;
		--pole-end: #263147;
		position: relative;
		width: 0;
		height: 0;
		pointer-events: none;
	}

	:global(.dark) .marker-container {
		--hole-deep: #030508;
		--hole-lit: #26334d;
		--hole-rim: #eef2f8;
		--pole: #dfe4e8;
		--pole-end: #030508;
	}

	.marker-container > button,
	.marker-container > [role='button'] {
		pointer-events: auto;
	}

	.marker-hit-area {
		position: absolute;
		display: flex;
		justify-content: center;
		align-items: center;
		background: none;
		border: none;
		border-radius: 6px;
		padding: 0;
	}

	/* The app gives every button that isn't `disabled` a pointer. */
	.marker-hit-area[aria-disabled='true'] {
		cursor: default;
	}

	.drawing {
		position: absolute;
		top: 0;
		left: 0;
		width: 1px;
		height: 1px;
		overflow: visible;
		pointer-events: none;
	}

	.marker-hit-area:not([aria-disabled='true']):hover + .stop-dot {
		scale: 1.25;
		transform-origin: 0 0;
	}

	.selected-sign {
		transform-origin: 0 0;
		animation: grow 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
	}

	@keyframes grow {
		from {
			transform: scale(0.62);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.selected-sign {
			animation: none;
		}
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

	.selected-label,
	.station-label {
		@apply text-foreground;
		position: absolute;
		white-space: nowrap;
		pointer-events: none;
		font-weight: 600;
		text-shadow:
			0 0 3px var(--background),
			0 0 3px var(--background),
			0 0 5px var(--background);
	}

	/* On a phone the name is in the sheet, and there is no room for it here. */
	.selected-label {
		@apply hidden md:block;
		font-size: 14px;
		line-height: 18px;
	}

	.station-label {
		font-size: 12px;
		line-height: 16px;
	}

	.routes-label {
		background: none;
		border: none;
		padding: 0;
		margin: 0;
		font: inherit;
		cursor: pointer;

		/* Under the foot of the pole: the sign is above it. */
		position: absolute;
		top: 8px;
		left: 0;
		transform: translateX(-50%);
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
		/* Its container has no width, so without one of its own the label would wrap
		   after nearly every token. */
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
