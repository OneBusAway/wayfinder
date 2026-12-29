import { defineConfig, devices } from '@playwright/test';
import { APP_ENV, APP_URL, UPSTREAM_PORT } from './e2e/env';

export default defineConfig({
	testDir: './e2e',
	timeout: 45_000,
	expect: { timeout: 15_000 },
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	// Each page draws its map in software, which takes a few cores.
	workers: process.env.CI ? 2 : 4,
	reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
	use: {
		...devices['Desktop Chrome'],
		baseURL: APP_URL,
		locale: 'en-US',
		timezoneId: 'America/Los_Angeles',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
		// The same WebGL everywhere, with or without a graphics card.
		launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }
	},
	webServer: [
		{
			command: 'node e2e/upstream.ts',
			url: `http://localhost:${UPSTREAM_PORT}/health`,
			reuseExistingServer: !process.env.CI
		},
		{
			command: 'npm run build && node build-e2e/index.js',
			url: `${APP_URL}/api/manifest`,
			env: APP_ENV,
			// To skip the build while writing tests, leave one of these running.
			reuseExistingServer: !process.env.CI,
			timeout: 180_000
		}
	]
});
