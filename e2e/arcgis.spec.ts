import { campusOver, ESRI, type Rgb } from './basemaps';
import { boxAround, expect, expectBasemap, EMPTY_SPOT, openMap, openStop, test } from './map';

const ROUTE_COLOR: Rgb = [255, 0, 255];

test.describe('basemap', () => {
	for (const theme of ['light', 'dark'] as const) {
		test.describe(theme, () => {
			test.use({ colorScheme: theme });

			test(`draws the ${theme} campus map over the ${theme} Esri map`, async ({ page }) => {
				await openMap(page);
				await expectBasemap(page, campusOver(theme, ESRI[theme]));
			});
		});
	}

	test('changes both maps with the theme, there and back', async ({ page }) => {
		await page.emulateMedia({ colorScheme: 'light' });
		await openMap(page);
		await expectBasemap(page, campusOver('light', ESRI.light));

		await page.emulateMedia({ colorScheme: 'dark' });
		await expectBasemap(page, campusOver('dark', ESRI.dark));

		await page.emulateMedia({ colorScheme: 'light' });
		await expectBasemap(page, campusOver('light', ESRI.light));
	});
});

test('opens a stop from its marker and draws its route', async ({ page }) => {
	await openMap(page);
	await openStop(page);
	await boxAround(page, ROUTE_COLOR);
});

test('marks a route in both places when the pointer is on either', async ({ page }) => {
	await openMap(page);
	await openStop(page);
	const row = page.locator('[data-arrival-row]');
	const line = await boxAround(page, ROUTE_COLOR);
	const middle = line.y + line.height / 2;

	await page.mouse.move(line.x + line.width * 0.75, middle);
	await expect(row).toHaveAttribute('data-pointed');
	await page.mouse.move(line.x + line.width * 0.75, middle + 100);
	await expect(row).not.toHaveAttribute('data-pointed');

	await row.hover();
	await expect
		.poll(async () => (await boxAround(page, ROUTE_COLOR)).height)
		.toBeGreaterThan(line.height);
	await page.mouse.move(line.x + line.width * 0.75, middle + 100);
	await expect.poll(async () => (await boxAround(page, ROUTE_COLOR)).height).toBe(line.height);
});

test('shows a live bus and what it is doing', async ({ page }) => {
	await openMap(page);
	await page.getByRole('textbox', { name: 'Search' }).fill('10');
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: '10 Campus Loop' }).click();

	// The bus is in the middle of the square that its route draws.
	const loop = await boxAround(page, ROUTE_COLOR);
	await page.mouse.click(loop.x + loop.width / 2, loop.y + loop.height / 2);

	const popup = page.locator('.esri-popup');
	await expect(popup).toContainText('Downtown');
	await expect(popup).toContainText('Library Walk');
	await expect(popup).toContainText('2 min late');
});

test('plans a trip between two right-clicked places', async ({ page }) => {
	await openMap(page);
	const startHere = page.getByRole('button', { name: 'Start Here' });

	await page.mouse.click(EMPTY_SPOT.x, EMPTY_SPOT.y, { button: 'right' });
	await expect(startHere).toBeVisible();
	const before = await startHere.boundingBox();

	// A second right-click moves the menu instead of closing it.
	await page.mouse.click(700, 420, { button: 'right' });
	await expect.poll(async () => (await startHere.boundingBox())?.x).toBeLessThan(before!.x - 100);
	await startHere.click();

	await page.mouse.click(EMPTY_SPOT.x, EMPTY_SPOT.y, { button: 'right' });
	await page.getByRole('button', { name: 'End Here' }).click();
	await expect(page.getByRole('combobox', { name: 'From' })).toHaveValue(/^32\.\d+, -117\.\d+$/);
	await expect(page.getByRole('combobox', { name: 'To' })).toHaveValue(/^32\.\d+, -117\.\d+$/);

	await page.getByRole('button', { name: 'Plan Your Trip' }).click();
	await expect(page.getByText(/^Toward .*Downtown/)).toBeVisible();
	await boxAround(page, ROUTE_COLOR);
});

test('works over plain HTTP, where browsers leave out crypto.randomUUID', async ({ page }) => {
	const errors: Error[] = [];
	page.on('pageerror', (error) => errors.push(error));
	await page.addInitScript(() => {
		Reflect.deleteProperty(Crypto.prototype, 'randomUUID');
	});

	await openMap(page);
	await openStop(page);
	expect(errors).toEqual([]);
});
