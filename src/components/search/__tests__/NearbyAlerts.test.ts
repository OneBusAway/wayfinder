import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { resetCurrentRegionForTesting, setCurrentRegion } from '$lib/pocket/currentRegion.svelte';
import type { Stop } from '$lib/types';
import { EVERETT, POCKET_ENV, SEATTLE } from '../../../tests/lib/pocket/fixtures';
import NearbyAlerts from '../NearbyAlerts.svelte';

const publicEnv = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$env/dynamic/public', () => ({ env: publicEnv }));
vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const METRO = 'wa-seattle_kcm_1';
const KITSAP = 'wa-seattle_kt_20';

const stopOf = (...agencyIds: string[]) =>
	({ id: agencyIds.join(), routes: agencyIds.map((agencyId) => ({ agencyId })) }) as Stop;
const alertOf = (agencyId: string, title: string, to = 0) => ({
	id: title,
	severity: 'severe',
	summary: { value: title },
	activeWindows: [{ from: Date.now() - 3600_000, to }],
	allAffects: [{ agencyId, routeId: '', stopId: '' }]
});
const fetchMock = vi.fn();
const answerWith = (...alerts: unknown[]) =>
	fetchMock.mockResolvedValue({ ok: true, json: async () => ({ alerts }) });

beforeEach(() => {
	Object.assign(publicEnv, POCKET_ENV);
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	resetCurrentRegionForTesting();
	setCurrentRegion(SEATTLE);
});
afterEach(() => vi.unstubAllGlobals());

test('is a row, and opens nothing by itself', async () => {
	answerWith(alertOf(KITSAP, 'No ferries'));
	render(NearbyAlerts, { stops: [stopOf(METRO), stopOf(METRO, KITSAP)] });

	const row = await screen.findByRole('button', { name: /Severe.*No ferries/s });
	expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	await userEvent.click(row);
	expect(await screen.findByRole('dialog', { name: 'No ferries' })).toBeInTheDocument();
});

test('leaves out agencies that serve none of the stops, until they do', async () => {
	answerWith(alertOf(KITSAP, 'No ferries'), alertOf(METRO, 'Snow routes'));
	const { rerender } = render(NearbyAlerts, { stops: [stopOf(METRO)] });
	expect(await screen.findByRole('button')).toHaveAccessibleName(/Snow routes/);
	expect(screen.getByRole('button')).not.toHaveAccessibleName(/service alerts/);

	await rerender({ stops: [stopOf(KITSAP)] });
	expect(screen.getByRole('button')).toHaveAccessibleName(/No ferries/);
	await rerender({ stops: [] });
	expect(screen.queryByRole('button')).not.toBeInTheDocument();
	expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('leaves out an alert that is over', async () => {
	answerWith(alertOf(METRO, 'Over', Date.now() - 1000), alertOf(METRO, 'Snow routes'));
	render(NearbyAlerts, { stops: [stopOf(METRO)] });
	expect(await screen.findByRole('button')).toHaveAccessibleName(/Service Alert.*Snow routes/s);
});

test("asks for each region's own", async () => {
	answerWith(alertOf(METRO, 'Snow routes'));
	render(NearbyAlerts, { stops: [stopOf(METRO)] });
	await screen.findByRole('button');

	answerWith();
	setCurrentRegion(EVERETT);
	await waitFor(() => expect(screen.queryByRole('button')).not.toBeInTheDocument());
	expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
		'/api/pocket/alerts?region=wa-seattle',
		'/api/pocket/alerts?region=wa-everett'
	]);
});

test('asks for nothing with one OneBusAway server', async () => {
	publicEnv.PUBLIC_OBA_SERVER_URL = 'https://api.example.com/';
	render(NearbyAlerts, { stops: [stopOf(METRO)] });
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(fetchMock).not.toHaveBeenCalled();
});
