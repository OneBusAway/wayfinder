/* eslint-disable no-restricted-syntax */
import { describe, it, expect } from 'vitest';
import {
	collapseLayovers,
	dedupeTripVisits,
	filterDeparted,
	makeKey,
	visibleArrivals
} from '../arrivalFiltering';

// Factory function for creating test arrival objects
function makeArrival({
	tripId = '1_trip1',
	serviceDate = 1711324800000,
	scheduledArrivalTime,
	predictedArrivalTime = 0,
	predicted = false,
	scheduledDepartureTime = null,
	predictedDepartureTime = 0,
	stopSequence = 1,
	...rest
} = {}) {
	return {
		tripId,
		serviceDate,
		scheduledArrivalTime,
		predictedArrivalTime,
		predicted,
		scheduledDepartureTime: scheduledDepartureTime ?? scheduledArrivalTime,
		predictedDepartureTime,
		stopSequence,
		...rest
	};
}

describe('makeKey', () => {
	it('returns "tripId_serviceDate_stopSequence" format', () => {
		const result = makeKey({ tripId: '1_100', serviceDate: 1711324800000, stopSequence: 3 });
		expect(result).toBe('1_100_1711324800000_3');
	});

	it('works with different tripId formats', () => {
		const result = makeKey({ tripId: 'MTA_123', serviceDate: 99, stopSequence: 1 });
		expect(result).toBe('MTA_123_99_1');
	});

	it('distinguishes two visits of the same trip at the same stop', () => {
		const first = makeKey({ tripId: '1_100', serviceDate: 1711324800000, stopSequence: 4 });
		const second = makeKey({ tripId: '1_100', serviceDate: 1711324800000, stopSequence: 18 });
		expect(first).not.toBe(second);
		expect(first).toBe('1_100_1711324800000_4');
		expect(second).toBe('1_100_1711324800000_18');
	});

	it('distinguishes two vehicles on the same headway trip', () => {
		const first = makeKey(makeHeadwayArrival(1178, '1_a'));
		const second = makeKey(makeHeadwayArrival(1188, '1_b'));
		expect(first).not.toBe(second);
	});
});

