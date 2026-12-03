/* eslint-disable no-restricted-syntax */
import { render, screen } from '@testing-library/svelte';
import { expect, test, describe, vi, beforeEach, afterEach } from 'vitest';
import RouteScheduleTable from '../RouteScheduleTable.svelte';
import { __setIsLoading } from 'svelte-i18n';

let isLoading = false;

vi.mock('svelte-i18n', () => ({
	t: {
		subscribe: vi.fn((fn) => {
			fn((key, options) => {
				const translations = {
					'schedule_for_stop.after_midnight': 'After midnight',
					'schedule_for_stop.hour': 'Hour',
					'schedule_for_stop.minutes': 'Minutes',
					'schedule_for_stop.no_am_schedules_available': 'No AM schedules available',
					'schedule_for_stop.no_pm_schedules_available': 'No PM schedules available',
					'schedule_for_stop.no_schedules_available':
						'No schedules available for the selected date.',
					'schedule_for_stop.schedule_table_caption': `Departure times for ${options?.values?.route ?? ''}`,
					'schedule_for_stop.short_line': 'Short line',
					'schedule_for_stop.short_line_to': `Short line to ${options?.values?.destination ?? ''}`,
					'schedule_for_stop.short_line_notice':
						'Trips marked Short line end before the route’s usual destination.'
				};
				return translations[key] ?? key;
			});
			return { unsubscribe: () => {} };
		})
	},
	isLoading: {
		subscribe: vi.fn((fn) => {
			fn(isLoading);
			return { unsubscribe: () => {} };
		})
	},
	__setIsLoading: (value) => {
		isLoading = value;
	}
}));

const schedule = {
	tripHeadsign: '44 - University District',
	stopTimes: {
		8: [{ arrivalMinute: 5 }, { arrivalMinute: 25 }],
		15: [{ arrivalMinute: 10 }]
	}
};

describe('RouteScheduleTable accessibility', () => {
	beforeEach(() => {
		isLoading = false;
	});

	test('exposes the table within a keyboard-focusable labelled region', () => {
		const { container } = render(RouteScheduleTable, { props: { schedule } });

		const region = screen.getByRole('region', {
			name: 'Departure times for 44 - University District'
		});
		const caption = container.querySelector('caption');
		expect(region).toHaveAttribute('tabindex', '0');
		expect(region).toHaveAttribute('aria-labelledby', caption.id);
		expect(caption.id).toMatch(/^schedule-table-caption-/);
		expect(region).not.toHaveAttribute('aria-label');
		expect(region.querySelector('table')).toBeInTheDocument();
	});

	test('table has a caption providing context for the route', () => {
		const { container } = render(RouteScheduleTable, { props: { schedule } });

		const caption = container.querySelector('caption');
		expect(caption).toBeInTheDocument();
		expect(caption).toHaveTextContent('Departure times for 44 - University District');
	});

	test('assigns a unique caption id per instance', () => {
		const { container: first } = render(RouteScheduleTable, { props: { schedule } });
		const { container: second } = render(RouteScheduleTable, {
			props: { schedule: { ...schedule, tripHeadsign: '8 - Rainier Beach' } }
		});

		const firstCaption = first.querySelector('caption');
		const secondCaption = second.querySelector('caption');
		const firstRegion = first.querySelector('[role="region"]');
		const secondRegion = second.querySelector('[role="region"]');

		expect(firstCaption.id).not.toBe(secondCaption.id);
		expect(firstRegion).toHaveAttribute('aria-labelledby', firstCaption.id);
		expect(secondRegion).toHaveAttribute('aria-labelledby', secondCaption.id);
	});

	test('groups schedules into AM and PM row groups', () => {
		render(RouteScheduleTable, { props: { schedule } });

		const amHeader = screen.getByRole('rowheader', { name: 'AM' });
		const pmHeader = screen.getByRole('rowheader', { name: 'PM' });
		expect(amHeader.tagName).toBe('TH');
		expect(pmHeader.tagName).toBe('TH');
		expect(amHeader).toHaveAttribute('scope', 'rowgroup');
		expect(pmHeader).toHaveAttribute('scope', 'rowgroup');
	});

	test('column headers use scope="col"', () => {
		render(RouteScheduleTable, { props: { schedule } });

		const hourHeader = screen.getByRole('columnheader', { name: 'Hour' });
		const minutesHeader = screen.getByRole('columnheader', { name: 'Minutes' });

		expect(hourHeader).toHaveAttribute('scope', 'col');
		expect(minutesHeader).toHaveAttribute('scope', 'col');
	});

	test('renders empty-state messaging when no times are available', () => {
		render(RouteScheduleTable, {
			props: { schedule: { tripHeadsign: 'Empty Route', stopTimes: {} } }
		});

		expect(screen.getByText('No AM schedules available')).toBeInTheDocument();
		expect(screen.getByText('No PM schedules available')).toBeInTheDocument();
	});
});

