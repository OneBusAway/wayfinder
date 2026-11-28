/* eslint-disable no-restricted-syntax */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { expect, test, describe, vi, beforeEach, afterEach } from 'vitest';
import { get } from 'svelte/store';
import SearchField from '../SearchField.svelte';
import { notifications } from '$stores/notificationStore';

// Mock analytics
vi.mock('$lib/Insights', () => ({
	default: {
		reportSearchQuery: vi.fn()
	}
}));

// The notification store only shows toasts in the browser
vi.mock('$app/environment', () => ({ browser: true }));

// Mock svelte-i18n
vi.mock('svelte-i18n', () => {
	const translations = {
		'search.search': 'Search',
		'search.clear': 'Clear',
		loading: 'Loading'
	};

	return {
		t: {
			subscribe: vi.fn((fn) => {
				fn((key) => translations[key] || key);
				return { unsubscribe: () => {} };
			})
		}
	};
});

describe('SearchField', () => {
	let mockHandleSearchResults;
	let mockFetch;
	let analytics;

	beforeEach(async () => {
		mockHandleSearchResults = vi.fn();

		// Get analytics mock
		analytics = (await import('$lib/Insights')).default;

		// Mock fetch globally
		mockFetch = vi.fn().mockResolvedValue({
			ok: true,
			json: vi.fn().mockResolvedValue({
				results: [
					{
						id: 'stop-123',
						name: 'Test Stop for query',
						type: 'stop',
						coordinates: [47.6062, -122.3321]
					}
				]
			})
		});
		global.fetch = mockFetch;
	});

	afterEach(() => {
		notifications.dismiss();
		vi.restoreAllMocks();
	});

	test('renders search input with proper labels and placeholders', () => {
		render(SearchField, {
			props: {
				value: '',
				handleSearchResults: mockHandleSearchResults
			}
		});

		// Check for accessibility labels
		expect(screen.getByLabelText('Search')).toBeInTheDocument();

		// Check for placeholder text
		const input = screen.getByRole('textbox');
		expect(input).toHaveAttribute('placeholder', 'search.placeholder');

		// Check for search button
		const button = screen.getByRole('button', { name: 'Search' });
		expect(button).toBeInTheDocument();
		expect(button).toHaveAttribute('type', 'submit');
	});

	test('search button is disabled when input is empty', () => {
		render(SearchField, {
			props: {
				value: '',
				handleSearchResults: mockHandleSearchResults
			}
		});

		const button = screen.getByRole('button', { name: 'Search' });
		expect(button).toBeDisabled();
	});

	test('search button is enabled when input has value', () => {
		render(SearchField, {
			props: {
				value: 'University District',
				handleSearchResults: mockHandleSearchResults
			}
		});

		const button = screen.getByRole('button', { name: 'Search' });
		expect(button).toBeEnabled();
	});

	test('input displays the provided value', () => {
		render(SearchField, {
			props: {
				value: 'Capitol Hill',
				handleSearchResults: mockHandleSearchResults
			}
		});

		const input = screen.getByRole('textbox');
		expect(input).toHaveValue('Capitol Hill');
	});

	test('performs search when Enter key is pressed', async () => {
		const user = userEvent.setup();

		render(SearchField, {
			props: {
				value: 'University District',
				handleSearchResults: mockHandleSearchResults
			}
		});

		const input = screen.getByRole('textbox');
		await user.click(input);
		await user.keyboard('{Enter}');

		await waitFor(() => {
			expect(mockFetch).toHaveBeenCalledWith('/api/oba/search?query=University%20District');
			expect(mockHandleSearchResults).toHaveBeenCalledWith({
				results: expect.arrayContaining([
					expect.objectContaining({
						name: 'Test Stop for query',
						type: 'stop'
					})
				])
			});
		});
	});

	test('performs search when button is clicked', async () => {
		const user = userEvent.setup();

		render(SearchField, {
			props: {
				value: 'Capitol Hill',
				handleSearchResults: mockHandleSearchResults
			}
		});

		const button = screen.getByRole('button', { name: 'Search' });
		await user.click(button);

		await waitFor(() => {
			expect(mockFetch).toHaveBeenCalledWith('/api/oba/search?query=Capitol%20Hill');
			expect(mockHandleSearchResults).toHaveBeenCalledWith({
				results: expect.arrayContaining([
					expect.objectContaining({
						name: 'Test Stop for query',
						type: 'stop'
					})
				])
			});
		});
	});

	test('does not perform search when Enter is pressed with empty input', async () => {
		const user = userEvent.setup();

		render(SearchField, {
			props: {
				value: '',
				handleSearchResults: mockHandleSearchResults
			}
		});

		const input = screen.getByRole('textbox');
		await user.click(input);
		await user.keyboard('{Enter}');

		// Wait a moment to ensure no API calls are made
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(mockHandleSearchResults).not.toHaveBeenCalled();
	});

	test('handles API errors gracefully', async () => {
		const user = userEvent.setup();
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		// Mock a failed fetch
		global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

		render(SearchField, {
			props: {
				value: 'test query',
				handleSearchResults: mockHandleSearchResults
			}
		});

		const button = screen.getByRole('button', { name: 'Search' });
		await user.click(button);

		await waitFor(() => {
			expect(consoleSpy).toHaveBeenCalledWith('Error fetching search results:', expect.any(Error));
		});

		consoleSpy.mockRestore();
	});

	test('has proper ARIA attributes for accessibility', () => {
		const { container } = render(SearchField, {
			props: {
				value: '',
				handleSearchResults: mockHandleSearchResults
			}
		});

		// Check for screen reader only label
		const labelElement = container.querySelector('label.sr-only');
		expect(labelElement).toHaveClass('sr-only');

		// Check search icon has aria-hidden
		const searchIcon = container.querySelector('svg[aria-hidden="true"]');
		expect(searchIcon).toHaveAttribute('aria-hidden', 'true');

		// Check button has screen reader accessible text
		const buttonSpan = container.querySelector('button span.sr-only');
		expect(buttonSpan).toHaveClass('sr-only');
	});

	test('names the icon-only search button for screen readers', () => {
		render(SearchField, {
			props: {
				value: '',
				handleSearchResults: mockHandleSearchResults
			}
		});

		expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
	});

	test('button is disabled when value is empty', () => {
		render(SearchField, {
			props: {
				value: '',
				handleSearchResults: mockHandleSearchResults
			}
		});

		const button = screen.getByRole('button', { name: 'Search' });
		expect(button).toBeDisabled();
	});

	test('button is enabled when value is not empty', () => {
		render(SearchField, {
			props: {
				value: 'test query',
				handleSearchResults: mockHandleSearchResults
			}
		});

		const button = screen.getByRole('button', { name: 'Search' });
		expect(button).toBeEnabled();
	});

	describe('Analytics Integration', () => {
		test('reports search query to analytics when search is performed', async () => {
			const user = userEvent.setup();

			render(SearchField, {
				props: {
					value: 'University District',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const button = screen.getByRole('button', { name: 'Search' });
			await user.click(button);

			await waitFor(() => {
				expect(analytics.reportSearchQuery).toHaveBeenCalledWith('University District');
			});
		});

		test('only reports analytics on successful search, not on error', async () => {
			const user = userEvent.setup();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

			// Mock a failed fetch
			global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

			render(SearchField, {
				props: {
					value: 'test query',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const button = screen.getByRole('button', { name: 'Search' });
			await user.click(button);

			await waitFor(() => {
				expect(consoleSpy).toHaveBeenCalled();
			});

			expect(analytics.reportSearchQuery).not.toHaveBeenCalled();
			consoleSpy.mockRestore();
		});
	});

	describe('Input Validation and Edge Cases', () => {
		test('handles empty response from API', async () => {
			const user = userEvent.setup();

			// Mock empty response
			global.fetch = vi.fn().mockResolvedValue({
				ok: true,
				json: vi.fn().mockResolvedValue({ results: [] })
			});

			render(SearchField, {
				props: {
					value: 'nonexistent location',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const button = screen.getByRole('button', { name: 'Search' });
			await user.click(button);

			await waitFor(() => {
				expect(mockHandleSearchResults).toHaveBeenCalledWith({ results: [] });
			});
		});

		test('handles special characters in search query', async () => {
			const user = userEvent.setup();
			const specialQuery = 'Café & Restaurant@123';

			render(SearchField, {
				props: {
					value: specialQuery,
					handleSearchResults: mockHandleSearchResults
				}
			});

			const button = screen.getByRole('button', { name: 'Search' });
			await user.click(button);

			await waitFor(() => {
				expect(mockFetch).toHaveBeenCalledWith(
					`/api/oba/search?query=${encodeURIComponent(specialQuery)}`
				);
			});
		});

		test('trims whitespace from search query', async () => {
			const user = userEvent.setup();

			render(SearchField, {
				props: {
					value: '  University District  ',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const button = screen.getByRole('button', { name: 'Search' });
			await user.click(button);

			await waitFor(() => {
				expect(mockFetch).toHaveBeenCalledWith('/api/oba/search?query=University%20District');
			});
		});

		test('handles very long search queries', async () => {
			const user = userEvent.setup();
			const longQuery = 'A'.repeat(1000);

			render(SearchField, {
				props: {
					value: longQuery,
					handleSearchResults: mockHandleSearchResults
				}
			});

			const button = screen.getByRole('button', { name: 'Search' });
			await user.click(button);

			await waitFor(() => {
				expect(mockFetch).toHaveBeenCalledWith(
					`/api/oba/search?query=${encodeURIComponent(longQuery)}`
				);
			});
		});
	});

	describe('Keyboard Navigation and Accessibility', () => {
		test('supports keyboard navigation with Tab key', async () => {
			const user = userEvent.setup();

			render(SearchField, {
				props: {
					value: 'test query',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const input = screen.getByRole('textbox');
			const button = screen.getByRole('button', { name: 'Search' });

			// Tab to input
			await user.tab();
			expect(input).toHaveFocus();

			// Tab past the clear button to the search button (only works when it is enabled)
			await user.tab();
			expect(screen.getByRole('button', { name: 'Clear' })).toHaveFocus();
			await user.tab();
			expect(button).toHaveFocus();
		});

		test('supports Shift+Tab for reverse navigation', async () => {
			const user = userEvent.setup();

			render(SearchField, {
				props: {
					value: 'test',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const input = screen.getByRole('textbox');
			const button = screen.getByRole('button', { name: 'Search' });

			// Focus button first
			button.focus();
			expect(button).toHaveFocus();

			// Shift+Tab back past the clear button to the input
			await user.tab({ shift: true });
			expect(screen.getByRole('button', { name: 'Clear' })).toHaveFocus();
			await user.tab({ shift: true });
			expect(input).toHaveFocus();
		});

		test('provides proper ARIA labels and descriptions', () => {
			const { container } = render(SearchField, {
				props: {
					value: '',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const input = screen.getByRole('textbox');
			const button = screen.getByRole('button', { name: 'Search' });

			// Input should have accessible name
			expect(input).toHaveAccessibleName('Search');

			// Button should have accessible text
			expect(button).toHaveAccessibleName('Search');

			// Icons should be hidden from screen readers
			const searchIcon = container.querySelector('svg[aria-hidden="true"]');
			expect(searchIcon).toBeInTheDocument();
		});

		test('announces search state changes to screen readers', async () => {
			const user = userEvent.setup();

			render(SearchField, {
				props: {
					value: '',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const input = screen.getByRole('textbox');
			const button = screen.getByRole('button', { name: 'Search' });

			// Initially disabled
			expect(button).toBeDisabled();
			expect(button).toHaveAttribute('disabled');

			// Type to enable
			await user.type(input, 'test');
			expect(button).toBeEnabled();
			expect(button).not.toHaveAttribute('disabled');
		});
	});

	describe('Form Interaction Patterns', () => {
		test('handles rapid successive searches gracefully', async () => {
			const user = userEvent.setup();

			render(SearchField, {
				props: {
					value: 'University District',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const button = screen.getByRole('button', { name: 'Search' });

			// Click multiple times rapidly
			await user.click(button);
			await user.click(button);
			await user.click(button);

			// Should handle multiple requests
			await waitFor(() => {
				expect(mockFetch).toHaveBeenCalledTimes(3);
			});
		});

		test('prevents search when value becomes empty', async () => {
			const user = userEvent.setup();

			render(SearchField, {
				props: {
					value: '',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const button = screen.getByRole('button', { name: 'Search' });

			// Try to search with empty value
			await user.click(button);

			// Should not make API call for empty input
			expect(mockFetch).not.toHaveBeenCalled();
		});

		test('handles focus and blur events correctly', async () => {
			const user = userEvent.setup();

			render(SearchField, {
				props: {
					value: '',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const input = screen.getByRole('textbox');

			// Focus input
			await user.click(input);
			expect(input).toHaveFocus();

			// Tab away
			await user.tab();
			expect(input).not.toHaveFocus();
		});
	});

	describe('Error Recovery and Loading States', () => {
		test('recovers from network error and allows retry', async () => {
			const user = userEvent.setup();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

			// First request fails
			global.fetch = vi.fn().mockRejectedValueOnce(new Error('Network error'));

			render(SearchField, {
				props: {
					value: 'test query',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const button = screen.getByRole('button', { name: 'Search' });
			await user.click(button);

			await waitFor(() => {
				expect(consoleSpy).toHaveBeenCalledWith(
					'Error fetching search results:',
					expect.any(Error)
				);
			});

			// Reset fetch to succeed
			global.fetch = mockFetch;
			consoleSpy.mockClear();

			// Retry should work
			await user.click(button);

			await waitFor(() => {
				expect(mockHandleSearchResults).toHaveBeenCalled();
			});

			expect(consoleSpy).not.toHaveBeenCalled();
			consoleSpy.mockRestore();
		});

		test('handles malformed API responses', async () => {
			const user = userEvent.setup();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

			// Mock malformed response
			global.fetch = vi.fn().mockResolvedValue({
				ok: true,
				json: vi.fn().mockRejectedValue(new Error('Invalid JSON'))
			});

			render(SearchField, {
				props: {
					value: 'test query',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const button = screen.getByRole('button', { name: 'Search' });
			await user.click(button);

			await waitFor(() => {
				expect(consoleSpy).toHaveBeenCalledWith(
					'Error fetching search results:',
					expect.any(Error)
				);
			});

			consoleSpy.mockRestore();
		});

		test('does not pass an HTTP error body on as search results', async () => {
			const user = userEvent.setup();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

			global.fetch = vi.fn().mockResolvedValue({
				ok: false,
				status: 500,
				json: vi.fn().mockResolvedValue({ error: 'Search failed', message: 'boom' })
			});

			render(SearchField, {
				props: {
					value: 'test query',
					handleSearchResults: mockHandleSearchResults
				}
			});

			await user.click(screen.getByRole('button', { name: 'Search' }));

			await waitFor(() => {
				expect(consoleSpy).toHaveBeenCalledWith(
					'Error fetching search results:',
					expect.any(Error)
				);
			});
			expect(mockHandleSearchResults).not.toHaveBeenCalled();
			expect(analytics.reportSearchQuery).not.toHaveBeenCalled();

			consoleSpy.mockRestore();
		});

		test.each([
			[
				'an HTTP error',
				() => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) })
			],
			['a network error', () => Promise.reject(new Error('Network error'))]
		])('tells the user when the search fails with %s', async (_, failingFetch) => {
			const user = userEvent.setup();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			global.fetch = vi.fn().mockImplementation(failingFetch);

			render(SearchField, {
				props: {
					value: 'test query',
					handleSearchResults: mockHandleSearchResults
				}
			});

			await user.click(screen.getByRole('button', { name: 'Search' }));

			await waitFor(() => {
				expect(get(notifications)).toMatchObject({
					message: 'notifications.search_failed',
					variant: 'error'
				});
			});

			consoleSpy.mockRestore();
		});

		test('retries the search from the failure notification and clears it on success', async () => {
			const user = userEvent.setup();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			const results = { routes: [], stops: [], location: null, query: 'test query' };
			global.fetch = vi
				.fn()
				.mockResolvedValueOnce({ ok: false, status: 500, json: () => Promise.resolve({}) })
				.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve(results) });

			render(SearchField, {
				props: {
					value: 'test query',
					handleSearchResults: mockHandleSearchResults
				}
			});

			await user.click(screen.getByRole('button', { name: 'Search' }));
			await waitFor(() => expect(get(notifications)?.onRetry).toBeTypeOf('function'));

			get(notifications).onRetry();

			await waitFor(() => expect(mockHandleSearchResults).toHaveBeenCalledWith(results));
			expect(global.fetch).toHaveBeenCalledTimes(2);
			expect(get(notifications)).toBeNull();

			consoleSpy.mockRestore();
		});

		test('leaves a notification raised elsewhere alone when a search succeeds', async () => {
			const user = userEvent.setup();
			global.fetch = vi.fn().mockResolvedValue({
				ok: true,
				json: () => Promise.resolve({ routes: [], stops: [], location: null, query: 'q' })
			});
			const otherId = notifications.show({ message: 'Saved to favorites.', variant: 'success' });

			render(SearchField, {
				props: {
					value: 'test query',
					handleSearchResults: mockHandleSearchResults
				}
			});

			await user.click(screen.getByRole('button', { name: 'Search' }));

			await waitFor(() => expect(mockHandleSearchResults).toHaveBeenCalled());
			expect(get(notifications)?.id).toBe(otherId);
		});
	});

	describe('Component Props and Bindings', () => {
		test('accepts initial value prop', () => {
			render(SearchField, {
				props: {
					value: 'Initial Value',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const input = screen.getByRole('textbox');
			expect(input).toHaveValue('Initial Value');
		});

		test('allows typing in the input field', async () => {
			const user = userEvent.setup();

			render(SearchField, {
				props: {
					value: '',
					handleSearchResults: mockHandleSearchResults
				}
			});

			const input = screen.getByRole('textbox');
			await user.type(input, 'Capitol Hill');

			expect(input).toHaveValue('Capitol Hill');
		});
	});

	describe('Pending state', () => {
		// A fetch that stays in flight until the test settles it.
		function deferredFetch() {
			let resolve, reject;
			const promise = new Promise((res, rej) => {
				resolve = res;
				reject = rej;
			});
			global.fetch = vi.fn().mockReturnValue(promise);
			return { resolve, reject };
		}
		const okResponse = (body) => ({ ok: true, json: () => Promise.resolve(body) });
		const results = { routes: [], stops: [], location: null, query: 'test query' };

		test('disables the search button and shows a spinner while the search is in flight', async () => {
			const user = userEvent.setup();
			const request = deferredFetch();

			render(SearchField, {
				props: { value: 'test query', handleSearchResults: mockHandleSearchResults }
			});

			await user.click(screen.getByRole('button', { name: 'Search' }));

			const pendingButton = screen.getByRole('button', { name: 'Loading' });
			expect(pendingButton).toBeDisabled();
			expect(pendingButton.querySelector('.animate-spin')).not.toBeNull();

			request.resolve(okResponse(results));

			await waitFor(() => expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled());
			expect(mockHandleSearchResults).toHaveBeenCalledWith(results);
		});

		test('leaves the pending state when the search fails', async () => {
			const user = userEvent.setup();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			const request = deferredFetch();

			render(SearchField, {
				props: { value: 'test query', handleSearchResults: mockHandleSearchResults }
			});

			await user.click(screen.getByRole('button', { name: 'Search' }));
			request.reject(new Error('Network error'));

			await waitFor(() => expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled());
			expect(get(notifications)).toMatchObject({ variant: 'error' });

			consoleSpy.mockRestore();
		});

		test('ignores Enter while a search is in flight', async () => {
			const user = userEvent.setup();
			const request = deferredFetch();

			render(SearchField, {
				props: { value: 'test query', handleSearchResults: mockHandleSearchResults }
			});

			const input = screen.getByRole('textbox');
			await user.type(input, '{Enter}');
			await user.type(input, '{Enter}');
			await user.type(input, '{Enter}');

			expect(global.fetch).toHaveBeenCalledTimes(1);

			// A submit that skips the disabled button, such as form.requestSubmit(), is ignored too.
			await fireEvent.submit(input.closest('form'));
			expect(global.fetch).toHaveBeenCalledTimes(1);

			request.resolve(okResponse(results));
			await waitFor(() => expect(mockHandleSearchResults).toHaveBeenCalledTimes(1));
		});

		test('drops the response of a search still in flight when unmounted', async () => {
			const user = userEvent.setup();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			const request = deferredFetch();

			const { unmount } = render(SearchField, {
				props: { value: 'test query', handleSearchResults: mockHandleSearchResults }
			});

			await user.click(screen.getByRole('button', { name: 'Search' }));
			unmount();
			request.reject(new Error('Network error'));
			await new Promise((r) => setTimeout(r, 0));

			expect(mockHandleSearchResults).not.toHaveBeenCalled();
			expect(get(notifications)).toBeNull();

			consoleSpy.mockRestore();
		});
	});

	describe('Clear button', () => {
		test('is not shown while the field is empty', () => {
			render(SearchField, { props: { value: '', handleSearchResults: mockHandleSearchResults } });

			expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
		});

		test('appears as soon as the rider types', async () => {
			const user = userEvent.setup();
			render(SearchField, { props: { value: '', handleSearchResults: mockHandleSearchResults } });

			await user.type(screen.getByRole('textbox'), 'U');

			expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
		});

		test('empties the field, tells the parent and returns focus to the input', async () => {
			const user = userEvent.setup();
			const onClear = vi.fn();
			render(SearchField, {
				props: { value: 'test query', handleSearchResults: mockHandleSearchResults, onClear }
			});

			await user.click(screen.getByRole('button', { name: 'Clear' }));

			const input = screen.getByRole('textbox');
			expect(input).toHaveValue('');
			expect(input).toHaveFocus();
			expect(onClear).toHaveBeenCalledOnce();
			expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
		});

		test('treats erasing the last character as a clear', async () => {
			const user = userEvent.setup();
			const onClear = vi.fn();
			render(SearchField, {
				props: { value: 'ab', handleSearchResults: mockHandleSearchResults, onClear }
			});

			const input = screen.getByRole('textbox');
			await user.type(input, '{Backspace}');
			expect(onClear).not.toHaveBeenCalled();

			await user.type(input, '{Backspace}');
			expect(onClear).toHaveBeenCalledOnce();
			expect(input).toHaveValue('');
		});

		test('drops the response of a search still in flight', async () => {
			const user = userEvent.setup();
			let resolveFetch;
			global.fetch = vi.fn().mockReturnValue(new Promise((res) => (resolveFetch = res)));

			render(SearchField, {
				props: { value: 'test query', handleSearchResults: mockHandleSearchResults }
			});

			await user.click(screen.getByRole('button', { name: 'Search' }));
			await user.click(screen.getByRole('button', { name: 'Clear' }));

			resolveFetch({
				ok: true,
				json: () => Promise.resolve({ routes: [], stops: [], location: null, query: 'test query' })
			});
			await new Promise((r) => setTimeout(r, 0));

			expect(mockHandleSearchResults).not.toHaveBeenCalled();
			expect(analytics.reportSearchQuery).not.toHaveBeenCalled();
			expect(screen.getByRole('textbox')).toHaveValue('');

			// The pending state ended with the clear, so the next search can start.
			await user.type(screen.getByRole('textbox'), 'next');
			expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled();
		});

		test('dismisses the failure notification, so its Retry cannot search for cleared text', async () => {
			const user = userEvent.setup();
			const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

			render(SearchField, {
				props: { value: 'test query', handleSearchResults: mockHandleSearchResults }
			});

			await user.click(screen.getByRole('button', { name: 'Search' }));
			await waitFor(() => expect(get(notifications)).not.toBeNull());

			await user.click(screen.getByRole('button', { name: 'Clear' }));

			expect(get(notifications)).toBeNull();

			consoleSpy.mockRestore();
		});
	});
});
