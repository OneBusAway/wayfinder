import { sveltekit } from '@sveltejs/kit/vite';
import { svelteTesting } from '@testing-library/svelte/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import dotenv from 'dotenv';
import { aboutPlugin } from './scripts/aboutPlugin';

export default defineConfig(({ mode }) => {
	// Before dotenv, whose values from .env would win over the mode's own file.
	const { ABOUT_MARKDOWN_FILE } = loadEnv(mode, process.cwd(), 'ABOUT_');
	dotenv.config();

	return {
		plugins: [tailwindcss(), sveltekit(), aboutPlugin(ABOUT_MARKDOWN_FILE), svelteTesting()],
		define: {
			__SHOW_REGION_NAME_IN_NAV_BAR__: JSON.stringify(
				process.env.SHOW_REGION_NAME_IN_NAV_BAR !== 'false'
			),
			__OBA_LOGO_URL_DARK__: JSON.stringify(process.env.OBA_LOGO_URL_DARK || '')
		},
		test: {
			include: ['src/**/*.{test,spec}.{js,ts}'],
			coverage: {
				provider: 'v8',
				reportsDirectory: './coverage',
				reporter: ['html', 'lcov', 'text'],
				all: true,
				exclude: [
					'**/tests',
					'.svelte-kit',
					'build',
					'coverage',
					'node_modules',
					'**/*.d.ts',
					'**/vendor/**'
				],
				thresholds: {
					global: {
						branches: 70,
						functions: 70,
						lines: 70,
						statements: 70
					}
				}
			},
			environment: 'jsdom',
			env: {
				TZ: 'UTC',
				LC_ALL: 'en_US.UTF-8'
			},
			setupFiles: ['./vitest-setup.js'],
			globals: true
		}
	};
});
