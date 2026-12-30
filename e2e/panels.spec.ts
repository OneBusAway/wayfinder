import type { Page } from '@playwright/test';
import { expect, openMap, openStop, test } from './map';

const heading = (page: Page, name: string) => page.getByRole('heading', { name });
// The home card has one too, which can still be on its way out.
const planTrip = (page: Page) =>
	page.getByTestId('search-header').getByRole('button', { name: 'Plan a Trip' });

test('a stop picked from search results has the focus', async ({ page }) => {
	await openMap(page);
	await openStop(page);
	const field = page.getByRole('textbox', { name: 'Search' });
	await field.fill('200');
	await field.press('Enter');
	await page
		.getByRole('button', { name: /^Medical Center/ })
		.first()
		.click();
	await expect(page).toHaveURL('/map/stops/1_200');
	await expect(heading(page, 'Medical Center')).toBeFocused();
});

test('closing the planner goes back to the stop, and the focus with it', async ({ page }) => {
	await openMap(page);
	await openStop(page);
	await planTrip(page).click();
	await expect(heading(page, 'Library Walk')).toBeHidden();
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/map/stops/1_100');
	await expect(heading(page, 'Library Walk')).toBeFocused();
});

test('closing a panel gives the focus back to what opened it', async ({ page }) => {
	await openMap(page);
	const allRoutes = page.getByRole('button', { name: 'All Routes' });
	await allRoutes.click();
	await expect(heading(page, 'All Routes')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(allRoutes).toBeFocused();
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 } });

	test('closing the planner puts the focus on the stop, its button being out of sight', async ({
		page
	}) => {
		await page.goto('/map/stops/1_100');
		await expect(heading(page, 'Library Walk')).toBeVisible();
		await page.getByRole('button', { name: 'Search' }).first().click();
		await planTrip(page).click();
		await expect(heading(page, 'Library Walk')).toBeHidden();
		await page.keyboard.press('Escape');
		await expect(page).toHaveURL('/map/stops/1_100');
		await expect(heading(page, 'Library Walk')).toBeFocused();
	});
});
