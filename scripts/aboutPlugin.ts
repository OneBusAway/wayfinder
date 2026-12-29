import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Marked, Renderer } from 'marked';
import type { Plugin } from 'vite';

const MODULE_ID = 'virtual:about';
const RESOLVED_ID = `\0${MODULE_ID}`;

const markdown = new Marked({
	renderer: {
		// The rider's place on the map would be lost if these opened over it.
		link(token) {
			const link = Renderer.prototype.link.call(this, token);
			return /^https?:/i.test(token.href)
				? link.replace(/^<a /, '<a target="_blank" rel="noopener noreferrer" ')
				: link;
		}
	}
});

/** Markdown as HTML. Its own HTML is kept: only whoever builds the site writes it. */
export function renderAbout(source: string): string {
	return (markdown.parse(source, { async: false }) as string).trim();
}

/**
 * Provides `virtual:about`: the Markdown file at `path` (`ABOUT_MARKDOWN_FILE`) as
 * HTML, or an empty string without one. A file that can't be read fails the build.
 */
export function aboutPlugin(path?: string): Plugin {
	let file: string | null = null;
	return {
		name: 'wayfinder-about',
		configResolved({ root }) {
			file = path?.trim() ? resolve(root, path.trim()) : null;
		},
		resolveId(id) {
			return id === MODULE_ID ? RESOLVED_ID : undefined;
		},
		load(id) {
			if (id !== RESOLVED_ID) return;
			if (!file) return `export default '';`;
			this.addWatchFile(file);
			let source: string;
			try {
				source = readFileSync(file, 'utf8');
			} catch (error) {
				this.error(`ABOUT_MARKDOWN_FILE can't be read: ${(error as Error).message}`);
			}
			return `export default ${JSON.stringify(renderAbout(source))};`;
		}
	};
}
