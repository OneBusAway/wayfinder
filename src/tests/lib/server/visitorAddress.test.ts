import type { Cookies } from '@sveltejs/kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADDRESS_COOKIE, steadyAddress, visitorAddress } from '$lib/server/visitorAddress';

const VISITOR = '203.0.113.42';
const PROXY = '10.0.4.7';

describe('visitorAddress', () => {
	it('is the address that connected, over what the headers claim', () => {
		const headers = new Headers({ 'x-forwarded-for': '198.51.100.1' });
		expect(visitorAddress(headers, () => VISITOR)).toBe(VISITOR);
		expect(visitorAddress(headers, () => `::ffff:${VISITOR}`)).toBe(VISITOR);
	});

	it.each([PROXY, `::ffff:${PROXY}`, '127.0.0.1', '100.64.0.3', 'fd00::1'])(
		'reads the headers behind the proxy at %s',
		(proxy) => {
			const forwarded = new Headers({ 'x-forwarded-for': `${VISITOR}, 172.68.1.1` });
			expect(visitorAddress(forwarded, () => proxy)).toBe(VISITOR);
			const cloudflare = new Headers({
				'x-forwarded-for': '198.51.100.1',
				'cf-connecting-ip': '2001:db8::5'
			});
			expect(visitorAddress(cloudflare, () => proxy)).toBe('2001:db8::5');
		}
	);

	it('reads the headers when the adapter throws', () => {
		const headers = new Headers({ 'cf-connecting-ip': VISITOR });
		const fails = () => {
			throw new Error('Address header was specified but is absent from request');
		};
		expect(visitorAddress(headers, fails)).toBe(VISITOR);
	});

	it('is empty rather than a proxy or something that is not an address', () => {
		expect(visitorAddress(new Headers(), () => PROXY)).toBe('');
		expect(visitorAddress(new Headers({ 'x-forwarded-for': 'unknown' }), () => PROXY)).toBe('');
	});
});

describe('steadyAddress', () => {
	const jar = (kept?: string) => ({ get: () => kept, set: vi.fn() }) as unknown as Cookies;

	afterEach(() => vi.useRealTimers());

	it('keeps the first address until the month ends in UTC', () => {
		vi.useFakeTimers({ now: new Date('2026-12-31T23:30:00Z') });
		const cookies = jar();
		expect(steadyAddress(VISITOR, cookies)).toBe(VISITOR);
		expect(cookies.set).toHaveBeenCalledWith(
			ADDRESS_COOKIE,
			VISITOR,
			expect.objectContaining({ expires: new Date('2027-01-01T00:00:00Z') })
		);
	});

	it('goes by the kept address on another network', () => {
		const cookies = jar(VISITOR);
		expect(steadyAddress('198.51.100.1', cookies)).toBe(VISITOR);
		expect(cookies.set).not.toHaveBeenCalled();
	});

	it('replaces a cookie that is not an address', () => {
		const cookies = jar('nonsense');
		expect(steadyAddress(VISITOR, cookies)).toBe(VISITOR);
		expect(cookies.set).toHaveBeenCalled();
	});

	it('keeps nothing when the address is not known', () => {
		const cookies = jar();
		expect(steadyAddress('', cookies)).toBe('');
		expect(cookies.set).not.toHaveBeenCalled();
	});
});
