import { render, screen } from '@testing-library/svelte';
import { expect, test, describe } from 'vitest';
import RouteBadge from '../RouteBadge.svelte';

const badge = () => screen.getByTestId('route-badge');

describe('RouteBadge', () => {
	test.each(['36', 'C Line', 'RapidRd'])('writes out the short name %s', (shortName) => {
		render(RouteBadge, { props: { shortName } });
		expect(badge()).toHaveTextContent(shortName);
	});

	test('is flat, in exactly the route color, so it matches the line on the map', () => {
		render(RouteBadge, { props: { shortName: '10', color: 'FF0000', textColor: '000000' } });
		expect(badge()).toHaveStyle({ backgroundColor: '#FF0000', color: '#000000' });
		expect(getComputedStyle(badge()).backgroundImage).toBe('');
	});

	test('takes a color with or without the #', () => {
		render(RouteBadge, { props: { shortName: '10', color: '#81c784' } });
		expect(badge()).toHaveStyle({ backgroundColor: '#81c784' });
	});

	test('falls back to a neutral color', () => {
		render(RouteBadge, { props: { shortName: '21' } });
		expect(badge()).toHaveStyle({ backgroundColor: '#374151', color: '#ffffff' });
	});

	test.each([
		['FFD700', undefined, '#000000'],
		['28813F', undefined, '#ffffff'],
		// The agency's own pairing can't be read.
		['FFD700', 'FFFFFF', '#000000']
	])('on %s with text %s, writes in %s', (color, textColor, expected) => {
		render(RouteBadge, { props: { shortName: '36', color, textColor } });
		expect(badge()).toHaveStyle({ color: expected });
	});

	test('shows the kind of vehicle for a name too long to fit, and still says the name', () => {
		const { container } = render(RouteBadge, {
			props: { shortName: 'First Hill Streetcar', routeType: 0 }
		});
		expect(container.querySelector('svg')).toBeInTheDocument();
		expect(screen.getByText('First Hill Streetcar')).toHaveClass('sr-only');
	});

	test('writes a name too long to fit beside it, once, when asked to', () => {
		render(RouteBadge, { props: { shortName: 'First Hill Streetcar', writesLongName: true } });
		expect(screen.getByText('First Hill Streetcar')).not.toHaveClass('sr-only');
		expect(badge()).not.toHaveTextContent('First Hill Streetcar');
	});

	test.each(['', '  ', undefined])(
		'shows the kind of vehicle for a route named %o',
		(shortName) => {
			const { container } = render(RouteBadge, { props: { shortName } });
			expect(container.querySelector('svg')).toBeInTheDocument();
		}
	);
});
