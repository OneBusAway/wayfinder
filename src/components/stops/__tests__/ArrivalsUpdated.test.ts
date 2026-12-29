import { render, screen } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { expect, test, vi } from 'vitest';
import ArrivalsUpdatedFixture from './ArrivalsUpdatedFixture.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

test('tells a screen reader once per stop, even when the stop comes back as a new object', async () => {
	const { rerender } = render(ArrivalsUpdatedFixture, {
		props: { stop: { id: '1_1' }, lastUpdated: Date.UTC(2026, 0, 1, 18, 0) }
	});
	flushSync();
	const first = screen.getByRole('status').textContent;
	expect(first).toBeTruthy();

	await rerender({ stop: { id: '1_1' } });
	expect(screen.getByRole('status')).toHaveTextContent(first!, { normalizeWhitespace: false });

	await rerender({ stop: { id: '1_2' } });
	expect(screen.getByRole('status').textContent).toBe('');
});
