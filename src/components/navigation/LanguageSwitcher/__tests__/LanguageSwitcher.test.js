/* eslint-disable no-restricted-syntax */
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { expect, test, describe, vi, beforeEach, afterEach } from 'vitest';
import { PHONE_QUERY } from '$lib/viewport';
import LanguageSwitcher from '../LanguageSwitcher.svelte';
import { __setTranslatorMode } from 'svelte-i18n';
import { stubLayoutBox } from '../../../../tests/helpers/test-utils';

// Mock languages array - must be defined inline in mock factory
vi.mock('$lib/i18n', () => ({
	isRTL: vi.fn(() => false),
	languages: [
		{ code: 'en', nativeName: 'English', englishName: 'English' },
		{ code: 'es', nativeName: 'Español', englishName: 'Spanish' },
		{ code: 'ar', nativeName: 'العربية', englishName: 'Arabic' },
		{ code: 'pl', nativeName: 'Polski', englishName: 'Polish' },
		{ code: 'zh-CN', nativeName: '简体中文', englishName: 'Chinese (Simplified)' },
		{ code: 'zh-TW', nativeName: '繁體中文', englishName: 'Chinese (Traditional)' }
	]
}));

// Mock svelte-i18n locale store - use a factory function that returns a new object each time
let currentLocale = 'en';
const localeSubscribers = [];

vi.mock('svelte-i18n', () => {
	let translatorMode = 'normal';
	const tSubscribers = [];

	const normalT = (key, options) => {
		if (key === 'language_switcher.select_language') {
			return `Select language: ${options?.values?.language || ''}`;
		}
		if (key === 'language_switcher.available_languages') {
			return 'Available languages';
		}
		return key;
	};

	const getTranslator = () => {
		if (translatorMode === 'non-function') return null;
		if (translatorMode === 'throws') {
			return () => {
				throw new Error('Translator error');
			};
		}
		if (translatorMode === 'returns-key') return (key) => key;
		return normalT;
	};

	const mockLocale = {
		subscribe: vi.fn((fn) => {
			fn(currentLocale);
			localeSubscribers.push(fn);
			return { unsubscribe: () => {} };
		}),
		set: vi.fn((newLocale) => {
			currentLocale = newLocale;
			localeSubscribers.forEach((fn) => fn(newLocale));
		})
	};

	const mockTStore = {
		subscribe: vi.fn((fn) => {
			tSubscribers.push(fn);
			fn(getTranslator());
			return () => {
				const index = tSubscribers.indexOf(fn);
				if (index !== -1) tSubscribers.splice(index, 1);
			};
		})
	};

	return {
		locale: mockLocale,
		t: mockTStore,
		__setTranslatorMode: (mode) => {
			translatorMode = mode;
			const translator = getTranslator();
			tSubscribers.forEach((fn) => fn(translator));
		}
	};
});

// Get reference to mock locale for test access
let mockLocale;

// Mock environment
vi.mock('$app/environment', () => ({
	browser: true
}));

// Mock environment variable - default to enabled
let mockEnvValue = { PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true' };

vi.mock('$env/dynamic/public', () => ({
	get env() {
		return mockEnvValue;
	}
}));

function stubViewport({ isPhone }) {
	vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
		matches: isPhone && query === PHONE_QUERY,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn()
	}));
}

