import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { ServiceAlert } from '$lib/types';
import { mockServiceAlertsData } from '../../../tests/fixtures/obaData.js';
import ServiceAlerts from '../ServiceAlerts.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const alerts = mockServiceAlertsData as unknown as ServiceAlert[];
const [detour, tunnel, moved] = alerts;
const here = { stopId: '1_75403', routeIds: ['1_100479', '1_100044'] };

const show = (serviceAlerts: ServiceAlert[]) => render(ServiceAlerts, { serviceAlerts, ...here });

test('takes up nothing without alerts', () => {
	show([]);
	expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

describe('one alert', () => {
	test('is a row that says how bad it is and what it is about', () => {
		show([detour]);
		expect(screen.getByRole('button')).toHaveAccessibleName(/Warning.*Route 10 Detour/s);
	});

	test('opens to its details', async () => {
		show([detour]);
		await userEvent.click(screen.getByRole('button'));

		const dialog = await screen.findByRole('dialog', { name: 'Route 10 Detour' });
		expect(within(dialog).getByText(/alternative routing via Pike Street/)).toBeInTheDocument();
		expect(within(dialog).getByText('Construction')).toBeInTheDocument();
		expect(within(dialog).queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
	});

	test('links to more about it, if that is a web address', async () => {
		const url = { value: 'https://agency.example/detour' };
		const { unmount } = show([{ ...detour, url }]);
		await userEvent.click(screen.getByRole('button'));
		expect(await screen.findByRole('link', { name: 'More info' })).toHaveAttribute(
			'href',
			url.value
		);
		unmount();

		show([{ ...detour, url: { value: 'javascript:alert(1)' } }]);
		await userEvent.click(screen.getByRole('button'));
		await screen.findByRole('dialog');
		expect(screen.queryByRole('link')).not.toBeInTheDocument();
	});

	test('without a summary is told by its description', () => {
		show([{ id: 'a', description: { value: 'Temporary stop closure' } } as ServiceAlert]);
		expect(screen.getByRole('button')).toHaveAccessibleName(/Info.*Temporary stop closure/s);
	});

	test('with nothing to say can still be opened', async () => {
		show([{ id: 'a' } as ServiceAlert]);
		await userEvent.click(screen.getByRole('button'));

		const dialog = await screen.findByRole('dialog', { name: 'Service Alert' });
		expect(within(dialog).getByText(/No detailed description/)).toBeInTheDocument();
	});
});

describe('several alerts', () => {
	test('share one row, led by the one that matters most here', () => {
		show([tunnel, moved, detour]);
		expect(screen.getByRole('button')).toHaveAccessibleName(/service alerts.*Route 10 Detour/s);
	});

	test('open as a list, those for this stop first', async () => {
		show(alerts);
		await userEvent.click(screen.getByRole('button'));

		const dialog = await screen.findByRole('dialog', { name: 'Service Alerts' });
		const names = within(dialog)
			.getAllByRole('button', { name: /Severe|Warning|Info/ })
			.map((button) => button.textContent);
		expect(names).toEqual([
			expect.stringContaining('Route 10 Detour'),
			expect.stringContaining('Stop temporarily relocated'),
			expect.stringContaining('Downtown Transit Tunnel Closed')
		]);
		expect(within(dialog).getByText('Affects this stop')).toBeInTheDocument();
		expect(within(dialog).getByText('Other alerts')).toBeInTheDocument();
	});

	test('need no groups when they are all for this stop', async () => {
		show([detour, moved]);
		await userEvent.click(screen.getByRole('button'));

		await screen.findByRole('dialog');
		expect(screen.queryByText('Affects this stop')).not.toBeInTheDocument();
	});

	test('each open to their details, and go back to the list', async () => {
		show(alerts);
		await userEvent.click(screen.getByRole('button'));
		const dialog = await screen.findByRole('dialog');

		await userEvent.click(within(dialog).getByRole('button', { name: /Tunnel Closed/ }));
		expect(within(dialog).getByText(/temporarily closed for maintenance/)).toBeInTheDocument();
		expect(within(dialog).queryByText('Route 10 Detour')).not.toBeInTheDocument();

		await userEvent.click(within(dialog).getByRole('button', { name: 'Back' }));
		expect(within(dialog).getByText('Route 10 Detour')).toBeInTheDocument();
	});
});

test('closes when the rider moves on to another stop', async () => {
	const { rerender } = show(alerts);
	await userEvent.click(screen.getByRole('button'));
	await screen.findByRole('dialog');

	await rerender({ serviceAlerts: alerts, stopId: '1_other' });
	await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

describe('alerts refreshed while the dialog is open', () => {
	test('leave the only alert in place when another comes in', async () => {
		const { rerender } = show([detour]);
		await userEvent.click(screen.getByRole('button'));
		await screen.findByRole('dialog', { name: 'Route 10 Detour' });

		await rerender({ serviceAlerts: [detour, tunnel], ...here });
		const dialog = screen.getByRole('dialog', { name: 'Route 10 Detour' });
		await userEvent.click(within(dialog).getByRole('button', { name: 'Back' }));
		expect(within(dialog).getByRole('button', { name: /Tunnel Closed/ })).toBeInTheDocument();
	});

	test('leave the alert being read in place when it expires', async () => {
		const { rerender } = show([detour]);
		await userEvent.click(screen.getByRole('button'));
		await screen.findByRole('dialog', { name: 'Route 10 Detour' });

		await rerender({ serviceAlerts: [], ...here });
		expect(screen.getByRole('dialog', { name: 'Route 10 Detour' })).toBeInTheDocument();
	});

	test('close the list when none are left', async () => {
		const { rerender } = show(alerts);
		await userEvent.click(screen.getByRole('button'));
		await screen.findByRole('dialog');

		await rerender({ serviceAlerts: [], ...here });
		await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
	});
});
