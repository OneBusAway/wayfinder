/* eslint-disable no-restricted-syntax */
import { render, screen } from '@testing-library/svelte';
import { describe, test, expect, vi } from 'vitest';
import { faBus, faFerry } from '@fortawesome/free-solid-svg-icons';
import { ROOMY } from '$lib/MapHelpers/signPlacement';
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
	test.each([
		['bus', faBus],
		['ferry', faFerry]
	])('a %s stop is a sign that points the way it goes', (_, icon) => {
		const outline = (direction) => {
			const { container } = renderMarker({ icon, stop: { ...stop, direction } });
			expect(container.querySelector('[data-part="glyph"]')).toBeInTheDocument();
			return container.querySelector('.stop-sign [data-part="sign"]').getAttribute('d');
		};
		// The point is an outline of its own, after the sign's.
		expect(outline('SE').match(/M/g)).toHaveLength(2);
		expect(outline('SE')).not.toBe(outline('N'));
		expect(outline(undefined).match(/M/g)).toHaveLength(1);
	});

	test('a crowded stop gets a longer pole', () => {
		const foot = (rise) =>
			renderMarker({ placement: { ...ROOMY, rise } })
				.container.querySelector('[data-part="pole"]')
				.getAttribute('d');
		expect(foot(0)).toContain('V-29.5');
		expect(foot(10)).toContain('V-39.5');
	});

	test('without room for a sign, a stop is a dot that still points the way it goes', () => {
		const placement = { ...ROOMY, rise: null };
		const { container } = renderMarker({ placement, stop: { ...stop, direction: 'SE' } });
		expect(container.querySelector('.stop-sign')).not.toBeInTheDocument();
		expect(container.querySelector('.stop-dot [data-part="point"]')).toHaveAttribute(
			'transform',
			'rotate(135)'
		);
	});

	test('shows a station by name where there is room', () => {
		const { container } = renderMarker({ placement: { ...ROOMY, label: { x: 15, y: -40 } } });
		expect(container.querySelector('.station-label')).toHaveTextContent(stop.name);
		expect(renderMarker().container.querySelector('.station-label')).toBeNull();
	});

	test('renders a route-colored ring dot for routeDot', () => {
		const { container } = renderMarker({ emphasis: 'routeDot', dotColor: '#b02a37' });
		const dot = container.querySelector('.emphasis-dot.route-dot');
		expect(dot).toBeInTheDocument();
		expect(dot).toHaveStyle('border-color: #b02a37');
		expect(container.querySelector('.stop-sign, .stop-dot')).not.toBeInTheDocument();
	});

	test('draws nothing, and offers nothing to press, for hidden', () => {
		const { container } = renderMarker({ emphasis: 'hidden' });
		expect(container.querySelector('button, svg, .emphasis-dot')).toBeNull();
	});

	test('the selected stop is a sign, however crowded, with its name', () => {
		const { container } = renderMarker({
			isHighlighted: true,
			placement: { ...ROOMY, rise: null }
		});
		expect(container.querySelector('.selected-sign')).toBeInTheDocument();
		expect(container.querySelector('.selected-label')).toHaveTextContent(stop.name);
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
		expect(container.querySelector('.selected-sign')).toBeInTheDocument();
		expect(container.querySelector('.emphasis-dot')).not.toBeInTheDocument();
	});

	test.each([
		['sign', { emphasis: 'full' }],
		['dot', { emphasis: 'full', placement: { ...ROOMY, rise: null } }],
		['bead', { emphasis: 'routeDot', dotColor: '#b02a37' }]
	])('a %s is a named button at least 24px either way', (_, props) => {
		renderMarker(props);
		const { width, height } = screen.getByRole('button', { name: stop.name }).style;
		expect(parseFloat(width)).toBeGreaterThanOrEqual(24);
		expect(parseFloat(height)).toBeGreaterThanOrEqual(24);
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

	test('leaves out the routes label where it would cover other stops', () => {
		renderMarker({
			stop: { ...stop, routes: [{ shortName: 'C' }] },
			showRoutesLabel: true,
			placement: { ...ROOMY, hasRoutesRoom: false }
		});
		expect(screen.queryByText('C')).not.toBeInTheDocument();
	});

	test('a marker that is not interactive cannot be pressed or tabbed to', () => {
		const onClick = vi.fn();
		renderMarker({ isInteractive: () => false, onClick });

		const button = screen.getByRole('button', { name: stop.name });
		expect(button).toHaveAttribute('aria-disabled', 'true');
		expect(button).toHaveAttribute('tabindex', '-1');
		button.click();
		expect(onClick).not.toHaveBeenCalled();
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
