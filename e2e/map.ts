import { test as base, expect, type Page } from '@playwright/test';
import { serveBasemaps, type Host, type Rgb } from './basemaps';

/**
 * A test whose maps are served locally. `down` lists the map hosts that can't be
 * reached at first; a test changes that partway by editing `outage`.
 */
export const test = base.extend<{ down: Host[]; outage: Host[]; unanswered: string[] }>({
	down: [[], { option: true }],
	outage: async ({ down }, use) => use([...down]),
	unanswered: [
		async ({ context, outage }, use) => {
			const unanswered = await serveBasemaps(context, outage);
			await use(unanswered);
			expect(unanswered, 'requests that would have gone to the network').toEqual([]);
		},
		{ auto: true }
	]
});

export { expect };

/** Channels may be off by this much: blending and color profiles round differently. */
const TOLERANCE = 12;

interface Area {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** How many pixels of a color are on screen in `area`, WebGL included, and the box around them. */
async function findColor(page: Page, color: Rgb, area: Area) {
	const png = (await page.screenshot({ scale: 'css', clip: area })).toString('base64');
	return page.evaluate(
		async ({ png, color, area, TOLERANCE }) => {
			const image = new Image();
			image.src = `data:image/png;base64,${png}`;
			await image.decode();
			const { width, height } = image;
			const context = new OffscreenCanvas(width, height).getContext('2d')!;
			context.drawImage(image, 0, 0);
			const { data } = context.getImageData(0, 0, width, height);

			let [count, left, top, right, bottom] = [0, width, height, 0, 0];
			for (let i = 0; i < data.length; i += 4) {
				if (color.some((channel, c) => Math.abs(channel - data[i + c]) > TOLERANCE)) continue;
				const x = (i / 4) % width;
				const y = Math.floor(i / 4 / width);
				count++;
				left = Math.min(left, x);
				right = Math.max(right, x);
				top = Math.min(top, y);
				bottom = Math.max(bottom, y);
			}
			return {
				count,
				first: Array.from(data.slice(0, 3)),
				box: { x: area.x + left, y: area.y + top, width: right - left, height: bottom - top }
			};
		},
		{ png, color, area, TOLERANCE }
	);
}

/** An empty part of the map: right of the panel, above the stops. */
export const EMPTY_SPOT = { x: 1000, y: 110 };

export async function expectBasemap(page: Page, color: Rgb) {
	await expect
		.poll(async () => {
			const { count, first } = await findColor(page, color, {
				...EMPTY_SPOT,
				width: 10,
				height: 10
			});
			return count === 100 ? color : { count, first };
		})
		.toEqual(color);
}

/** The map, without the panel beside it or the header. */
const MAP_AREA = { x: 420, y: 60, width: 860, height: 640 };

/** The box around everything on the map in this color, once there's `minPixels` of it: by default, a line's worth. */
export async function boxAround(page: Page, color: Rgb, minPixels = 500) {
	let found = await findColor(page, color, MAP_AREA);
	await expect
		.poll(async () => {
			const previous = found;
			found = await findColor(page, color, MAP_AREA);
			// The map may still be on its way there.
			return JSON.stringify(previous.box) === JSON.stringify(found.box) ? found.count : 0;
		})
		.toBeGreaterThan(minPixels);
	return found.box;
}

export function stopMarker(page: Page, name: string) {
	return page.locator('.arcgis-overlay-container').getByRole('button', { name });
}

export async function openMap(page: Page) {
	await page.goto('/');
	await expect(stopMarker(page, 'Library Walk')).toBeVisible();
}

/** Opens a stop from its marker and sees its next departure. */
export async function openStop(page: Page) {
	await stopMarker(page, 'Library Walk').click();
	await expect(page).toHaveURL('/map/stops/1_100');
	await expect(page.getByRole('heading', { name: 'Library Walk' })).toBeVisible();
	await expect(page.getByRole('button', { name: /^10 Downtown/ })).toBeVisible();
}
