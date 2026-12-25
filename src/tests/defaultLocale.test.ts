import { describe, expect, it } from 'vitest';

describe('test environment locale', () => {
	it('defaults to en-US on every operating system', () => {
		expect(new Intl.DateTimeFormat().resolvedOptions().locale).toBe('en-US');
	});

	it('still uses a locale that is passed in', () => {
		expect(new Intl.DateTimeFormat('de-DE').resolvedOptions().locale).toBe('de-DE');
	});
});
