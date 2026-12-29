import { readable } from 'svelte/store';
import en from '../../locales/en.json';

interface Messages {
	[key: string]: string | Messages;
}

/** What `$t` answers in English, so a test can read what a rider would. */
export function translate(key: string, options?: { values?: Record<string, unknown> }): string {
	const message = key
		.split('.')
		.reduce<
			string | Messages | undefined
		>((node, part) => (typeof node === 'object' ? node[part] : undefined), en as Messages);
	if (typeof message !== 'string') return key;
	return message.replace(/\{(\w+)\}/g, (_, name) => String(options?.values?.[name] ?? ''));
}

/** Stands in for svelte-i18n: `vi.mock('svelte-i18n', async () => (await import(...)).englishI18n)` */
export const englishI18n = {
	isLoading: readable(false),
	locale: readable('en'),
	t: readable(translate)
};
