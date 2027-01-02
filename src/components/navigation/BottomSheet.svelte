<!-- eslint-disable svelte/block-lang -->
<!--
    @component
    A phone's draggable bottom sheet, anchored to the bottom edge of its nearest
    positioned ancestor, with three snap points (peek / half / full). From md up it
    fills that ancestor instead, as part of the side panel, which has the background. Content behind it stays
    visible and interactive. Drag the handle row (including the header) to resize;
    on the grab handle, arrow keys step between snap points and Home/End jump to
    the extremes. On a touch screen, a swipe anywhere on the sheet resizes it too.

    @prop {('peek'|'half'|'full')} snap - Bindable current snap point
    @prop {HTMLElement | null} element - Bindable reference to the sheet DOM node (for measuring occlusion)
    @prop {number} scrollTop - Bindable; how far down the body is scrolled, now and to begin with
    @prop {import('svelte').Snippet} header - Condensed header rendered inside the drag-handle row
    @prop {import('svelte').Snippet} children - Scrollable sheet body
-->

<script>
	import '$lib/i18n.js';
	import SheetHandle from '$components/navigation/SheetHandle.svelte';
	import { onMount } from 'svelte';
	import { panelContent, sheetContent } from '$lib/panelTransition';
	import { HALF_CSS, HALF_FRACTION, SheetDrag } from '$lib/sheetDrag.svelte';
	import { reportSheetInset } from '$lib/sheetInset';

	let {
		snap = $bindable('half'),
		element = $bindable(null),
		scrollTop = $bindable(0),
		header,
		children
	} = $props();

	let scroller = $state(null);
	onMount(() => {
		if (scrollTop) scroller.scrollTop = scrollTop;
	});

	export function scrollToTop() {
		if (scroller) scroller.scrollTop = 0;
	}

	const PEEK_HEIGHT = 150;
	const MIN_DRAG_HEIGHT = 120;

	// Not known on the server, where the sheet is at its usual height.
	let containerHeight = $state(0);

	const drag = new SheetDrag({
		heights: () => ({
			peek: PEEK_HEIGHT,
			half: Math.round(containerHeight * HALF_FRACTION),
			full: containerHeight
		}),
		getSnap: () => snap,
		setSnap: (next) => (snap = next),
		minHeight: MIN_DRAG_HEIGHT
	});
</script>

<!-- Global, to also play when the whole side panel opens or closes. -->
<div
	class="pointer-events-none absolute inset-0"
	bind:clientHeight={containerHeight}
	data-panel
	transition:panelContent|global
>
	<div
		bind:this={element}
		use:drag.swipe
		use:reportSheetInset
		class="pointer-events-auto absolute inset-x-0 bottom-0 flex h-(--sheet-height) flex-col overflow-hidden rounded-t-2xl bg-background text-foreground shadow-[0_-8px_24px_rgba(0,0,0,.18)] md:h-full md:rounded-none md:bg-transparent md:shadow-none"
		style:--sheet-height={containerHeight ? `${drag.height}px` : HALF_CSS}
		style:transition={drag.isDragging ? 'none' : 'height .28s cubic-bezier(0,0,.2,1)'}
		data-testid="bottom-sheet"
	>
		<div
			role="presentation"
			class="flex-none cursor-grab touch-none pt-2 md:cursor-auto md:touch-auto"
			{...drag.pointerHandlers}
		>
			<SheetHandle {snap} onkeydown={drag.onkeydown} />

			<div in:sheetContent|global>
				{@render header?.()}
			</div>
		</div>

		<!-- Rows that reach the edges undo this padding with -mx-(--panel-padding).
		     overflow-x-hidden guards against any other incidental overflow. -->
		<div
			bind:this={scroller}
			onscroll={() => (scrollTop = scroller.scrollTop)}
			in:sheetContent|global
			class="flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-(--panel-padding)"
			style:padding-bottom="calc(1rem + env(safe-area-inset-bottom))"
		>
			{@render children?.()}
		</div>
	</div>
</div>
