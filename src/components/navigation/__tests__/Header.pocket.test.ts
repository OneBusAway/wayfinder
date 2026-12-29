import { render, screen } from '@testing-library/svelte';
import { beforeEach, expect, test, vi } from 'vitest';
import { resetCurrentRegionForTesting, setCurrentRegion } from '$lib/pocket/currentRegion.svelte';
import { POCKET_ENV, SEATTLE } from '../../../tests/lib/pocket/fixtures';
import Header from '../Header.svelte';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$env/static/public', () => ({
	PUBLIC_OBA_LOGO_URL: '/oba-logo.svg',
	PUBLIC_NAV_BAR_LINKS: ''
}));
vi.mock('$lib/i18n', () => ({
	isRTL: () => false,
	languages: [{ code: 'en', nativeName: 'English', englishName: 'English' }]
}));
const publicEnv = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock('$env/dynamic/public', () => ({ env: publicEnv }));
(globalThis as unknown as Record<string, boolean>).__SHOW_REGION_NAME_IN_NAV_BAR__ = true;

beforeEach(() => {
	for (const name of Object.keys(publicEnv)) delete publicEnv[name];
	Object.assign(publicEnv, POCKET_ENV);
	resetCurrentRegionForTesting();
	setCurrentRegion(SEATTLE);
});

test("the home link has the site's name, and the picker after it the region's", () => {
	publicEnv.PUBLIC_OBA_REGION_NAME = 'OneBusAway Wayfinder';
	render(Header);
	const home = screen.getByRole('link', { name: 'OneBusAway Wayfinder' });
	const picker = screen.getByRole('button', { name: /Seattle/ });
	expect(home).toHaveAttribute('href', '/');
	expect(home.compareDocumentPosition(picker)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test('is OneBusAway without a name for the site', () => {
	publicEnv.PUBLIC_OBA_REGION_NAME = '';
	render(Header);
	expect(screen.getByRole('link', { name: 'OneBusAway' })).toBeInTheDocument();
});
