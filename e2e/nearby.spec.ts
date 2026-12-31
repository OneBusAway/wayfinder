import { CENTER } from './env';
import { expect, openMap, openStop, stopMarker, test } from './map';

test.use({
	geolocation: { latitude: CENTER.lat, longitude: CENTER.lon },
	permissions: ['geolocation']
});

test('the stops nearby say what they are near, and the map marks where that is', async ({
	page
}) => {
	const asked = page.waitForRequest(/stops-for-location.*radius=400/);
	await openMap(page);
	const mark = page.getByTestId('map-center-mark');
	await expect(page.getByRole('heading', { name: 'Near the center of the map' })).toBeVisible();
	await expect(mark).toHaveAttribute('data-shown', 'true');

	// Two stops with a known distance between them tell what place is under the mark.
	const middle = async (locator: typeof mark) => {
		const { x, width } = (await locator.boundingBox())!;
		return x + width / 2;
	};
	const [west, east] = [CENTER.lon + 0.002, CENTER.lon + 0.012];
	const westX = await middle(stopMarker(page, 'Library Walk'));
	const eastX = await middle(stopMarker(page, 'Medical Center'));
	const pixelsPerDegree = (eastX - westX) / (east - west);
	const { searchParams } = new URL((await asked).url());
	const askedX = westX + (Number(searchParams.get('lng')) - west) * pixelsPerDegree;
	expect(Math.abs(askedX - (await middle(mark)))).toBeLessThan(5);
	expect(Number(searchParams.get('lat'))).toBeCloseTo(CENTER.lat, 3);

	await page.getByRole('button', { name: /location/i }).click();
	await expect(page.getByRole('heading', { name: 'Near you' })).toBeVisible();
	await expect(mark).toHaveAttribute('data-shown', 'false');
});

test('the middle of the map is not marked while a stop is open', async ({ page }) => {
	await openMap(page);
	const mark = page.getByTestId('map-center-mark');
	await expect(mark).toHaveAttribute('data-shown', 'true');
	await openStop(page);
	await expect(mark).toHaveAttribute('data-shown', 'false');
});
