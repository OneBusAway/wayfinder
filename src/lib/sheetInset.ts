/**
 * Tells the map how much of its bottom edge sheets cover, as `--sheet-inset` on the
 * document, so what sits along that edge (the map's attribution above all) can stay
 * in view. An action for the element that covers it.
 */
const heights = new Map<HTMLElement, number>();

function update() {
	const { style } = document.documentElement;
	const inset = Math.max(0, ...heights.values());
	if (inset) style.setProperty('--sheet-inset', `${inset}px`);
	else style.removeProperty('--sheet-inset');
}

export function reportSheetInset(node: HTMLElement) {
	const measure = () => {
		if (heights.get(node) === node.offsetHeight) return;
		heights.set(node, node.offsetHeight);
		update();
	};
	const observer = new ResizeObserver(measure);
	observer.observe(node);
	measure();
	return {
		destroy() {
			observer.disconnect();
			heights.delete(node);
			update();
		}
	};
}
