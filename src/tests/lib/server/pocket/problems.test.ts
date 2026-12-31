import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NOW, testBucket, testPocket } from '../../../helpers/testPocket';

const PROBLEM = {
	feed: 'kcm',
	name: 'Metro Transit',
	code: 'live_empty',
	effect: 'scheduled_times',
	text: 'No live times are coming from Metro Transit right now.'
};
const ADDRESS = 'https://relay.example/v1/regions/test-region/problems';

let answer: () => Promise<Response>;

function pocketWithRelay() {
	const bucket = testBucket();
	const fromBucket = bucket.fetch.getMockImplementation()!;
	bucket.fetch.mockImplementation((input, init) =>
		String(input).startsWith('https://relay.example/') ? answer() : fromBucket(input, init)
	);
	return { pocket: testPocket(bucket), asked: () => bucket.count(ADDRESS) };
}

const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'], now: NOW * 1000 });
	answer = async () => Response.json({ region: 'test-region', problems: [PROBLEM] });
});
afterEach(() => vi.useRealTimers());

it("asks the relay what is wrong with a region's feeds", async () => {
	const { pocket, asked } = pocketWithRelay();
	expect(await pocket.problems('test-region')).toEqual([PROBLEM]);
	expect(asked()).toBe(1);
});

it('asks once for riders who ask together or soon after', async () => {
	const { pocket, asked } = pocketWithRelay();
	await Promise.all([pocket.problems('test-region'), pocket.problems('test-region')]);
	later(5);
	await pocket.problems('test-region');
	expect(asked()).toBe(1);

	answer = async () => Response.json({ region: 'test-region', problems: [] });
	later(10);
	expect(await pocket.problems('test-region')).toEqual([]);
	expect(asked()).toBe(2);
});

it('has nothing to say when the relay gives no answer', async () => {
	for (const failure of [
		async () => Response.json({ error: 'unknown_region' }, { status: 404 }),
		async () => new Response('<html>'),
		async () => {
			throw new TypeError('offline');
		}
	]) {
		answer = failure;
		const { pocket, asked } = pocketWithRelay();
		expect(await pocket.problems('test-region')).toEqual([]);
		// Nor is one that is down asked again for every rider.
		expect(await pocket.problems('test-region')).toEqual([]);
		expect(asked()).toBe(1);
	}
});

it('asks nothing about a region that is not published', async () => {
	const { pocket } = pocketWithRelay();
	const relay = vi.fn(answer);
	answer = relay;
	expect(await pocket.problems('elsewhere')).toEqual([]);
	expect(relay).not.toHaveBeenCalled();
});
