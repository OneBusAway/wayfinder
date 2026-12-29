import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import AboutDialog from '../AboutDialog.svelte';

const about = vi.hoisted(() => ({ html: '' }));
vi.mock('virtual:about', () => ({
	get default() {
		return about.html;
	}
}));

beforeEach(() => {
	about.html = '';
});

test('is not there without a text', () => {
	render(AboutDialog);
	expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

test('opens the text, starting at its top', async () => {
	about.html = '<h2>What is this?</h2><p><a href="https://example.com">Example</a></p>';
	const user = userEvent.setup();
	render(AboutDialog);
	expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

	await user.click(screen.getByRole('button', { name: 'header.about' }));
	expect(screen.getByRole('dialog', { name: 'header.about' })).toBeInTheDocument();
	expect(screen.getByRole('heading', { name: 'What is this?' })).toBeInTheDocument();
	expect(screen.getByRole('link', { name: 'Example' })).not.toHaveFocus();
});