describe('RouteScheduleTable loading state', () => {
	beforeEach(() => {
		__setIsLoading(true);
	});

	afterEach(() => {
		__setIsLoading(false);
	});

	test('keeps a stable region name reference while i18n loads', () => {
		const { container } = render(RouteScheduleTable, { props: { schedule } });

		const region = container.querySelector('[role="region"]');
		const caption = container.querySelector('caption');
		expect(region).not.toHaveAttribute('aria-label');
		expect(region).toHaveAttribute('aria-labelledby', caption.id);
		expect(caption.id).toMatch(/^schedule-table-caption-/);
		expect(caption).toHaveTextContent('');
	});
});

describe('RouteScheduleTable content', () => {
	beforeEach(() => {
		isLoading = false;
	});

	test('renders converted hours, minute cells, and full-time titles from schedule data', () => {
		render(RouteScheduleTable, { props: { schedule } });

		const amHourCell = screen.getByTitle('Full Time: 8:05');
		expect(amHourCell).toHaveTextContent('8');
		expect(amHourCell).toHaveTextContent('AM');

		const amMinutesCell = amHourCell.closest('tr')?.querySelector('td:last-child');
		expect(amMinutesCell).toHaveTextContent('05');
		expect(amMinutesCell).toHaveTextContent('25');

		const pmHourCell = screen.getByTitle('Full Time: 15:10');
		expect(pmHourCell).toHaveTextContent('3');
		expect(pmHourCell).toHaveTextContent('PM');

		const pmMinutesCell = pmHourCell.closest('tr')?.querySelector('td:last-child');
		expect(pmMinutesCell).toHaveTextContent('10');
	});

	test('lists trips after midnight in their own section at the end of the table', () => {
		render(RouteScheduleTable, {
			props: {
				schedule: {
					tripHeadsign: '21 - Westwood Village',
					// Hours count on from 24 after midnight: 24 is 12 AM the next morning.
					stopTimes: {
						5: [{ arrivalMinute: 58 }],
						23: [{ arrivalMinute: 38 }],
						24: [{ arrivalMinute: 23 }],
						25: [{ arrivalMinute: 15 }]
					}
				}
			}
		});

		const rows = screen
			.getAllByRole('row')
			.map((row) => [...row.cells].map((cell) => cell.textContent.replace(/\s+/g, ' ').trim()));
		expect(rows.slice(-4)).toEqual([
			['11 PM', '38'],
			['After midnight'],
			['12 AM', '23'],
			['1 AM', '15']
		]);
		expect(screen.getByRole('rowheader', { name: 'After midnight' })).toHaveAttribute(
			'scope',
			'rowgroup'
		);
		expect(screen.getByTitle('Full Time: 0:23')).toBeInTheDocument();
	});

	test('has no after-midnight section when no trip runs past midnight', () => {
		render(RouteScheduleTable, { props: { schedule } });

		expect(screen.queryByRole('rowheader', { name: 'After midnight' })).not.toBeInTheDocument();
	});

	test('clearly identifies short-line trips with their destination', () => {
		render(RouteScheduleTable, {
			props: {
				schedule: {
					tripHeadsign: '120 - Kearny Mesa',
					stopTimes: {
						8: [
							{ arrivalMinute: 5 },
							{
								arrivalMinute: 25,
								destination: 'Fashion Valley',
								isShortLine: true
							}
						]
					}
				}
			}
		});

		expect(
			screen.getByText('Trips marked Short line end before the route’s usual destination.')
		).toBeInTheDocument();
		const shortLine = screen.getByText('Short line to Fashion Valley').closest('[data-short-line]');
		expect(shortLine).toHaveTextContent('25');
		expect(shortLine).toHaveAttribute('data-short-line', 'true');
	});
});
