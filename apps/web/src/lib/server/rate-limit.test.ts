// POLY-174 R3, seceng O6: the offer routes' limits. Titles end [red if: <mutation>].
import { describe, expect, it } from 'vitest';
import { createRateLimiter, PER_ACCOUNT, PER_ADDRESS, WINDOW_MS } from './rate-limit.ts';

const clock = () => {
  const t = { at: 10 * WINDOW_MS };
  return { t, limiter: createRateLimiter(() => t.at) };
};

describe('the offer rate limiter', () => {
  it('admits 10 of one action per account and refuses the 11th; another account and another action still pass [red if: the account bucket is missing, off by one, or shared across actions]', () => {
    const { limiter } = clock();
    for (let i = 0; i < PER_ACCOUNT; i++) expect(limiter.take('send', 'u1', '10.0.0.1'), String(i)).toBe(true);
    expect(limiter.take('send', 'u1', '10.0.0.2')).toBe(false);
    expect(limiter.take('send', 'u2', '10.0.0.3')).toBe(true);
    expect(limiter.take('accept', 'u1', '10.0.0.4')).toBe(true);
  });

  it('admits 30 per client address across accounts and refuses the 31st; another address passes [red if: there is no address bucket]', () => {
    const { limiter } = clock();
    for (let i = 0; i < PER_ADDRESS; i++) expect(limiter.take('lookup', `u${i}`, '10.0.0.9'), String(i)).toBe(true);
    expect(limiter.take('lookup', 'fresh', '10.0.0.9')).toBe(false);
    expect(limiter.take('lookup', 'fresh2', '10.0.0.10')).toBe(true);
  });

  it('a spoofed leading x-forwarded-for value makes no bucket: the named address keeps its own, and the account limit holds [red if: the leftmost value keys a bucket]', () => {
    const { limiter } = clock();
    for (let i = 0; i < PER_ADDRESS + 5; i++) expect(limiter.take('lookup', `u${i}`, '198.51.100.9, 10.0.0.9')).toBe(true);
    for (let i = 0; i < PER_ADDRESS; i++) expect(limiter.take('lookup', `v${i}`, '198.51.100.9'), String(i)).toBe(true);
    for (let i = 0; i < PER_ACCOUNT; i++) limiter.take('lookup', 'one', `198.51.100.${i}, 10.0.0.9`);
    expect(limiter.take('lookup', 'one', '203.0.113.200, 10.0.0.9')).toBe(false);
  });

  it('clients whose addresses do not resolve never share a bucket [red if: unresolved is a key]', () => {
    const { limiter } = clock();
    for (let i = 0; i < PER_ADDRESS * 2; i++) expect(limiter.take('send', `u${i}`, i % 2 ? null : 'garbage'), String(i)).toBe(true);
  });

  it('counts IPv6 by its /64 [red if: each IPv6 address has its own bucket]', () => {
    const { limiter } = clock();
    for (let i = 0; i < PER_ADDRESS; i++) expect(limiter.take('lookup', `u${i}`, `2001:db8:1:2::${i + 1}`)).toBe(true);
    expect(limiter.take('lookup', 'fresh', '2001:db8:1:2:ffff::1')).toBe(false);
    expect(limiter.take('lookup', 'fresh2', '2001:db8:1:3::1')).toBe(true);
  });

  it('a new minute starts again [red if: the counts never reset]', () => {
    const { t, limiter } = clock();
    for (let i = 0; i < PER_ACCOUNT; i++) limiter.take('decline', 'u1', '10.0.0.1');
    expect(limiter.take('decline', 'u1', '10.0.0.1')).toBe(false);
    t.at += WINDOW_MS;
    expect(limiter.take('decline', 'u1', '10.0.0.1')).toBe(true);
  });
});
