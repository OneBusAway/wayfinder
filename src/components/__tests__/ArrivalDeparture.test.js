/* eslint-disable no-restricted-syntax */
import { env } from '$env/dynamic/public';
import { render, screen } from '@testing-library/svelte';
import { expect, test, describe, vi, beforeEach, afterEach } from 'vitest';
import { msToLocalArrivalDepartureTimeString } from '$lib/dateTimeFormat';
import { isolate } from '$lib/bidi';

// Local i18n mock that interpolates {name} values (the global setup mock returns keys).
// A small dictionary stands in for en.json's format strings so interpolated keys
// (like time.min_compact -> "{n}m") render real text instead of the raw key.
vi.mock('svelte-i18n', () => {
	const messages = {
		'time.now': 'now',
		'time.min_compact': '{n}m',
		'status.scheduled_arrival': 'Scheduled',
		'status.scheduled_departure': 'Scheduled departure',
		'status.arrived_at_time': 'Arrived at {time}',
		'status.departed_at_time': 'Departed at {time}',
		'status.arrived_ontime': 'Arrived on time',
		'status.arrived_delayed': 'Arrived {delay}m late',
		'status.arrived_early': 'Arrived {delay}m early',
		'status.departed_ontime': 'Departed on time',
		'status.depart_delayed': 'Departed {delay}m late',
		'status.depart_early': 'Departed {delay}m early',
		'status.canceled': 'Canceled',
		'status.frequency_from': 'Every {headway} min from {time}',
		'status.frequency_until': 'Every {headway} min until {time}',
		'status.scheduled': 'Scheduled',
		'status.late_without_arrive_depart': '{delay}m late',
		'status.early_without_arrive_depart': '{delay}m early',
		'status.on_time': 'On time'
	};
	return {
		t: {
			subscribe: (fn) => {
				fn((key, options) => {
					let str = messages[key] ?? key;
					const values = options?.values;
					if (values && typeof values === 'object') {
						for (const [name, value] of Object.entries(values)) {
							if (name !== 'values') {
								str = str.replace(`{${name}}`, value);
							}
						}
					}
					return str;
				});
				return () => {};
			}
		}
	};
});

import ArrivalDeparture from '../ArrivalDeparture.svelte';

const MIN = 60000;

function baseArrival(overrides = {}) {
	return {
		routeShortName: '10',
		tripHeadsign: 'Downtown Seattle',
		stopSequence: 1,
		predicted: true,
		scheduledArrivalTime: Date.now() + 10 * MIN,
		predictedArrivalTime: Date.now() + 10 * MIN,
		scheduledDepartureTime: Date.now() + 10 * MIN,
		predictedDepartureTime: Date.now() + 10 * MIN,
		tripStatus: null,
		frequency: null,
		...overrides
	};
}

