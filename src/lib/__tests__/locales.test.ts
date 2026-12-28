import { describe, expect, test } from 'vitest';
import en from '../../locales/en.json';

interface Messages {
	[key: string]: string | Messages;
}

const locales = import.meta.glob<Messages>('../../locales/*.json', {
	eager: true,
	import: 'default'
});

function flatten(messages: Messages, prefix = ''): [string, string][] {
	return Object.entries(messages).flatMap(([key, value]) =>
		typeof value === 'string'
			? [[prefix + key, value] as [string, string]]
			: flatten(value, `${prefix}${key}.`)
	);
}

const placeholders = (message: string) =>
	[...new Set([...message.matchAll(/\{(\w+)[,}]/g)].map(([, name]) => name))].sort();

const english = flatten(en);

describe.each(Object.entries(locales))('%s', (_path, messages) => {
	const translated = new Map(flatten(messages));

	// What a language lacks falls back to English.
	test('has no messages that English lacks', () => {
		const known = new Set(english.map(([key]) => key));
		expect([...translated.keys()].filter((key) => !known.has(key))).toEqual([]);
	});

	test('fills in the same values as English', () => {
		const different = english
			.filter(([key]) => translated.has(key))
			.filter(([key, message]) => {
				const theirs = placeholders(translated.get(key) ?? '');
				return theirs.join() !== placeholders(message).join();
			})
			.map(([key]) => key);
		expect(different).toEqual([]);
	});
});
