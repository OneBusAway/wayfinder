import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	kit: {
		// https://svelte.dev/docs/kit/adapter-node
		// The browser tests build elsewhere, so as not to replace a build in use.
		adapter: adapter({ out: process.env.BUILD_DIR || 'build' }),
		files: {
			assets: 'src/static'
		},
		alias: {
			$components: './src/components',
			$config: './src/config',
			$images: './src/assets/images',
			$lib: './src/lib',
			$src: './src',
			$stores: './src/stores'
		}
	},
	preprocess: vitePreprocess()
};

export default config;