describe('LanguageSwitcher', () => {
	beforeEach(async () => {
		// Get reference to the mocked locale
		const svelteI18n = await import('svelte-i18n');
		mockLocale = svelteI18n.locale;

		currentLocale = 'en';
		localeSubscribers.length = 0;
		__setTranslatorMode('normal');
		mockEnvValue = {
			PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
			PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT: undefined,
			PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT: undefined
		};
		vi.clearAllMocks();
		stubViewport({ isPhone: false });
		localStorage.clear();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	function renderLanguageSwitcher() {
		const result = render(LanguageSwitcher);
		const button = screen.getByRole('button', { name: /select language/i });
		stubLayoutBox(button);
		return { ...result, button };
	}

	async function openLanguageSwitcher(user, button) {
		await user.click(button);
		return screen.findByRole('listbox', { name: 'Available languages' });
	}

	describe('Rendering', () => {
		test('does not render when PUBLIC_LANGUAGE_SWITCHER_ENABLED is false', () => {
			mockEnvValue = { PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'false' };
			const { container } = render(LanguageSwitcher);
			const button = container.querySelector('button');
			expect(button).toBeNull();
		});
	});

	describe('On a phone', () => {
		beforeEach(() => stubViewport({ isPhone: true }));

		test('lists the languages in a sheet that can be closed', async () => {
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();
			await openLanguageSwitcher(user, button);

			expect(screen.getByRole('dialog', { name: 'Available languages' })).toBeInTheDocument();
			await waitFor(() => expect(screen.getByRole('option', { selected: true })).toHaveFocus());

			await user.click(screen.getByRole('button', { name: 'sheet.close' }));
			await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		});

		test('changes the language and closes', async () => {
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();
			await openLanguageSwitcher(user, button);

			await user.click(screen.getByRole('option', { name: 'Español (Spanish)' }));
			expect(mockLocale.set).toHaveBeenCalledWith('es');
			await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
		});
	});

	describe('Dropdown Menu', () => {
		test('opens dropdown when button is clicked', async () => {
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			expect(button).toHaveAttribute('aria-haspopup', 'listbox');

			const listbox = await openLanguageSwitcher(user, button);
			expect(button).toHaveAttribute('aria-controls', listbox.id);

			// Default menu format is "native-english"
			// English has same native/english name, so shows just "English"
			expect(await screen.findByRole('option', { name: 'English' })).toBeInTheDocument();
			// Español has different names, so shows "Español (Spanish)"
			expect(await screen.findByRole('option', { name: 'Español (Spanish)' })).toBeInTheDocument();
		});

		test('closes dropdown when clicking outside', async () => {
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			// jsdom lays every element out as a 0x0 box at the origin, and Bits UI only
			// dismisses when the pointer lands outside the content's rect, so click off-origin
			await user.pointer({
				coords: { clientX: 1, clientY: 1 },
				keys: '[MouseLeft]',
				target: document.body
			});

			await waitFor(() => {
				expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
			});
		});

		test('highlights current language in dropdown', async () => {
			currentLocale = 'es';
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			// Spanish has different native/english names, so shows "Español (Spanish)"
			const currentLanguageOption = await screen.findByRole('option', {
				name: 'Español (Spanish)'
			});
			expect(currentLanguageOption).toHaveAttribute('aria-selected', 'true');
			await waitFor(() => expect(currentLanguageOption).toHaveFocus());
		});

		test('uses menu format from environment variable', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT: 'english'
			};
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			// Check that dropdown shows English names (not native-english format)
			expect(await screen.findByRole('option', { name: 'English' })).toBeInTheDocument();
			expect(await screen.findByRole('option', { name: 'Spanish' })).toBeInTheDocument();
			// Should not have the default native-english format (English shows as just "English" when names match)
			expect(screen.queryByRole('option', { name: 'English (English)' })).not.toBeInTheDocument();
		});

		test('uses button format from environment variable', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT: 'code'
			};
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// Button should show "EN" when format is "code"
			const buttonText = button.textContent;
			expect(buttonText).toContain('EN');
		});
	});

	describe('Button Format Options', () => {
		test('displays native name when button format is "native"', () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT: 'native'
			};
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			expect(button.textContent).toContain('English');
		});

		test('displays english name when button format is "english"', () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT: 'english'
			};
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			expect(button.textContent).toContain('English');
		});

		test('displays native-english format when button format is "native-english"', () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT: 'native-english'
			};
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// English has same native/english name, so shows just "English"
			expect(button.textContent).toContain('English');
			expect(button.textContent).not.toContain('English (English)');
		});

		test('displays english-native format when button format is "english-native"', () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT: 'english-native'
			};
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// English has same native/english name, so shows just "English"
			expect(button.textContent).toContain('English');
			expect(button.textContent).not.toContain('English (English)');
		});

		test('displays code when button format is "code"', () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT: 'code'
			};
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			expect(button.textContent).toContain('EN');
		});

		test('defaults to native format when button format is not set', () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true'
			};
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			expect(button.textContent).toContain('English');
			expect(button.textContent).not.toContain('(English)');
		});

		test('falls back to native-english format when button format is invalid', () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT: 'invalid-format'
			};
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// Should fallback to native-english format, but English has same names so shows just "English"
			expect(button.textContent).toContain('English');
			expect(button.textContent).not.toContain('English (English)');
		});
	});

	describe('Menu Format Options', () => {
		test('displays native name when menu format is "native"', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT: 'native'
			};
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			expect(await screen.findByRole('option', { name: 'English' })).toBeInTheDocument();
			expect(await screen.findByRole('option', { name: 'Español' })).toBeInTheDocument();
			expect(screen.queryByRole('option', { name: /\(English\)/ })).not.toBeInTheDocument();
		});

		test('displays english name when menu format is "english"', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT: 'english'
			};
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			expect(await screen.findByRole('option', { name: 'English' })).toBeInTheDocument();
			expect(await screen.findByRole('option', { name: 'Spanish' })).toBeInTheDocument();
			expect(screen.queryByRole('option', { name: /Español/ })).not.toBeInTheDocument();
		});

		test('displays native-english format when menu format is "native-english"', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT: 'native-english'
			};
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			// English has same native/english name, so shows just "English"
			expect(await screen.findByRole('option', { name: 'English' })).toBeInTheDocument();
			// Español has different names, so shows "Español (Spanish)"
			expect(await screen.findByRole('option', { name: 'Español (Spanish)' })).toBeInTheDocument();
		});

		test('displays english-native format when menu format is "english-native"', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT: 'english-native'
			};
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			// English has same native/english name, so shows just "English"
			expect(await screen.findByRole('option', { name: 'English' })).toBeInTheDocument();
			// Spanish has different names, so shows "Spanish (Español)"
			expect(await screen.findByRole('option', { name: 'Spanish (Español)' })).toBeInTheDocument();
			expect(screen.queryByRole('option', { name: 'English (English)' })).not.toBeInTheDocument();
		});

		test('displays code when menu format is "code"', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT: 'code'
			};
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			expect(await screen.findByRole('option', { name: 'EN' })).toBeInTheDocument();
			expect(await screen.findByRole('option', { name: 'ES' })).toBeInTheDocument();
		});

		test('defaults to native-english format when menu format is not set', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true'
			};
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			// English has same native/english name, so shows just "English"
			expect(await screen.findByRole('option', { name: 'English' })).toBeInTheDocument();
			// Español has different names, so shows "Español (Spanish)"
			expect(await screen.findByRole('option', { name: 'Español (Spanish)' })).toBeInTheDocument();
		});

		test('falls back to native-english format when menu format is invalid', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT: 'invalid-format'
			};
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			// Should fallback to native-english format, but English has same names so shows just "English"
			expect(await screen.findByRole('option', { name: 'English' })).toBeInTheDocument();
			// Español has different names, so shows "Español (Spanish)"
			expect(await screen.findByRole('option', { name: 'Español (Spanish)' })).toBeInTheDocument();
		});
	});

	describe('Format Combinations', () => {
		test('button and menu can have different formats simultaneously', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_BUTTON_FORMAT: 'code',
				PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT: 'native'
			};
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			// Button should show code
			expect(button.textContent).toContain('EN');

			// Menu should show native names
			await openLanguageSwitcher(user, button);
			expect(await screen.findByRole('option', { name: 'English' })).toBeInTheDocument();
			expect(await screen.findByRole('option', { name: 'Español' })).toBeInTheDocument();
			expect(screen.queryByRole('option', { name: 'EN' })).not.toBeInTheDocument();
		});

		test('shows combined format for languages with different native and english names', async () => {
			mockEnvValue = {
				PUBLIC_LANGUAGE_SWITCHER_ENABLED: 'true',
				PUBLIC_LANGUAGE_SWITCHER_MENU_FORMAT: 'native-english'
			};
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			// Spanish has different names, so should show "Español (Spanish)"
			expect(await screen.findByRole('option', { name: 'Español (Spanish)' })).toBeInTheDocument();
			// Arabic has different names, so should show "العربية (Arabic)"
			expect(await screen.findByRole('option', { name: 'العربية (Arabic)' })).toBeInTheDocument();
		});
	});

	describe('Language Selection', () => {
		test('updates locale when language is selected', async () => {
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			const spanishOption = await screen.findByRole('option', { name: 'Español (Spanish)' });
			await user.click(spanishOption);

			expect(mockLocale.set).toHaveBeenCalledWith('es');
		});

		test('saves selected language to localStorage', async () => {
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			const spanishOption = await screen.findByRole('option', { name: 'Español (Spanish)' });
			await user.click(spanishOption);

			expect(localStorage.setItem).toHaveBeenCalledWith('locale', 'es');
		});

		test('handles localStorage.setItem failure gracefully', async () => {
			const originalSetItem = localStorage.setItem;
			localStorage.setItem = vi.fn(() => {
				throw new Error('QuotaExceededError');
			});
			const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			const spanishOption = await screen.findByRole('option', { name: 'Español (Spanish)' });
			await user.click(spanishOption);

			// Should still update locale even if localStorage fails
			expect(mockLocale.set).toHaveBeenCalledWith('es');
			expect(consoleWarnSpy).toHaveBeenCalledWith(
				'Unable to save language preference to localStorage:',
				'QuotaExceededError'
			);

			localStorage.setItem = originalSetItem;
			consoleWarnSpy.mockRestore();
		});

		test('closes dropdown after language selection', async () => {
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			const spanishOption = await screen.findByRole('option', { name: 'Español (Spanish)' });
			await user.click(spanishOption);

			await waitFor(() => {
				expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
			});
		});
	});

	describe('Accessibility', () => {
		test('button has aria-expanded attribute that updates on click', async () => {
			const user = userEvent.setup();
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			expect(button).toHaveAttribute('aria-expanded', 'false');

			await user.click(button);
			expect(button).toHaveAttribute('aria-expanded', 'true');
		});

		test('button aria-label includes current language', () => {
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language: english/i });
			expect(button).toBeInTheDocument();
		});

		test('dropdown has an accessible label', async () => {
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			const listbox = await openLanguageSwitcher(user, button);
			expect(listbox).toHaveAccessibleName('Available languages');
		});

		test('current language option has aria-selected', async () => {
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			// Current language (English) should be marked selected
			expect(
				await screen.findByRole('option', { name: 'English', selected: true })
			).toBeInTheDocument();

			// Spanish should not be marked selected
			const spanishOption = await screen.findByRole('option', { name: 'Español (Spanish)' });
			expect(spanishOption).not.toHaveAttribute('aria-selected');
		});
		test('marks the base language as selected for regional variants like en-IN', async () => {
			currentLocale = 'en-IN';
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			expect(
				await screen.findByRole('option', { name: 'English', selected: true })
			).toHaveAttribute('aria-selected', 'true');

			const spanishOption = await screen.findByRole('option', { name: 'Español (Spanish)' });
			expect(spanishOption).not.toHaveAttribute('aria-selected');
		});

		test('keeps exact variant matches for zh-CN and zh-TW', async () => {
			currentLocale = 'zh-CN';
			const user = userEvent.setup();
			const { button } = renderLanguageSwitcher();

			await openLanguageSwitcher(user, button);

			expect(
				await screen.findByRole('option', {
					name: '简体中文 (Chinese (Simplified))',
					selected: true
				})
			).toHaveAttribute('aria-selected', 'true');

			const traditionalChinese = await screen.findByRole('option', {
				name: '繁體中文 (Chinese (Traditional))'
			});
			expect(traditionalChinese).not.toHaveAttribute('aria-selected');
		});
	});

	describe('Locale Subscription', () => {
		test('updates displayed language when locale changes', async () => {
			render(LanguageSwitcher);

			// Initially shows English
			expect(
				screen.queryByRole('button', { name: 'Select language: English' })
			).toBeInTheDocument();

			// Simulate locale change
			mockLocale.set('es');

			expect(
				await screen.findByRole('button', { name: 'Select language: Español' })
			).toBeInTheDocument();
		});
	});

	describe('safeTranslate fallbacks', () => {
		test('returns the raw key when $t resolves to a non-function', () => {
			__setTranslatorMode('non-function');
			render(LanguageSwitcher);

			const button = screen.getByRole('button');
			// safeTranslate returns the key itself when the translator is not callable
			expect(button).toHaveAttribute('aria-label', 'language_switcher.select_language');
		});

		test('returns the raw key and logs a warning when $t throws', async () => {
			const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
			__setTranslatorMode('throws');

			const user = userEvent.setup();
			render(LanguageSwitcher);

			const button = screen.getByRole('button');
			expect(button).toHaveAttribute('aria-label', 'language_switcher.select_language');
			stubLayoutBox(button);

			await user.click(button);
			expect(
				await screen.findByRole('listbox', { name: 'language_switcher.available_languages' })
			).toBeInTheDocument();

			expect(consoleWarnSpy).toHaveBeenCalledWith(
				expect.stringContaining('[i18n fallback]'),
				'Translator error'
			);
			consoleWarnSpy.mockRestore();
		});

		test('returns the raw key when the translator returns the key unchanged', () => {
			__setTranslatorMode('returns-key');
			render(LanguageSwitcher);

			const button = screen.getByRole('button');
			// Translator passes the key through, so the aria-label is the raw key
			expect(button).toHaveAttribute('aria-label', 'language_switcher.select_language');
		});
	});

	describe('Locale Variant Handling', () => {
		test('handles locale variants like en-US by extracting base code', () => {
			currentLocale = 'en-US';
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// Should show "English" (base code 'en')
			expect(button.textContent).toContain('English');
		});

		test('handles locale variants like es-ES by extracting base code', () => {
			currentLocale = 'es-ES';
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// Should show "Español" (base code 'es')
			expect(button.textContent).toContain('Español');
		});

		test('handles exact locale match for zh-CN', () => {
			currentLocale = 'zh-CN';
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// Should show Chinese Simplified name
			expect(button.textContent).toContain('简体中文');
		});

		test('handles exact locale match for zh-TW', () => {
			currentLocale = 'zh-TW';
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// Should show Chinese Traditional name
			expect(button.textContent).toContain('繁體中文');
		});

		test('falls back to EN for unknown locale variants', () => {
			currentLocale = 'xx-XX';
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// Should fallback to 'EN'
			expect(button.textContent).toContain('EN');
		});

		test('handles empty locale code by normalizing to fallback', () => {
			currentLocale = '';
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// Component normalizes empty string to 'en' (fallback locale), so shows "English"
			// This is expected behavior: English is the fallback locale, so empty/null should default to it
			expect(button.textContent).toContain('English');
		});

		test('handles null locale code by normalizing to fallback', () => {
			currentLocale = null;
			render(LanguageSwitcher);

			const button = screen.getByRole('button', { name: /select language/i });
			// Component normalizes null to 'en' (fallback locale), so shows "English"
			// This is expected behavior: English is the fallback locale, so empty/null should default to it
			expect(button.textContent).toContain('English');
		});
	});
});
