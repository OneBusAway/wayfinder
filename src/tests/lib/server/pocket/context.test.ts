import { describe, expect, it } from 'vitest';
import { contextLanguages, requestedLanguages, runWithRegion } from '$lib/server/pocket/context';

describe('requestedLanguages', () => {
	it.each([
		['es-MX,es;q=0.9,en;q=0.8', ['es-MX', 'es', 'en']],
		['en;q=0.2, fr;q=0.7', ['fr', 'en']],
		['vi', ['vi', 'en']],
		['de;q=0,*;q=0.5', ['en']],
		['not a language,;;;q=x', ['en']],
		[null, ['en']]
	])('reads %s', (header, languages) => {
		expect(requestedLanguages(header)).toEqual(languages);
	});
});

it("gives code within a request the rider's languages, and English outside one", () => {
	expect(runWithRegion(null, contextLanguages, ['so', 'en'])).toEqual(['so', 'en']);
	expect(contextLanguages()).toEqual(['en']);
});