describe('filterDeparted', () => {
	// Fixed "now" value: minute 100 in ms (100 * 60000 = 6000000)
	const now = 60000 * 100;

	it('keeps arrivals with positive ETA (arrival in the future)', () => {
		const arrival = makeArrival({ scheduledArrivalTime: 60000 * 105, predicted: false });
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(1);
		expect(result[0]).toBe(arrival);
	});

	it('keeps arrivals at ETA === 0 (arriving now)', () => {
		const arrival = makeArrival({ scheduledArrivalTime: 60000 * 100, predicted: false });
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(1);
	});

	it('removes arrivals with negative ETA (already departed)', () => {
		const arrival = makeArrival({ scheduledArrivalTime: 60000 * 99, predicted: false });
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(0);
	});

	it('uses predictedArrivalTime when predicted is true and > 0 (overrides schedule)', () => {
		// predicted ETA is in the past (departed), schedule would be in the future
		const arrival = makeArrival({
			predictedArrivalTime: 60000 * 95,
			scheduledArrivalTime: 60000 * 105,
			predicted: true
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(0); // prediction says departed, so removed
	});

	it('falls back to scheduledArrivalTime when predicted is false', () => {
		// same times as above test, but predicted=false — schedule says future
		const arrival = makeArrival({
			predictedArrivalTime: 60000 * 95,
			scheduledArrivalTime: 60000 * 105,
			predicted: false
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(1); // schedule says future, so kept
	});

	it('uses departure times for stopSequence === 0 so layover departures are kept until departure', () => {
		// First-stop layover: arrival already happened, departure is still future.
		// ArrivalDeparture uses departure time for stopSequence: 0, so the filter must keep
		// this row until its departure time passes.
		const arrival = makeArrival({
			stopSequence: 0,
			scheduledArrivalTime: 60000 * 95,
			scheduledDepartureTime: 60000 * 105,
			predicted: false
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(1);
	});

	it('keeps a vehicle that waits partway through its trip until it departs', () => {
		// Route 202 at Everett Station Bay B3 arrives at 5:25 and departs at 5:30
		const arrival = makeArrival({
			stopSequence: 36,
			totalStopsInTrip: 47,
			scheduledArrivalTime: 60000 * 98,
			scheduledDepartureTime: 60000 * 103
		});
		expect(filterDeparted([arrival], now)).toHaveLength(1);
		expect(filterDeparted([arrival], 60000 * 103)).toHaveLength(1);
		expect(filterDeparted([arrival], 60000 * 104)).toHaveLength(0);
	});

	it('uses predicted times to tell whether a vehicle is still waiting', () => {
		const waiting = makeArrival({
			predicted: true,
			scheduledArrivalTime: 60000 * 90,
			scheduledDepartureTime: 60000 * 95,
			predictedArrivalTime: 60000 * 98,
			predictedDepartureTime: 60000 * 103
		});
		expect(filterDeparted([waiting], now)).toHaveLength(1);
	});

	it('does not keep an early vehicle because its scheduled departure is ahead', () => {
		const left = makeArrival({
			predicted: true,
			scheduledArrivalTime: 60000 * 103,
			predictedArrivalTime: 60000 * 98,
			predictedDepartureTime: 0
		});
		expect(filterDeparted([left], now)).toHaveLength(0);
	});

	it('drops an arrived row that riders cannot board', () => {
		const times = { scheduledArrivalTime: 60000 * 98, scheduledDepartureTime: 60000 * 103 };
		const lastStop = makeArrival({ ...times, stopSequence: 46, totalStopsInTrip: 47 });
		const dropOffOnly = makeArrival({ ...times, departureEnabled: false });
		expect(filterDeparted([lastStop, dropOffOnly], now)).toHaveLength(0);
	});

	it('drops a first-stop row when its departure time has also passed', () => {
		const arrival = makeArrival({
			stopSequence: 0,
			scheduledArrivalTime: 60000 * 90,
			scheduledDepartureTime: 60000 * 95,
			predicted: false
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(0);
	});

	it('keeps a first-stop row when arrival time is still in the future', () => {
		const arrival = makeArrival({
			stopSequence: 0,
			scheduledArrivalTime: 60000 * 105,
			scheduledDepartureTime: 60000 * 110,
			predicted: false
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(1);
	});

	it('falls back to arrival time when departure time is 0 for stopSequence === 0', () => {
		const arrival = makeArrival({
			stopSequence: 0,
			scheduledArrivalTime: 60000 * 105,
			scheduledDepartureTime: 0,
			predicted: false
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(1);
	});

	it('prefers scheduled departure over past predicted arrival when predicted departure is 0 for stopSequence === 0', () => {
		const arrival = makeArrival({
			stopSequence: 0,
			predicted: true,
			predictedArrivalTime: 60000 * 95,
			scheduledArrivalTime: 60000 * 95,
			predictedDepartureTime: 0,
			scheduledDepartureTime: 60000 * 105
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(1);
	});

	it('returns empty array for empty input', () => {
		expect(filterDeparted([], now)).toEqual([]);
	});

	it('returns empty array when all arrivals have departed', () => {
		const arrivals = [
			makeArrival({ scheduledArrivalTime: 60000 * 90, predicted: false }),
			makeArrival({ tripId: '1_trip2', scheduledArrivalTime: 60000 * 95, predicted: false })
		];
		const result = filterDeparted(arrivals, now);
		expect(result).toHaveLength(0);
	});

	it('falls back to scheduledArrivalTime when predicted is true but predictedArrivalTime is 0', () => {
		// OBA API uses 0 as sentinel for "no prediction available"
		const arrival = makeArrival({
			predictedArrivalTime: 0,
			scheduledArrivalTime: 60000 * 105,
			predicted: true
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(1); // scheduled time is in the future, so kept
	});

	it('uses predictedDepartureTime for stopSequence === 0 when predicted is true', () => {
		const arrival = makeArrival({
			stopSequence: 0,
			scheduledArrivalTime: 60000 * 105,
			predictedArrivalTime: 60000 * 95,
			scheduledDepartureTime: 60000 * 110,
			predictedDepartureTime: 60000 * 112,
			predicted: true
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(1);
	});

	it('drops stopSequence === 0 when predictedDepartureTime has passed', () => {
		const arrival = makeArrival({
			stopSequence: 0,
			scheduledArrivalTime: 60000 * 105,
			predictedArrivalTime: 60000 * 105,
			scheduledDepartureTime: 60000 * 110,
			predictedDepartureTime: 60000 * 95,
			predicted: true
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(0);
	});

	it('falls back to scheduledDepartureTime for stopSequence === 0 when predictedDepartureTime is 0', () => {
		const arrival = makeArrival({
			stopSequence: 0,
			scheduledArrivalTime: 60000 * 95,
			predictedArrivalTime: 0,
			scheduledDepartureTime: 60000 * 110,
			predictedDepartureTime: 0,
			predicted: true
		});
		const result = filterDeparted([arrival], now);
		expect(result).toHaveLength(1);
	});
});

// A vehicle finishing trip N at this stop (its final stop) and then starting
// trip N+1 here (first stop) produces two rows for one physical bus sitting
// at the curb. Modeled on King County Metro route 10 at stop 1_11370.
const serviceDate = 1789369200000;
const t = (mins) => serviceDate + mins * 60000;

function makeLayoverPair({ arrivalOverrides = {}, departureOverrides = {} } = {}) {
	const arrival = makeArrival({
		tripId: '1_846336761',
		serviceDate,
		vehicleId: '1_4391',
		stopSequence: 20,
		totalStopsInTrip: 21,
		blockTripSequence: 5,
		scheduledArrivalTime: t(1178),
		...arrivalOverrides
	});
	const departure = makeArrival({
		tripId: '1_846336651',
		serviceDate,
		vehicleId: '1_4391',
		stopSequence: 0,
		totalStopsInTrip: 13,
		blockTripSequence: 6,
		scheduledArrivalTime: t(1196),
		...departureOverrides
	});
	return { arrival, departure };
}

// Every bus on a headway trip has the same tripId, serviceDate and stopSequence.
function makeHeadwayArrival(minute, vehicleId, lastLocationUpdateTime = 0) {
	return makeArrival({
		tripId: '1_loop',
		serviceDate,
		scheduledArrivalTime: t(minute),
		vehicleId,
		frequency: { headway: 600 },
		tripStatus: { vehicleId, lastLocationUpdateTime }
	});
}

describe('collapseLayovers', () => {
	it('drops the final-stop arrival when the same vehicle departs on the next block trip', () => {
		const { arrival, departure } = makeLayoverPair();
		const result = collapseLayovers([arrival, departure]);
		expect(result).toEqual([departure]);
	});

	it('keeps both rows when the departure is not the next trip in the block (short route, wide window)', () => {
		// The vehicle already left on trip 6 and is back at this stop later on
		// trip 7 -- the arrival at trip 5's end and trip 7's departure are
		// unrelated visits and must both stay.
		const { arrival, departure } = makeLayoverPair({
			departureOverrides: {
				blockTripSequence: 7,
				tripId: '1_846336999',
				scheduledArrivalTime: t(1256)
			}
		});
		const result = collapseLayovers([arrival, departure]);
		expect(result).toEqual([arrival, departure]);
	});

	it('keeps both rows when the trips are served by different vehicles', () => {
		const { arrival, departure } = makeLayoverPair({
			departureOverrides: { vehicleId: '1_8222301' }
		});
		const result = collapseLayovers([arrival, departure]);
		expect(result).toEqual([arrival, departure]);
	});

	it('keeps an arrival that is not at the final stop of its trip', () => {
		// A mid-route through-stop is not a layover even if the block's next
		// trip happens to start here as well.
		const { arrival, departure } = makeLayoverPair({
			arrivalOverrides: { stopSequence: 12 }
		});
		const result = collapseLayovers([arrival, departure]);
		expect(result).toEqual([arrival, departure]);
	});

	it('keeps both rows when neither has a vehicle assigned', () => {
		for (const vehicleId of ['', null, undefined]) {
			const { arrival, departure } = makeLayoverPair({
				arrivalOverrides: { vehicleId },
				departureOverrides: { vehicleId }
			});
			expect(collapseLayovers([arrival, departure])).toEqual([arrival, departure]);
		}
	});

	it('keeps both rows when the trips belong to different service dates', () => {
		const { arrival, departure } = makeLayoverPair({
			departureOverrides: { serviceDate: serviceDate + 86400000 }
		});
		const result = collapseLayovers([arrival, departure]);
		expect(result).toEqual([arrival, departure]);
	});

	it('collapses across routes when an interlined block changes route at this stop', () => {
		// The finishing trip's route is not boardable here (it is that route's
		// last stop), so only the departing route's row survives.
		const { arrival, departure } = makeLayoverPair({
			arrivalOverrides: { routeId: '1_100' },
			departureOverrides: { routeId: '1_200' }
		});
		expect(collapseLayovers([arrival, departure])).toEqual([departure]);
	});

	it('collapses each adjoining pair when a vehicle lays over here twice in the window', () => {
		const first = makeLayoverPair();
		const second = makeLayoverPair({
			arrivalOverrides: {
				tripId: '1_846336641',
				blockTripSequence: 7,
				scheduledArrivalTime: t(1238)
			},
			departureOverrides: {
				tripId: '1_846336631',
				blockTripSequence: 8,
				scheduledArrivalTime: t(1256)
			}
		});
		const result = collapseLayovers([
			first.arrival,
			first.departure,
			second.arrival,
			second.departure
		]);
		expect(result).toEqual([first.departure, second.departure]);
	});

	it('leaves unrelated arrivals untouched and preserves order', () => {
		const { arrival, departure } = makeLayoverPair();
		const other = makeArrival({
			tripId: '1_other',
			serviceDate,
			vehicleId: '1_9999',
			stopSequence: 4,
			totalStopsInTrip: 30,
			blockTripSequence: 2,
			scheduledArrivalTime: t(1180)
		});
		const result = collapseLayovers([other, arrival, departure]);
		expect(result).toEqual([other, departure]);
	});

	it('returns an empty array for null or empty input', () => {
		expect(collapseLayovers(null)).toEqual([]);
		expect(collapseLayovers(undefined)).toEqual([]);
		expect(collapseLayovers([])).toEqual([]);
	});

	it('passes null rows through untouched', () => {
		// activeRoutesFromArrivals tolerates null entries; the collapse must not
		// dereference them.
		const { arrival, departure } = makeLayoverPair();
		expect(collapseLayovers([null, arrival, departure])).toEqual([null, departure]);
	});
});

describe('dedupeTripVisits', () => {
	// Puget Sound occasionally returns the same trip visit twice: once for the
	// real bus and once for a phantom vehicle whose id is the block id. Only
	// the real bus has a GPS fix; the phantom's top-level lastUpdateTime is
	// often the newer of the two, so it must not drive the choice.
	function makeDuplicatePair() {
		const phantom = makeArrival({
			tripId: '1_800787261',
			scheduledArrivalTime: t(1200),
			vehicleId: '1_8246489',
			lastUpdateTime: t(1191),
			tripStatus: { vehicleId: '1_8246489', lastLocationUpdateTime: 0 }
		});
		const real = {
			...phantom,
			vehicleId: '1_8074',
			lastUpdateTime: t(1188),
			tripStatus: { vehicleId: '1_8074', lastLocationUpdateTime: t(1188) }
		};
		return { phantom, real };
	}

	it('keeps one row per trip visit, preferring the one with the latest GPS fix', () => {
		const { phantom, real } = makeDuplicatePair();
		expect(dedupeTripVisits([phantom, real])).toEqual([real]);
		expect(dedupeTripVisits([real, phantom])).toEqual([real]);
	});

	it('keeps the first row when GPS fix times tie or are missing', () => {
		const first = makeArrival({ scheduledArrivalTime: t(1200), vehicleId: '1_a' });
		const second = { ...first, vehicleId: '1_b' };
		expect(dedupeTripVisits([first, second])).toEqual([first]);
	});

	it('preserves order and leaves distinct visits alone', () => {
		const { phantom, real } = makeDuplicatePair();
		const before = makeArrival({ tripId: '1_before', scheduledArrivalTime: t(1195) });
		const sameTripLaterStop = { ...real, stopSequence: real.stopSequence + 5 };
		const after = makeArrival({ tripId: '1_after', scheduledArrivalTime: t(1210) });
		expect(dedupeTripVisits([before, phantom, sameTripLaterStop, real, after])).toEqual([
			before,
			real,
			sameTripLaterStop,
			after
		]);
	});

	it('returns an empty array for null or empty input and passes null rows through', () => {
		expect(dedupeTripVisits(null)).toEqual([]);
		expect(dedupeTripVisits([])).toEqual([]);
		const row = makeArrival({ scheduledArrivalTime: t(1200) });
		expect(dedupeTripVisits([null, row])).toEqual([null, row]);
	});

	it('keeps every vehicle on a headway trip', () => {
		const sooner = makeHeadwayArrival(1178, '1_a', t(1174));
		const later = makeHeadwayArrival(1188, '1_b', t(1175));
		expect(dedupeTripVisits([sooner, later])).toEqual([sooner, later]);
	});

	it('keeps the same row for headway runs with no vehicle after the first run departs', () => {
		const pollKeys = (...minutes) =>
			dedupeTripVisits(minutes.map((minute) => makeHeadwayArrival(minute, ''))).map(makeKey);
		const keys = pollKeys(1178, 1188, 1198);
		expect(keys).toHaveLength(1);
		expect(pollKeys(1188, 1198)).toEqual(keys);
	});

	it('drops a headway visit with no vehicle that is sent twice', () => {
		const bus = makeHeadwayArrival(1178, '1_a', t(1174));
		const row = makeHeadwayArrival(1188, '');
		expect(dedupeTripVisits([bus, row, { ...row }])).toEqual([bus, row]);
	});
});

describe('visibleArrivals', () => {
	it('drops departed rows and then collapses layover pairs', () => {
		const departed = makeArrival({ tripId: '1_gone', serviceDate, scheduledArrivalTime: t(1170) });
		const { arrival, departure } = makeLayoverPair();
		expect(visibleArrivals([departed, arrival, departure], t(1175))).toEqual([departure]);
	});

	it('skips the departed filter but still collapses layovers when no clock is supplied', () => {
		// A server-rendered seed has no trustworthy clock, so departed rows are
		// left for the first client poll; the clock-independent collapse still
		// runs so the seed and the first poll agree on the layover pair.
		const departed = makeArrival({ tripId: '1_gone', serviceDate, scheduledArrivalTime: t(1170) });
		const { arrival, departure } = makeLayoverPair();
		expect(visibleArrivals([departed, arrival, departure])).toEqual([departed, departure]);
	});

	it('removes duplicate trip visits so keyed lists never collide', () => {
		const row = makeArrival({
			scheduledArrivalTime: t(1200),
			vehicleId: '1_a',
			tripStatus: { lastLocationUpdateTime: 0 }
		});
		const fresher = { ...row, vehicleId: '1_b', tripStatus: { lastLocationUpdateTime: 2 } };
		expect(visibleArrivals([row, fresher], t(1175))).toEqual([fresher]);
	});

	it('keeps an upcoming headway bus when a departed one has the latest GPS fix', () => {
		const departed = makeHeadwayArrival(1173, '1_a', t(1175));
		const upcoming = makeHeadwayArrival(1183, '1_b', t(1174));
		expect(visibleArrivals([departed, upcoming], t(1175))).toEqual([upcoming]);
	});
});