describe('ArrivalDeparture', () => {
	// Freeze the clock so baseArrival() and the component derive their ETA from
	// the same "now" -- otherwise a minute rollover between the two Date.now()
	// calls could flip an exact assertion (e.g. "10m" -> "9m"). Only Date is
	// faked; real timers are left alone so async rendering still works.
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-07-22T12:00:00Z'));
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	test('renders the headsign and a route badge with the short name', () => {
		render(ArrivalDeparture, {
			props: { arrivalDeparture: baseArrival(), route: { color: 'FF0000', textColor: 'FFFFFF' } }
		});
		expect(screen.getByText('Downtown Seattle')).toBeInTheDocument();
		const badge = screen.getByText('10');
		expect(badge).toHaveStyle('background-color: #FF0000');
	});

	test('renders a compact ETA like "10m"', () => {
		render(ArrivalDeparture, { props: { arrivalDeparture: baseArrival() } });
		expect(screen.getByText('10m')).toBeInTheDocument();
	});

	test('uses gray for scheduled (not predicted) arrivals', () => {
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({ predicted: false, predictedArrivalTime: null })
			}
		});
		const eta = screen.getByText('10m');
		expect(eta.className).toContain('text-gray-500');
	});

	test('renders "Arrived at {time}" and suppresses negative ETA badge for a scheduled past arrival', () => {
		const scheduledTime = Date.now() - 4 * MIN;
		const { container } = render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: false,
					predictedArrivalTime: null,
					scheduledArrivalTime: scheduledTime,
					scheduledDepartureTime: scheduledTime
				})
			}
		});
		expect(
			screen.getByText(`Arrived at ${isolate(msToLocalArrivalDepartureTimeString(scheduledTime))}`)
		).toBeInTheDocument();
		expect(screen.queryByText('-4m')).not.toBeInTheDocument();
		expect(screen.queryByText('Scheduled')).not.toBeInTheDocument();
		expect(screen.queryByText('11:56 AM')).not.toBeInTheDocument();
		expect(container.querySelector('svg.lucide-clock')).not.toBeInTheDocument();
		expect(container.querySelector('svg.lucide-rss')).not.toBeInTheDocument();
	});

	test('renders "Departed at {time}" and suppresses negative ETA badge for a scheduled past departure (stopSequence 0)', () => {
		const scheduledTime = Date.now() - 5 * MIN;
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					stopSequence: 0,
					predicted: false,
					predictedArrivalTime: null,
					predictedDepartureTime: null,
					scheduledArrivalTime: scheduledTime,
					scheduledDepartureTime: scheduledTime
				})
			}
		});
		expect(
			screen.getByText(`Departed at ${isolate(msToLocalArrivalDepartureTimeString(scheduledTime))}`)
		).toBeInTheDocument();
		expect(screen.queryByText('-5m')).not.toBeInTheDocument();
		expect(screen.queryByText(/Scheduled departure/)).not.toBeInTheDocument();
	});

	test('renders future scheduled departure for stopSequence 0 when predictedArrivalTime is past and predictedDepartureTime is 0', () => {
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					stopSequence: 0,
					predicted: true,
					predictedArrivalTime: Date.now() - 5 * MIN,
					scheduledArrivalTime: Date.now() - 5 * MIN,
					predictedDepartureTime: 0,
					scheduledDepartureTime: Date.now() + 10 * MIN
				})
			}
		});
		expect(screen.getByText('Scheduled departure')).toBeInTheDocument();
		expect(screen.getByText('10m')).toBeInTheDocument();
		expect(screen.queryByText('-5m')).not.toBeInTheDocument();
		expect(screen.queryByText(/Departed at/)).not.toBeInTheDocument();
	});

	test('preserves time prefix and renders headway text for a frequency-based trip in the past', () => {
		const scheduledTime = Date.now() - 5 * MIN;
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: false,
					scheduledArrivalTime: scheduledTime,
					scheduledDepartureTime: scheduledTime,
					frequency: {
						startTime: Date.now() - 60 * MIN,
						endTime: Date.now() + 60 * MIN,
						headway: 600,
						exactTimes: false
					}
				})
			}
		});
		expect(
			screen.getByText(msToLocalArrivalDepartureTimeString(scheduledTime))
		).toBeInTheDocument();
		expect(screen.getByText(/Every 10 min until/)).toBeInTheDocument();
	});

	test('falls back safely to "Scheduled" when scheduledTime is 0', () => {
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: false,
					scheduledArrivalTime: 0,
					scheduledDepartureTime: 0
				})
			}
		});
		expect(screen.getByText('Scheduled')).toBeInTheDocument();
		expect(screen.queryByText(/1970/)).not.toBeInTheDocument();
		expect(screen.queryByText(/Arrived at/)).not.toBeInTheDocument();
		expect(screen.queryByText(/·/)).not.toBeInTheDocument();
	});

	test('renders "Scheduled" with positive ETA badge for future scheduled arrival', () => {
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: false,
					predictedArrivalTime: null,
					scheduledArrivalTime: Date.now() + 10 * MIN,
					scheduledDepartureTime: Date.now() + 10 * MIN
				})
			}
		});
		expect(screen.getByText('Scheduled')).toBeInTheDocument();
		expect(screen.getByText('10m')).toBeInTheDocument();
	});

	test('renders "Arrived on time" for predicted past arrival', () => {
		const { container } = render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: true,
					scheduledArrivalTime: Date.now() - 4 * MIN,
					predictedArrivalTime: Date.now() - 4 * MIN,
					scheduledDepartureTime: Date.now() - 4 * MIN,
					predictedDepartureTime: Date.now() - 4 * MIN
				})
			}
		});
		expect(screen.getByText('Arrived on time')).toBeInTheDocument();
		expect(screen.queryByText('-4m')).not.toBeInTheDocument();
		expect(screen.queryByText(/Arrived at/)).not.toBeInTheDocument();
		expect(container.querySelector('svg.lucide-rss')).toBeInTheDocument();
	});

	test('strikes through the scheduled time of a past canceled trip', () => {
		const scheduledTime = Date.now() - 4 * MIN;
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					tripStatus: { status: 'CANCELED' },
					predicted: false,
					predictedArrivalTime: null,
					scheduledArrivalTime: scheduledTime,
					scheduledDepartureTime: scheduledTime
				})
			}
		});
		expect(screen.getByText('Canceled')).toBeInTheDocument();
		expect(
			screen.getByText(msToLocalArrivalDepartureTimeString(scheduledTime)).closest('s')
		).not.toBeNull();
	});

	test('a canceled trip shows "Canceled" where the countdown would be', () => {
		const time = Date.now() + 32 * MIN;
		const { container } = render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					tripStatus: { status: 'CANCELED' },
					predicted: true,
					predictedArrivalTime: time,
					scheduledArrivalTime: time
				})
			}
		});
		expect(screen.getByText('Canceled')).toHaveClass('text-red-600');
		expect(screen.queryByText(/^3[12]m$/)).not.toBeInTheDocument();
		expect(container.querySelector('svg.lucide-rss')).not.toBeInTheDocument();
	});

	test('a stale prediction is muted and loses its live icon', () => {
		const time = Date.now() + 10 * MIN;
		const { container } = render(ArrivalDeparture, {
			props: {
				stale: true,
				arrivalDeparture: baseArrival({
					predicted: true,
					predictedArrivalTime: time,
					scheduledArrivalTime: time
				})
			}
		});
		expect(container.querySelector('svg.lucide-rss')).not.toBeInTheDocument();
		expect(container.querySelector('.text-green-700')).not.toBeInTheDocument();
	});

	test.each([
		['a differing live prediction', true, 10, 13, 13],
		['a live prediction equal to schedule', true, 10, 10, 10],
		['scheduled fallback without a prediction', false, 10, 13, 10],
		['scheduled fallback for an invalid prediction', true, 10, 13, 10, 0]
	])(
		'displays %s',
		(_label, predicted, scheduledMinutes, predictedMinutes, expectedMinutes, invalidPrediction) => {
			const scheduledTime = Date.now() + scheduledMinutes * MIN;
			const predictedTime = invalidPrediction ?? Date.now() + predictedMinutes * MIN;
			render(ArrivalDeparture, {
				props: {
					arrivalDeparture: baseArrival({
						predicted,
						scheduledArrivalTime: scheduledTime,
						predictedArrivalTime: predictedTime
					})
				}
			});

			expect(
				screen.getByText(msToLocalArrivalDepartureTimeString(Date.now() + expectedMinutes * MIN))
			).toBeInTheDocument();
		}
	);

	test('replaces a stale 10:14 arrival with refreshed 10:34 data', async () => {
		vi.setSystemTime(new Date(2026, 6, 22, 10, 0));
		const firstArrivalTime = Date.now() + 14 * MIN;
		const refreshedArrivalTime = Date.now() + 34 * MIN;
		const { rerender } = render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: false,
					scheduledArrivalTime: firstArrivalTime,
					predictedArrivalTime: null
				})
			}
		});

		expect(
			screen.getByText(msToLocalArrivalDepartureTimeString(firstArrivalTime))
		).toBeInTheDocument();
		expect(screen.getByText('14m')).toBeInTheDocument();

		await rerender({
			arrivalDeparture: baseArrival({
				predicted: false,
				scheduledArrivalTime: refreshedArrivalTime,
				predictedArrivalTime: null
			})
		});

		expect(
			screen.queryByText(msToLocalArrivalDepartureTimeString(firstArrivalTime))
		).not.toBeInTheDocument();
		expect(
			screen.getByText(msToLocalArrivalDepartureTimeString(refreshedArrivalTime))
		).toBeInTheDocument();
		expect(screen.queryByText('14m')).not.toBeInTheDocument();
		expect(screen.getByText('34m')).toBeInTheDocument();
	});

	test('refreshes a live prediction and continues calculating delay from schedule', async () => {
		const scheduledTime = Date.now() + 10 * MIN;
		const firstPrediction = Date.now() + 13 * MIN;
		const refreshedPrediction = Date.now() + 15 * MIN;
		const { rerender } = render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: true,
					scheduledArrivalTime: scheduledTime,
					predictedArrivalTime: firstPrediction
				})
			}
		});

		expect(
			screen.getByText(msToLocalArrivalDepartureTimeString(firstPrediction))
		).toBeInTheDocument();
		expect(screen.getByText('3m late')).toBeInTheDocument();

		await rerender({
			arrivalDeparture: baseArrival({
				predicted: true,
				scheduledArrivalTime: scheduledTime,
				predictedArrivalTime: refreshedPrediction
			})
		});

		expect(
			screen.queryByText(msToLocalArrivalDepartureTimeString(firstPrediction))
		).not.toBeInTheDocument();
		expect(
			screen.getByText(msToLocalArrivalDepartureTimeString(refreshedPrediction))
		).toBeInTheDocument();
		expect(screen.getByText('5m late')).toBeInTheDocument();
	});

	test.each([
		['late', 2 * MIN, '2m late'],
		['early', -2 * MIN, '2m early'],
		['one minute late as on time', MIN, 'On time'],
		['one minute early as on time', -MIN, 'On time'],
		['on time', 0, 'On time']
	])('calculates %s from the exact timestamp difference', (_label, difference, expectedLabel) => {
		const scheduledTime = Date.now() + 10 * MIN + 5000;
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: true,
					scheduledArrivalTime: scheduledTime,
					predictedArrivalTime: scheduledTime + difference
				})
			}
		});

		expect(screen.getByText(expectedLabel)).toBeInTheDocument();
	});

	test('shows on time instead of zero minutes late for a one-second difference', () => {
		const scheduledTime = Date.now() + 10 * MIN + 59500;
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: true,
					scheduledArrivalTime: scheduledTime,
					predictedArrivalTime: scheduledTime + 1000
				})
			}
		});

		expect(screen.getByText('On time')).toHaveClass('text-green-700');
		expect(screen.queryByText('0m late')).not.toBeInTheDocument();
	});

	test('shows on time instead of zero minutes early for a one-second difference', () => {
		const scheduledTime = Date.now() + 10 * MIN + 59500;
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: true,
					scheduledArrivalTime: scheduledTime,
					predictedArrivalTime: scheduledTime - 1000
				})
			}
		});

		expect(screen.getByText('On time')).toHaveClass('text-green-700');
		expect(screen.queryByText('0m early')).not.toBeInTheDocument();
	});

	test('never calls a bus late when both times show the same minute', () => {
		const scheduledTime = Date.now() + 10 * MIN + 5000;
		const predictedTime = scheduledTime + 30000;
		expect(msToLocalArrivalDepartureTimeString(predictedTime)).toBe(
			msToLocalArrivalDepartureTimeString(scheduledTime)
		);

		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predicted: true,
					scheduledArrivalTime: scheduledTime,
					predictedArrivalTime: predictedTime
				})
			}
		});

		expect(screen.getByText('On time')).toBeInTheDocument();
	});

	test.each([
		['arrival late', 1, 1000, 'Arrived on time'],
		['arrival early', 1, -1000, 'Arrived on time'],
		['departure late', 0, 1000, 'Departed on time'],
		['departure early', 0, -1000, 'Departed on time']
	])(
		'uses an on-time label for a sub-minute %s',
		(_label, stopSequence, difference, expectedLabel) => {
			const scheduledTime = Date.now() - 10 * MIN;
			render(ArrivalDeparture, {
				props: {
					arrivalDeparture: baseArrival({
						stopSequence,
						predicted: true,
						scheduledArrivalTime: scheduledTime,
						predictedArrivalTime: scheduledTime + difference,
						scheduledDepartureTime: scheduledTime,
						predictedDepartureTime: scheduledTime + difference
					})
				}
			});

			expect(screen.getByText(expectedLabel)).toHaveClass('text-green-700');
		}
	);

	test.each([
		['arrival late', 1, 2 * MIN, 'Arrived 2m late', 'text-amber-700'],
		['arrival early', 1, -2 * MIN, 'Arrived 2m early', 'text-fuchsia-700'],
		['departure late', 0, 2 * MIN, 'Departed 2m late', 'text-amber-700'],
		['departure early', 0, -2 * MIN, 'Departed 2m early', 'text-fuchsia-700']
	])(
		'preserves direction and color for a non-zero %s',
		(_label, stopSequence, difference, expectedLabel, expectedColor) => {
			const scheduledTime = Date.now() - 10 * MIN;
			render(ArrivalDeparture, {
				props: {
					arrivalDeparture: baseArrival({
						stopSequence,
						predicted: true,
						scheduledArrivalTime: scheduledTime,
						predictedArrivalTime: scheduledTime + difference,
						scheduledDepartureTime: scheduledTime,
						predictedDepartureTime: scheduledTime + difference
					})
				}
			});

			expect(screen.getByText(expectedLabel)).toHaveClass(expectedColor);
		}
	);

	test('shows the scheduled time struck through beside a live time that differs', () => {
		const scheduled = Date.now() + 10 * MIN;
		const live = Date.now() + 7 * MIN;
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					scheduledArrivalTime: scheduled,
					predictedArrivalTime: live
				})
			}
		});

		const struck = screen.getByText(msToLocalArrivalDepartureTimeString(scheduled));
		expect(struck.closest('s')).not.toBeNull();
		// A strikethrough isn't announced, so the time is also labeled in text.
		expect(screen.getByText('Scheduled')).toHaveClass('sr-only');
		expect(screen.getByText(msToLocalArrivalDepartureTimeString(live)).closest('s')).toBeNull();
	});

	test('shows only the live time when the bus is on time', () => {
		const { container } = render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					scheduledArrivalTime: Date.now() + 10 * MIN,
					predictedArrivalTime: Date.now() + 9 * MIN
				})
			}
		});
		expect(container.querySelector('s')).toBeNull();
		expect(
			screen.getByText(msToLocalArrivalDepartureTimeString(Date.now() + 9 * MIN))
		).toBeInTheDocument();
	});

	test.each([
		['early', -5],
		['late', 5]
	])('keeps the countdown neutral when a bus is %s', (_label, minutes) => {
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({
					predictedArrivalTime: Date.now() + (10 + minutes) * MIN
				})
			}
		});
		expect(screen.getByText(`${10 + minutes}m`)).toHaveClass('text-gray-900');
	});

	test('isolates each part of the status line for right-to-left languages', () => {
		render(ArrivalDeparture, {
			props: {
				arrivalDeparture: baseArrival({ predictedArrivalTime: Date.now() + 15 * MIN })
			}
		});
		for (const text of [
			msToLocalArrivalDepartureTimeString(Date.now() + 10 * MIN),
			msToLocalArrivalDepartureTimeString(Date.now() + 15 * MIN),
			'5m late'
		]) {
			expect(screen.getByText(text).tagName).toBe('BDI');
		}
	});

	// Regression guard for the overflow bug: a long headsign must wrap to a
	// second line (and clamp/shrink after) rather than push the ETA off the
	// container. The row must fill its flex parent (w-full) and be shrinkable
	// (min-w-0) so the layout can't overflow.
	test('fills width and clamps a long headsign so content cannot overflow', () => {
		render(ArrivalDeparture, {
			props: { arrivalDeparture: baseArrival({ tripHeadsign: 'Aurora Village Transit Center' }) }
		});
		const headsign = screen.getByText('Aurora Village Transit Center');
		// headsign wraps to a second line then clamps, and its column can shrink
		expect(headsign.className).toContain('line-clamp-2');
		expect(headsign.parentElement.className).toContain('min-w-0');
		// the card row fills the available width and is itself shrinkable
		const row = headsign.closest('div.flex');
		expect(row.className).toContain('w-full');
		expect(row.className).toContain('min-w-0');
	});

	test('renders the ETA at text-xl (not the oversized text-3xl)', () => {
		render(ArrivalDeparture, { props: { arrivalDeparture: baseArrival() } });
		const eta = screen.getByText('10m');
		expect(eta.className).toContain('text-xl');
		expect(eta.className).not.toContain('text-3xl');
	});

	test('renders its own chevron that rotates only when expanded', async () => {
		// the chevron is the plain svg with `transition-transform` (not the status icon)
		const chevronOf = (container) =>
			[...container.querySelectorAll('svg')].find((s) =>
				s.getAttribute('class')?.includes('transition-transform')
			);

		const { container, rerender } = render(ArrivalDeparture, {
			props: { arrivalDeparture: baseArrival(), expanded: false }
		});
		expect(chevronOf(container)).toBeTruthy();
		expect(chevronOf(container).getAttribute('class')).not.toContain('rotate-180');

		await rerender({ arrivalDeparture: baseArrival(), expanded: true });
		expect(chevronOf(container).getAttribute('class')).toContain('rotate-180');
	});

	describe('route colors', () => {
		const arrival = {
			routeId: 'r_c',
			routeShortName: 'C Line',
			tripHeadsign: 'Downtown Seattle',
			scheduledArrivalTime: Date.now() + 300000,
			predictedArrivalTime: Date.now() + 300000,
			predicted: true,
			stopSequence: 1
		};

		test('uses the resolved route color for the badge when provided', () => {
			render(ArrivalDeparture, {
				props: {
					arrivalDeparture: arrival,
					route: { id: 'r_c', shortName: 'C Line', color: 'b02a37', textColor: 'ffffff' },
					routeColors: { line: '#1565C0', badgeBg: '1565C0', badgeFg: 'ffffff' }
				}
			});
			expect(screen.getByText('C Line')).toHaveStyle('background-color: #1565C0');
			expect(screen.getByText('C Line')).toHaveStyle('color: #ffffff');
		});

		test('falls back to the GTFS color when no resolved color is given', () => {
			render(ArrivalDeparture, {
				props: {
					arrivalDeparture: arrival,
					route: { id: 'r_c', shortName: 'C Line', color: 'b02a37', textColor: 'ffffff' }
				}
			});
			expect(screen.getByText('C Line')).toHaveStyle('background-color: #b02a37');
		});
	});
	describe('timezone', () => {
		const originalTz = env.PUBLIC_OBA_TIMEZONE;
		afterEach(() => {
			env.PUBLIC_OBA_TIMEZONE = originalTz;
		});

		test('formats arrival time using PUBLIC_OBA_TIMEZONE', () => {
			env.PUBLIC_OBA_TIMEZONE = 'America/New_York';
			// 17:15 UTC = 12:15 PM in America/New_York (EST)
			const time = new Date('2024-01-16T17:15:00Z').valueOf();
			render(ArrivalDeparture, {
				props: {
					arrivalDeparture: baseArrival({
						scheduledArrivalTime: time,
						predictedArrivalTime: time
					})
				}
			});
			expect(screen.getByText(/12:15 PM/)).toBeInTheDocument();
		});

		test('formats scheduled past departure in PUBLIC_OBA_TIMEZONE', () => {
			env.PUBLIC_OBA_TIMEZONE = 'America/Los_Angeles';
			// 17:15 UTC = 09:15 AM in America/Los_Angeles (PST)
			const time = new Date('2024-01-16T17:15:00Z').valueOf();
			render(ArrivalDeparture, {
				props: {
					includeArrivalDepartureInStatusLabel: true,
					arrivalDeparture: baseArrival({
						stopSequence: 0,
						predicted: false,
						scheduledArrivalTime: time,
						scheduledDepartureTime: time,
						predictedArrivalTime: 0,
						predictedDepartureTime: 0
					})
				}
			});
			expect(screen.getByText(`Departed at ${isolate('09:15 AM')}`)).toBeInTheDocument();
		});

		test('formats the frequency end time in PUBLIC_OBA_TIMEZONE', () => {
			env.PUBLIC_OBA_TIMEZONE = 'America/Los_Angeles';
			// 19:00 UTC = 12:00 PM in America/Los_Angeles (PDT)
			render(ArrivalDeparture, {
				props: {
					arrivalDeparture: baseArrival({
						frequency: {
							startTime: Date.now() - 60 * MIN,
							endTime: new Date('2026-07-22T19:00:00Z').valueOf(),
							headway: 600,
							exactTimes: false
						}
					})
				}
			});
			expect(screen.getByText(`Every 10 min until ${isolate('12:00 PM')}`)).toBeInTheDocument();
		});

		test('formats the frequency start time in PUBLIC_OBA_TIMEZONE', () => {
			env.PUBLIC_OBA_TIMEZONE = 'America/Los_Angeles';
			// 15:30 UTC = 08:30 AM in America/Los_Angeles (PDT)
			render(ArrivalDeparture, {
				props: {
					arrivalDeparture: baseArrival({
						frequency: {
							startTime: new Date('2026-07-22T15:30:00Z').valueOf(),
							endTime: new Date('2026-07-22T19:00:00Z').valueOf(),
							headway: 600,
							exactTimes: false
						}
					})
				}
			});
			expect(screen.getByText(`Every 10 min from ${isolate('08:30 AM')}`)).toBeInTheDocument();
		});
	});
});
