import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import RouteScheduleRowFixture from './RouteScheduleRowFixture.svelte';

vi.mock('svelte-i18n', async () => (await import('../../../tests/helpers/i18n')).englishI18n);

const time = (minute: number, shortLineTo?: string) => ({
	minute,
	destination: shortLineTo ?? 'Westwood Village',
	isShortLine: Boolean(shortLineTo)
});

const schedule = {
	headsign: 'Westwood Village',
	route: { id: '1_21', name: '21' },
	stopTimes: {
		8: [time(5), time(25, 'Fashion Valley'), time(45)],
		23: [time(38)],
		24: [time(18)]
	}
};

const row = () => screen.getByRole('button', { name: /Westwood Village/ });
const part = (name: RegExp) => screen.getByRole('button', { name });

describe('RouteScheduleRow', () => {
	test('gives the next and last departures', () => {
		render(RouteScheduleRowFixture, { props: { schedule, nowMinute: 8 * 60 + 10 } });

		expect(row()).toHaveTextContent(/Next\s*8:25 AM/);
		expect(row()).toHaveTextContent(/Last\s*12:18 AM/);
	});

	test("says when the next or last departure doesn't go all the way", () => {
		render(RouteScheduleRowFixture, {
			props: {
				schedule: { ...schedule, stopTimes: { 8: [time(5)], 24: [time(30, 'Garage')] } },
				nowMinute: 8 * 60,
				open: false
			}
		});

		expect(row()).toHaveTextContent(/8:05 AM\s*·\s*Last\s*12:30 AM\s*\(Short line to .?Garage.?\)/);
	});

	test("gives the first departure of a day that hasn't begun", () => {
		const { container } = render(RouteScheduleRowFixture, { props: { schedule, nowMinute: null } });

		expect(row()).toHaveTextContent(/First\s*8:05 AM/);
		expect(container.querySelector('[data-next]')).not.toBeInTheDocument();
	});

	test('gives only the last once it has left', () => {
		render(RouteScheduleRowFixture, { props: { schedule, nowMinute: 25 * 60 } });

		expect(row()).not.toHaveTextContent(/Next|First/);
		expect(row()).toHaveTextContent(/Last\s*12:18 AM/);
	});

	test('marks the next departure and dims those that left', () => {
		const { container } = render(RouteScheduleRowFixture, {
			props: { schedule, nowMinute: 8 * 60 + 25 }
		});

		expect(container.querySelectorAll('[data-next]')).toHaveLength(1);
		expect(container.querySelector('[data-next]')).toHaveTextContent('Next 8:25');
		const [left, next] = screen.getAllByRole('listitem').filter((li) => li.closest('section'));
		expect(left).toHaveClass('text-muted-foreground');
		expect(next).not.toHaveClass('text-muted-foreground');
	});

	test('opens the part of the day with the next departure', async () => {
		const user = userEvent.setup();
		render(RouteScheduleRowFixture, { props: { schedule, nowMinute: 9 * 60 } });

		expect(part(/^Night/)).toHaveAttribute('aria-expanded', 'true');
		expect(part(/^Morning/)).toHaveAttribute('aria-expanded', 'false');

		await user.click(part(/^Morning/));
		expect(part(/^Morning/)).toHaveAttribute('aria-expanded', 'true');
	});

	test('opens the last part with departures once the last has left', () => {
		render(RouteScheduleRowFixture, {
			props: {
				schedule: { ...schedule, stopTimes: { 8: [time(5)], 14: [time(5)] } },
				nowMinute: 20 * 60
			}
		});

		expect(part(/^Afternoon/)).toHaveAttribute('aria-expanded', 'true');
		expect(part(/^Morning/)).toHaveAttribute('aria-expanded', 'false');
	});

	test('sets departures after midnight apart', () => {
		render(RouteScheduleRowFixture, { props: { schedule, nowMinute: null } });

		const heading = screen.getByRole('heading', { name: 'After midnight' });
		expect(heading.nextElementSibling).toHaveTextContent('12:18');
		expect(heading.previousElementSibling).toHaveTextContent('11:38');
	});

	test('says where trips that end early go', () => {
		render(RouteScheduleRowFixture, { props: { schedule, nowMinute: null } });

		expect(screen.getByText(/end before the route's usual destination/)).toBeInTheDocument();
		const legend = screen.getAllByRole('list')[0];
		expect(within(legend).getByRole('listitem')).toHaveTextContent(
			/^a\s+Short line to .?Fashion Valley/
		);
		const departure = screen.getByText('8:25').closest('li');
		expect(departure).toHaveTextContent('Short line to Fashion Valley');
		expect(screen.getByText('8:05').closest('li')).not.toHaveTextContent('Short line');
	});

	test('has no note on short lines when there are none', () => {
		render(RouteScheduleRowFixture, {
			props: { schedule: { ...schedule, stopTimes: { 8: [time(5)] } }, nowMinute: null }
		});

		expect(screen.queryByText(/usual destination/)).not.toBeInTheDocument();
	});

	test('leaves the times out while closed', () => {
		render(RouteScheduleRowFixture, { props: { schedule, nowMinute: null, open: false } });

		expect(screen.queryByText('8:05')).not.toBeInTheDocument();
	});
});
