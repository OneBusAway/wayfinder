import type { Page } from '@playwright/test';
import { campusOver, ESRI, type Host, type Rgb } from './basemaps';
import { expect, expectBasemap, openMap, openStop, stopMarker, test } from './map';

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

const outages: { name: string; down: Host[]; leaves: Rgb }[] = [
	{ name: 'the campus map', down: ['campus'], leaves: ESRI.light },
	{ name: 'the Esri map', down: ['esri'], leaves: campusOver('light', WHITE) }
];

for (const { name, down, leaves } of outages) {
	test.describe(`without ${name}`, () => {
		test.use({ down });

		test('shows what is left of the map, and stops still open', async ({ page }) => {
			await openMap(page);
			await expectBasemap(page, leaves);
			await openStop(page);
		});
	});
}

/** How far apart two stops are drawn. With no projection to go by, they'd share one spot. */
async function stopGap(page: Page) {
	const library = await stopMarker(page, 'Library Walk').boundingBox();
	const hospital = await stopMarker(page, 'Medical Center').boundingBox();
	return hospital!.x - library!.x;
}

test.describe('without any map', () => {
	test.use({ colorScheme: 'light', down: ['campus', 'esri'] });

	test('keeps stops in their places, and the maps appear once they can', async ({
		page,
		outage
	}) => {
		await openMap(page);
		await expectBasemap(page, WHITE);
		expect(await stopGap(page)).toBeGreaterThan(100);

		outage.length = 0;
		await page.emulateMedia({ colorScheme: 'dark' });
		await expectBasemap(page, campusOver('dark', ESRI.dark));
		expect(await stopGap(page)).toBeGreaterThan(100);
	});
});

test('still zooms by level when the maps go down before a theme change', async ({
	page,
	outage
}) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await openMap(page);
	await expectBasemap(page, campusOver('light', ESRI.light));
	const before = await stopGap(page);

	outage.push('campus', 'esri');
	await page.emulateMedia({ colorScheme: 'dark' });
	await expectBasemap(page, BLACK);
	await page.getByRole('button', { name: 'Zoom out' }).click();
	// One level out is half the size.
	await expect.poll(async () => Math.round((before / (await stopGap(page))) * 10) / 10).toBe(2);
});
