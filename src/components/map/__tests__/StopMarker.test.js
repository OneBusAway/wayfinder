/* eslint-disable no-restricted-syntax */
import { render, screen } from '@testing-library/svelte';
import { describe, test, expect, vi } from 'vitest';
import { faBus, faFerry } from '@fortawesome/free-solid-svg-icons';
import StopMarker from '../StopMarker.svelte';

const stop = {
	id: 'stop_1',
	name: 'California Ave SW & Fauntleroy Way SW',
	direction: 'N',
	routes: []
};

function renderMarker(props = {}) {
	return render(StopMarker, {
		props: { stop, icon: faBus, onClick: vi.fn(), ...props }
	});
}

describe('StopMarker emphasis', () => {
	test('a bus stop is a dot that points the way its buses go', () => {
		const { container } = renderMarker({ stop: { ...stop, direction: 'SE' } });
		expect(container.querySelector('.stop-dot')).toBeInTheDocument();
		expect(container.querySelector('.stop-dot-pointer')).toHaveStyle('rotate: 135deg');
		expect(container.querySelector('.custom-marker, .emphasis-dot')).not.toBeInTheDocument();
	});

	test('a bus stop with no direction points nowhere', () => {
		const { container } = renderMarker({ stop: { ...stop, direction: undefined } });
		expect(container.querySelector('.stop-dot')).toBeInTheDocument();
		expect(container.querySelector('.stop-dot-pointer')).not.toBeInTheDocument();
	});

	test('any other stop says what stops there', () => {
		const { container } = renderMarker({ icon: faFerry });
		expect(container.querySelector('.custom-marker .bus-icon')).toBeInTheDocument();
		expect(container.querySelector('.stop-dot')).not.toBeInTheDocument();
	});

	test('renders a route-colored ring dot for routeDot', () => {
		const { container } = renderMarker({ emphasis: 'routeDot', dotColor: '#b02a37' });
		const dot = container.querySelector('.emphasis-dot.route-dot');
		expect(dot).toBeInTheDocument();
		expect(dot).toHaveStyle('border-color: #b02a37');
		expect(container.querySelector('.bus-icon')).not.toBeInTheDocument();
	});

	test('draws nothing, and offers nothing to press, for hidden', () => {
		const { container } = renderMarker({ emphasis: 'hidden' });
		expect(container.querySelector('button, .emphasis-dot, .bus-icon')).toBeNull();
	});

	// A bus icon here would say a bus is at the stop.
	test('the selected stop is a ringed dot with its name, not a vehicle', () => {
		const { container } = renderMarker({ isHighlighted: true });
		expect(container.querySelector('.selected-dot')).toBeInTheDocument();
		expect(container.querySelector('.selected-label')).toHaveTextContent(stop.name);
		expect(container.querySelector('.bus-icon')).toBeNull();
	});

	// The selected stop is always in the ring-dot set (those are the trips that
	// serve it), so these two props WILL collide. isHighlighted has to win, or the
	// rider's selected stop becomes the least distinguishable thing on the map.
	test('isHighlighted wins over routeDot', () => {
		const { container } = renderMarker({
			emphasis: 'routeDot',
			dotColor: '#b02a37',
			isHighlighted: true
		});
		expect(container.querySelector('.selected-dot')).toBeInTheDocument();
		expect(container.querySelector('.emphasis-dot')).not.toBeInTheDocument();
	});

	test.each(['full', 'routeDot'])('keeps an accessible 32px button in the %s tier', (emphasis) => {
		renderMarker({ emphasis, dotColor: '#b02a37' });
		const button = screen.getByRole('button', { name: stop.name });
		expect(button).toHaveClass('marker-hit-area', 'h-8', 'w-8');
	});

	test.each(['routeDot', 'hidden'])('hides the routes label in the %s tier', (emphasis) => {
		const withRoutes = { ...stop, routes: [{ shortName: 'C' }, { shortName: '22' }] };
		render(StopMarker, {
			props: { stop: withRoutes, icon: faBus, onClick: vi.fn(), showRoutesLabel: true, emphasis }
		});
		expect(screen.queryByText('C, 22')).not.toBeInTheDocument();
	});

	test('shows the routes label in the full tier', () => {
		const withRoutes = { ...stop, routes: [{ shortName: 'C' }, { shortName: '22' }] };
		render(StopMarker, {
			props: {
				stop: withRoutes,
				icon: faBus,
				onClick: vi.fn(),
				showRoutesLabel: true,
				emphasis: 'full'
			}
		});
		expect(screen.getByText('C, 22')).toBeInTheDocument();
	});

	test('disables the marker button when not interactive', () => {
		renderMarker({ isInteractive: () => false });

		const button = screen.getByRole('button', { name: stop.name });
		expect(button).toBeDisabled();
	});

	test('removes the routes label from the tab order when not interactive', () => {
		const withRoutes = { ...stop, routes: [{ shortName: 'C' }, { shortName: '22' }] };

		render(StopMarker, {
			props: {
				stop: withRoutes,
				icon: faBus,
				onClick: vi.fn(),
				showRoutesLabel: true,
				isInteractive: () => false
			}
		});

		const routesLabel = screen.getByRole('button', { name: 'Show all 2 routes' });
		expect(routesLabel).toHaveAttribute('tabindex', '-1');
	});

	test('does not expand the routes label when not interactive', async () => {
		const withRoutes = { ...stop, routes: [{ shortName: 'C' }, { shortName: '22' }] };

		render(StopMarker, {
			props: {
				stop: withRoutes,
				icon: faBus,
				onClick: vi.fn(),
				showRoutesLabel: true,
				isInteractive: () => false
			}
		});

		const routesLabel = screen.getByRole('button', { name: 'Show all 2 routes' });
		await routesLabel.click();

		expect(routesLabel).toHaveAttribute('aria-expanded', 'false');
	});
});
