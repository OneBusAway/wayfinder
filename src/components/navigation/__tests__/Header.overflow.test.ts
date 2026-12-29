import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { expect, test, describe, vi, beforeEach, afterEach } from 'vitest';
import Header from '../Header.svelte';

vi.mock('$app/environment', () => ({ browser: true }));

vi.mock('$env/static/public', () => ({
	PUBLIC_OBA_LOGO_URL: '/test-logo.png',
	PUBLIC_NAV_BAR_LINKS:
		'{"header.home": "/", "header.about": "/about", "header.contact": "/contact", "header.fares_and_tolls": "/fares"}'
}));

(globalThis as unknown as Record<string, boolean>).__SHOW_REGION_NAME_IN_NAV_BAR__ = false;

vi.mock('../OverflowMenu.svelte', () => ({ default: () => '' }));
vi.mock('$lib/i18n', () => ({
	languages: [{ code: 'en', nativeName: 'English', englishName: 'English' }]
}));
vi.mock('../LanguageSwitcher/LanguageSwitcher.svelte', () => ({ default: () => '' }));
vi.mock('$env/dynamic/public', () => ({
	env: { PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true' }
}));

const messages: Record<string, string> = {
	'header.home': 'Home',
	'header.about': 'About',
	'header.contact': 'Contact',
	'header.fares_and_tolls': 'Fares & Tolls'
};

type Translate = (key: string, options?: { default?: string }) => string;

vi.mock('svelte-i18n', () => ({
	locale: {
		subscribe: (fn: (locale: string) => void) => {
			fn('en');
			return () => undefined;
		},
		set: () => undefined
	},
	t: {
		subscribe: (fn: (translate: Translate) => void) => {
			fn((key: string, options?: { default?: string }) => messages[key] ?? options?.default ?? key);
			return () => undefined;
		}
	}
}));

// jsdom does no layout, so say how wide things are. Each link is 80px, with 4px
// between them, and the overflow button takes 44px.
let isPhone = false;
let linksWidth = 400;

function mockLayout(): void {
	vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(80);
	vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => linksWidth);
	vi.spyOn(window, 'matchMedia').mockImplementation(
		() =>
			({
				matches: isPhone,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn()
			}) as unknown as MediaQueryList
	);
}

async function visibleNavLinks(): Promise<string[]> {
	render(Header);
	await tick();
	return screen
		.queryAllByRole('link')
		.map((link) => link.textContent?.trim() ?? '')
		.filter((name) => Object.values(messages).includes(name));
}

describe('Header overflow', () => {
	beforeEach(() => {
		isPhone = false;
		mockLayout();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	test('shows every link when they just fit', async () => {
		linksWidth = 4 * 80 + 3 * 4;
		expect(await visibleNavLinks()).toEqual(['Home', 'About', 'Contact', 'Fares & Tolls']);
	});

	test('leaves room for the overflow button when they do not', async () => {
		linksWidth = 4 * 80 + 3 * 4 - 1;
		expect(await visibleNavLinks()).toEqual(['Home', 'About', 'Contact']);

		document.body.innerHTML = '';
		linksWidth = 3 * 80 + 3 * 4 + 44 - 1;
		expect(await visibleNavLinks()).toEqual(['Home', 'About']);
	});

	test('puts every link in the menu when there is no room for one', async () => {
		linksWidth = 100;
		expect(await visibleNavLinks()).toEqual([]);
	});

	test('on a phone, shows all of the links or none', async () => {
		isPhone = true;
		linksWidth = 300;
		expect(await visibleNavLinks()).toEqual([]);

		document.body.innerHTML = '';
		linksWidth = 340;
		expect(await visibleNavLinks()).toHaveLength(4);
	});
});
