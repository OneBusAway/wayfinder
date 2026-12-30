import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { resetCurrentRegionForTesting, setCurrentRegion } from '$lib/pocket/currentRegion.svelte';
import { clearRegionCookie, SEATTLE, TAMPA } from '../../tests/lib/pocket/fixtures';
import DataCredits from '../DataCredits.svelte';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$env/dynamic/public', async () => ({
	env: (await import('../../tests/lib/pocket/fixtures')).POCKET_ENV
}));

const agency = { id: 'a', text: 'Data from the agency', url: 'https://a.example/', streets: false };
const plain = { id: 'b', text: 'Free of charge', url: null, streets: false };
const streets = { id: 'osm', text: '© Mappers', url: 'https://osm.example/', streets: true };

afterEach(() => {
	resetCurrentRegionForTesting();
	clearRegionCookie();
});

it("credits the region's agencies, and follows the region", async () => {
	setCurrentRegion({ ...SEATTLE, credits: [agency, plain, streets] });
	render(DataCredits);
	expect(screen.getByRole('link', { name: agency.text })).toHaveAttribute('href', agency.url);
	expect(screen.getByText(plain.text)).toBeInTheDocument();
	expect(screen.queryByText(streets.text)).toBeNull();

	setCurrentRegion(TAMPA);
	await tick();
	expect(screen.queryByTestId('data-credits')).toBeNull();
});

it('credits the streets where walks are shown', () => {
	setCurrentRegion({ ...SEATTLE, credits: [streets] });
	render(DataCredits, { streets: true });
	expect(screen.getByRole('link', { name: streets.text })).toBeInTheDocument();
});
