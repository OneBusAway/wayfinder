import { CENTER } from './env';
import { boxAround, expect, openMap, openStop, test } from './map';

const RIDER_BLUE = [0, 123, 255] as const;

test.use({
	geolocation: { latitude: CENTER.lat + 0.001, longitude: CENTER.lon },
	permissions: ['geolocation']
});

test('the stops nearby say what they are near, and the map shows where that is', async ({
	page
}) => {
	await openMap(page);
	const mark = page.getByTestId('map-center-mark');
	await expect(page.getByRole('heading', { name: 'Near the center of the map' })).toBeVisible();
	await expect(mark).toHaveAttribute('data-shown', 'true');
	const marked = (await mark.boundingBox())!;

	await page.getByRole('button', { name: /location/i }).click();
	await expect(page.getByRole('heading', { name: 'Near you' })).toBeVisible();
	await expect(mark).toHaveAttribute('data-shown', 'false');

	// The rider is put where the mark was, so this also tells that the place the mark
	// stands for is the one that's under it.
	const dot = await boxAround(page, [...RIDER_BLUE], 100);
	expect(Math.abs(dot.x + dot.width / 2 - (marked.x + marked.width / 2))).toBeLessThan(3);
	expect(Math.abs(dot.y + dot.height / 2 - (marked.y + marked.height / 2))).toBeLessThan(3);
});

test('the middle of the map is not marked while a stop is open', async ({ page }) => {
	await openMap(page);
	const mark = page.getByTestId('map-center-mark');
	await expect(mark).toHaveAttribute('data-shown', 'true');
	await openStop(page);
	await expect(mark).toHaveAttribute('data-shown', 'false');
});
