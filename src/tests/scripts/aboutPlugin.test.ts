import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { aboutPlugin, renderAbout } from '../../../scripts/aboutPlugin';

/** What `virtual:about` holds with `ABOUT_MARKDOWN_FILE` set to `path`. */
function load(path: string) {
	const plugin = aboutPlugin(path) as unknown as {
		resolveId(id: string): string;
		load(id: string): string;
	};
	const context = {
		addWatchFile: vi.fn(),
		error: (message: string) => {
			throw new Error(message);
		}
	};
	return plugin.load.call(context, plugin.resolveId('virtual:about'));
}

test('is empty when no file is named', () => {
	expect(load('')).toBe(`export default '';`);
});

test('has the file as HTML', () => {
	const file = join(mkdtempSync(join(tmpdir(), 'about-')), 'about.md');
	writeFileSync(file, '## Hello');
	expect(load(file)).toBe('export default "<h2>Hello</h2>";');
});

test('fails the build when the file is missing', () => {
	expect(() => load('no-such-file.md')).toThrow(/ABOUT_MARKDOWN_FILE can't be read/);
});

test('opens links to other sites in a new tab, and no others', () => {
	expect(renderAbout('[a](https://example.com)')).toBe(
		'<p><a target="_blank" rel="noopener noreferrer" href="https://example.com">a</a></p>'
	);
	expect(renderAbout('[a](//example.com)')).toContain('target="_blank" rel="noopener noreferrer"');
	expect(renderAbout('[a](/stops/1)')).toBe('<p><a href="/stops/1">a</a></p>');
});

test("the text of OneBusAway's own site links to the project", () => {
	const html = renderAbout(readFileSync('about/onebusaway.md', 'utf8'));
	expect(html).toContain('href="https://github.com/OneBusAway/wayfinder"');
});
