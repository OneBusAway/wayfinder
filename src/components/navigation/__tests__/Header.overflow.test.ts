import { render, screen, fireEvent } from '@testing-library/svelte';
import { expect, test, describe, vi, beforeEach, afterEach } from 'vitest';
import Header from '../Header.svelte';

vi.mock('$app/environment', () => ({ browser: true }));

vi.mock('$env/static/public', () => ({
	PUBLIC_OBA_REGION_NAME: 'Test Region',
	PUBLIC_OBA_LOGO_URL: '/test-logo.png',
	PUBLIC_NAV_BAR_LINKS:
		'{"header.home": "/", "header.about": "/about", "header.contact": "/contact", "header.fares_and_tolls": "/fares"}'
}));

(globalThis as unknown as Record<string, boolean>).__SHOW_REGION_NAME_IN_NAV_BAR__ = false;

vi.mock('$lib/ThemeSwitch/ThemeSwitcher.svelte', () => ({ default: () => '' }));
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

// jsdom does no layout, so give each measured element a fixed size:
// logo 100px, language switcher 200px, every nav link 80px (+2 border), nav bar
// as wide as `navWidth`. The Header derives everything else from these.
const LOGO_WIDTH = 100;
const SWITCHER_WIDTH = 200;
let navWidth = 500;
let resizeCallbacks: (() => void)[] = [];

function mockLayout(): void {
	vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
		this: HTMLElement
	) {
		if (this.tagName === 'IMG') return LOGO_WIDTH;
		if (this.classList.contains('flex-shrink-0') && !this.querySelector('img'))
			return SWITCHER_WIDTH;
		if (this.parentElement === document.body) return 80;
		return 0;
	});
	vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
		this: HTMLElement
	) {
		return this.tagName === 'NAV' || this.tagName === 'HEADER' ? navWidth : 0;
	});
}

// jsdom never loads the image, so fire its load event to let the Header
// measure the logo and run its shrink and grow-back logic.
async function renderWithLoadedLogo(): Promise<void> {
	render(Header);
	await fireEvent.load(screen.getByRole('presentation'));
}

function visibleNavLinks(): string[] {
	return ['Home', 'About', 'Contact', 'Fares & Tolls'].filter((name) =>
		screen.queryByRole('link', { name })
	);
}

describe('Header overflow with the language switcher', () => {
	beforeEach(() => {
		navWidth = 500;
		resizeCallbacks = [];
		globalThis.ResizeObserver = vi.fn().mockImplementation((cb: ResizeObserverCallback) => {
			resizeCallbacks.push(() => cb([], {} as ResizeObserver));
			return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };
		}) as unknown as typeof ResizeObserver;
		mockLayout();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	test('keeps the language switcher out of the link space after the logo shrinks', async () => {
		await renderWithLoadedLogo();

		// 500px nav: after the logo shrinks, 140px is left for links. The first
		// link needs 140px with the overflow button, so only it fits.
		expect(visibleNavLinks()).toEqual(['Home']);
	});

	test('keeps the language switcher out of the link space after the logo grows back', async () => {
		await renderWithLoadedLogo();
		expect(visibleNavLinks()).toEqual(['Home']);

		// Widen the nav so the logo grows back. 336px is left for links, which
		// fits three links plus the overflow button, not all four.
		navWidth = 700;
		resizeCallbacks.forEach((cb) => cb());
		await Promise.resolve();

		expect(visibleNavLinks()).toEqual(['Home', 'About', 'Contact']);
	});
});
