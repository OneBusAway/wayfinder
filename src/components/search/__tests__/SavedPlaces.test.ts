import { expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import SavedPlaces from '$components/search/SavedPlaces.svelte';

test("doesn't say there are no favorites before they have been read", async () => {
	const props = {
		items: [],
		isLoading: true,
		isWaiting: false,
		onStopClick: vi.fn(),
		onRouteClick: vi.fn(),
		onSeeAll: vi.fn()
	};
	const { rerender } = render(SavedPlaces, { props });
	expect(screen.queryByText(/favorites\.empty/)).toBeNull();

	await rerender({ ...props, isLoading: false });
	expect(screen.getByText(/favorites\.empty/)).toBeInTheDocument();
});
