/** Slow tiles shouldn't hold back a map that already has some of its streets. */
export const MAX_DRAW_WAIT_MS = 3000;

interface DrawingMap {
	on(type: string, listener: (event: { error?: Error }) => void): unknown;
	off(type: string, listener: (event: { error?: Error }) => void): unknown;
}

/**
 * Resolves once a MapLibre map has streets to look at, and rejects when its style
 * can't be loaded, which leaves it with none. A tile that fails is only a gap.
 * Also resolves if the map is removed, since it would never say anything again.
 */
export function mapLibreDrawn(map: DrawingMap): Promise<void> {
	return new Promise((resolve, reject) => {
		const onError = ({ error }: { error?: Error }) =>
			reject(error ?? new Error('The basemap could not be loaded'));
		const onStyle = () => {
			map.off('error', onError);
			setTimeout(resolve, MAX_DRAW_WAIT_MS);
		};
		map.on('error', onError);
		map.on('style.load', onStyle);
		map.on('load', () => resolve());
		map.on('remove', () => resolve());
	});
}

/** `drawn`, or a while later if it takes too long. */
export function drawnOrWaited(drawn: Promise<unknown>): Promise<unknown> {
	return Promise.race([
		drawn,
		new Promise<void>((resolve) => setTimeout(resolve, MAX_DRAW_WAIT_MS))
	]);
}
