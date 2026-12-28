import { render, screen } from '@testing-library/svelte';
import { expect, test } from 'vitest';
import TripPlanPinMarker from '../tripPlanPinMarker.svelte';

test('says which end of the trip it is', () => {
	render(TripPlanPinMarker, { text: 'From' });
	expect(screen.getByText('From')).toBeInTheDocument();
});

test("takes up no space, so its dot sits on the place in every provider's layout", () => {
	const { container } = render(TripPlanPinMarker, { text: 'To' });
	expect(container.firstElementChild).toHaveClass('absolute', 'size-0');
});
