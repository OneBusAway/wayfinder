import '@testing-library/jest-dom/vitest';
import 'temporal-polyfill/global';
import { vi } from 'vitest';

// Default to en-US when no locale is given. LC_ALL in vite.config.js does this on Linux and
// macOS, but Node on Windows ignores it and uses the system locale.
const SystemDateTimeFormat = Intl.DateTimeFormat;
Intl.DateTimeFormat = class extends SystemDateTimeFormat {
	constructor(locales = 'en-US', options) {
		super(locales, options);
	}
};

// Mock ResizeObserver
global.ResizeObserver = vi.fn(() => ({
	observe: vi.fn(),
	unobserve: vi.fn(),
	disconnect: vi.fn()
}));

// Mock IntersectionObserver
global.IntersectionObserver = vi.fn(() => ({
	observe: vi.fn(),
	unobserve: vi.fn(),
	disconnect: vi.fn()
}));

// Mock the Web Animations API. jsdom does not implement `Element.animate()`,
// but Svelte 5's `transition:` directives (e.g. the `slide` transition used
// by SurveyBanner.svelte) call it directly to drive the intro/outro
// lifecycle. This fakes just enough of the returned Animation's surface —
// `onfinish`, `cancel()`, `effect`, `currentTime` — for that lifecycle to
// run: assigning `onfinish` schedules it to fire on the next microtask, the
// same way a real (near-instant, zero/short-duration) animation would, so
// the transition's introstart/introend callbacks still complete.
Element.prototype.animate = function () {
	const animation = {
		cancel: vi.fn(),
		effect: null,
		currentTime: 0,
		startTime: 0,
		playbackRate: 1,
		playState: 'finished',
		finished: Promise.resolve(),
		onfinish: null
	};
	queueMicrotask(() => animation.onfinish?.());
	return animation;
};

// Mock dynamic environment variables (fallback for tests that don't provide their own mock).
// Test files that need to mutate env values should declare their own vi.mock with a getter pattern.
vi.mock('$env/dynamic/public', () => ({
	env: {
		PUBLIC_OBA_SERVER_URL: 'https://api.test.com',
		PUBLIC_OBA_REGION_NAME: 'Test Region',
		PUBLIC_OBA_REGION_CENTER_LAT: '47.6',
		PUBLIC_OBA_REGION_CENTER_LNG: '-122.3',
		PUBLIC_ANALYTICS_PROVIDER: 'none',
		PUBLIC_ANALYTICS_DOMAIN: '',
		PUBLIC_ANALYTICS_API_HOST: '',
		PUBLIC_ANALYTICS_WEBSITE_ID: '',
		PUBLIC_ARCGIS_API_KEY: '',
		PUBLIC_ARCGIS_CUSTOM_BASEMAP_URL: '',
		PUBLIC_ARCGIS_CUSTOM_BASEMAP_DARK_URL: '',
		PUBLIC_ARCGIS_CUSTOM_BASEMAP_MODE: ''
	}
}));

vi.mock('$env/static/private', () => ({
	PRIVATE_OBA_API_KEY: 'test-api-key'
}));

// Mock environment variables
vi.mock('$env/static/public', () => ({
	PUBLIC_OBA_REGION_NAME: 'Test Region',
	PUBLIC_OBA_LOGO_URL: '/test-logo.png',
	PUBLIC_OBA_SERVER_URL: 'https://api.test.com',
	PUBLIC_OBA_MAP_PROVIDER: 'osm',
	PUBLIC_NAV_BAR_LINKS: '{"Home": "/", "About": "/about"}',
	PUBLIC_DISTANCE_UNIT: '' // Empty = auto-detect from browser
}));

// Mock svelte-i18n
vi.mock('svelte-i18n', () => ({
	t: {
		subscribe: vi.fn((fn) => {
			fn((key) => key); // Return a function that returns the key
			return () => {};
		})
	},
	_: vi.fn((key) => key),
	addMessages: vi.fn(),
	init: vi.fn(),
	getLocaleFromNavigator: vi.fn(() => 'en'),
	locale: {
		subscribe: vi.fn((fn) => {
			fn('en');
			return () => {};
		})
	}
}));

// Mock i18n.js file
vi.mock('$lib/i18n', () => ({
	isRTL: vi.fn(() => false)
}));

// Mock SvelteKit app stores
vi.mock('$app/stores', () => ({
	page: {
		subscribe: vi.fn((fn) => {
			fn({
				url: new URL('https://example.com/stops/1_75403'),
				params: { stopID: '1_75403' },
				route: { id: '/stops/[stopID]' },
				data: {}
			});
			return vi.fn();
		})
	},
	navigating: {
		subscribe: vi.fn((fn) => {
			fn(null);
			return vi.fn();
		})
	},
	updated: {
		subscribe: vi.fn((fn) => {
			fn(false);
			return vi.fn();
		})
	}
}));

// Mock geolocation and navigator.language
global.navigator = {
	...global.navigator,
	language: 'en-US', // Default to en-US for tests (imperial units)
	geolocation: {
		getCurrentPosition: vi.fn(),
		watchPosition: vi.fn(),
		clearWatch: vi.fn()
	}
};

// Mock console methods to reduce noise in tests
global.console = {
	...global.console,
	warn: vi.fn(),
	error: vi.fn()
};

// Mock window.matchMedia
Object.defineProperty(window, 'matchMedia', {
	writable: true,
	// Passed to vi.fn, so that vi.restoreAllMocks() keeps it.
	value: vi.fn((query) => ({
		matches: false,
		media: query,
		onchange: null,
		addListener: vi.fn(),
		removeListener: vi.fn(),
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
		dispatchEvent: vi.fn()
	}))
});

// Mock scrollTo
global.scrollTo = vi.fn();

// Mock SvelteKit environment
vi.mock('$app/environment', () => ({
	browser: false,
	dev: false,
	building: false,
	version: '1.0.0'
}));

// Mock localStorage
global.localStorage = {
	getItem: vi.fn(),
	setItem: vi.fn(),
	removeItem: vi.fn(),
	clear: vi.fn()
};

// keybinding action is no longer mocked - let it run normally for testing

// Mock build-time defined globals
globalThis.__OBA_LOGO_URL_DARK__ = '';
