import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAdapter } from '$lib/Insights/createAdapter.js';
import { NoopAdapter } from '$lib/Insights/adapters/NoopAdapter.js';

// The provider list is written down in three places (see #469): the
// createAdapter switch, the env-schema enum, and the .env.example comment.
// These tests fail when one of them gains a provider the others do not know
// about, which is the drift that silently turns a configured backend into the
// no-op adapter.
// Resolved from this test file rather than the cwd, as validate-env.test.js does.
const root = resolve(__dirname, '../../../..');
const repoFile = (name: string): string => resolve(root, name);

const schema = JSON.parse(readFileSync(repoFile('env-schema.json'), 'utf8'));
const providers: string[] = schema.PUBLIC_ANALYTICS_PROVIDER.enum;

// Compared case-insensitively so a provider with its own branding (posthog ->
// PostHogAdapter) does not fail the wiring check on capitalisation alone.
const adapterNameFor = (provider: string): string => `${provider}Adapter`.toLowerCase();

describe('analytics provider list stays in sync across its three homes', () => {
	it('wires an adapter for every provider the env schema accepts', () => {
		for (const provider of providers.filter((p) => p !== 'none')) {
			const adapter = createAdapter({ PUBLIC_ANALYTICS_PROVIDER: provider });

			expect(
				adapter,
				`"${provider}" is accepted by env-schema.json but createAdapter falls back to NoopAdapter`
			).not.toBeInstanceOf(NoopAdapter);
			expect(adapter.constructor.name.toLowerCase(), `"${provider}" builds the wrong adapter`).toBe(
				adapterNameFor(provider)
			);
		}
	});

	it('keeps "none" meaning analytics disabled', () => {
		expect(createAdapter({ PUBLIC_ANALYTICS_PROVIDER: 'none' })).toBeInstanceOf(NoopAdapter);
	});

	it('documents every schema provider in .env.example', () => {
		const documented = readFileSync(repoFile('.env.example'), 'utf8')
			.split('\n')
			.filter((line) => line.includes('PUBLIC_ANALYTICS_PROVIDER'))
			.join('\n');

		// Matched as a word rather than as a quoted string, so rewording the
		// comment does not fail the test while every provider is still named.
		for (const provider of providers) {
			expect(documented, `.env.example does not mention "${provider}"`).toMatch(
				new RegExp(`\\b${provider}\\b`)
			);
		}
	});
});
