// POLY-174 R3, seceng O6: the offer routes' limits. Titles end [red if: <mutation>].
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRateLimiter, PER_ACCOUNT, PER_ADDRESS, rateLimiter, WINDOW_MS } from './rate-limit.ts';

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

// POLY-64 (arch-ruling §6): the link and map routes call limit('link', ...) and limit('map', ...). Each is its own action with its own bucket: link 10 per account, map 60 (POLY-253).
describe('the link and map actions', () => {
  it("LimitedAction names 'link' and 'map' [red if: the routes would have to cast, or share another action's bucket]", () => {
    const src = readFileSync(new URL('./rate-limit.ts', import.meta.url), 'utf8');
    const union = /export type LimitedAction = ([^;]+);/.exec(src)?.[1] ?? '';
    for (const a of ['link', 'map']) expect(union, a).toContain(`'${a}'`);
  });
  it('link admits 10 per account and map 60 (POLY-253), each refusing the next, independently of each other and of send [red if: they share a bucket, or map keeps the default]', () => {
    const { limiter } = clock();
    for (let i = 0; i < PER_ACCOUNT; i++) expect(limiter.take('link' as never, 'u1', '10.0.0.1'), `link ${i}`).toBe(true);
    expect(limiter.take('link' as never, 'u1', '10.0.0.1')).toBe(false);
    expect(limiter.take('map' as never, 'u1', '10.0.0.2'), 'map has its own bucket').toBe(true);
    expect(limiter.take('send', 'u1', '10.0.0.3'), 'send has its own bucket').toBe(true);
    for (let i = 1; i < 60; i++) expect(limiter.take('map' as never, 'u1', '10.0.0.2'), `map ${i}`).toBe(true);
    expect(limiter.take('map' as never, 'u1', '10.0.0.2'), 'the 61st map').toBe(false);
  });
  it('map admits 180 per client address across accounts and refuses the 181st (the ratio of 10 to 30) [red if: the address limit stays at 30]', () => {
    const { limiter } = clock();
    for (let i = 0; i < 180; i++) expect(limiter.take('map' as never, `u${Math.floor(i / 60)}`, '10.0.0.9'), `map ${i}`).toBe(true);
    expect(limiter.take('map' as never, 'u9', '10.0.0.9')).toBe(false);
  });
});

// POLY-212 (PR #247 CI, gl-routes G10): the default clock is read at each call, so a test that fakes and holds Date holds the limiter's window too.
describe('the default clock', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('the routes\' limiter, made at load, follows a faked, held Date: the window stays while the clock is held and turns when it moves on a minute [red if: the default captures Date.now]', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.UTC(2026, 0, 1, 0, 0, 30)));
    const limiter = rateLimiter;
    for (let i = 0; i < PER_ACCOUNT; i++) expect(limiter.take('send', 'held', '10.0.0.1'), String(i)).toBe(true);
    expect(limiter.take('send', 'held', '10.0.0.1')).toBe(false);
    vi.setSystemTime(new Date(Date.UTC(2026, 0, 1, 0, 1, 30)));
    expect(limiter.take('send', 'held', '10.0.0.1')).toBe(true);
  });
});

// POLY-204 ruling §3 (a7ce38417): POST …/connections/{cid}/sync calls limit('sync', …) and PUT …/import-schedule calls limit('schedule', …), each at the
// default 10 per account and 30 per address, and each first in its handler (the order is limit, standing, body).
describe('POLY-204: the sync and schedule actions', () => {
  const ROUTES: Record<string, URL> = {
    sync: new URL('../../routes/api/v1/entities/[id]/connections/[cid]/sync/+server.ts', import.meta.url),
    schedule: new URL('../../routes/api/v1/entities/[id]/import-schedule/+server.ts', import.meta.url),
  };
  const route = (k: 'sync' | 'schedule') => readFileSync(ROUTES[k]!, 'utf8');
  it("LimitedAction names 'sync' and 'schedule', and neither has its own number (the default 10/30)  [red if: an action is missing, or given a posting-sized limit]", () => {
    const src = readFileSync(new URL('./rate-limit.ts', import.meta.url), 'utf8');
    const union = /export type LimitedAction = ([^;]+);/.exec(src)?.[1] ?? '';
    for (const a of ['sync', 'schedule']) expect(union, a).toContain(`'${a}'`);
    const posting = /const POSTING_PER_ACCOUNT[^=]*= \{([^}]*)\}/.exec(src)?.[1] ?? '';
    expect(posting, 'positive control: the table was found').toContain('map:');
    for (const a of ['sync', 'schedule']) expect(posting, a).not.toMatch(new RegExp(`\\b${a}\\s*:`));
  });
  it('sync and schedule each admit 10 per account and refuse the 11th, in buckets apart from each other and from unlink  [red if: they share a bucket]', () => {
    const { limiter } = clock();
    for (let i = 0; i < PER_ACCOUNT; i++) expect(limiter.take('sync' as never, 'u1', '10.0.0.1'), `sync ${i}`).toBe(true);
    expect(limiter.take('sync' as never, 'u1', '10.0.0.1')).toBe(false);
    expect(limiter.take('schedule' as never, 'u1', '10.0.0.1'), 'schedule has its own bucket').toBe(true);
    expect(limiter.take('unlink', 'u1', '10.0.0.1'), 'unlink has its own bucket').toBe(true);
  });
  it("the sync route's first statement in POST is limit('sync', …)  [red if: the route is unlimited, or the limit runs after the definer]", () => {
    const src = route('sync');
    const body = src.slice(src.indexOf('export const POST'));
    expect(body, 'positive control: the handler exists').toContain('withHandle');
    const first = /withHandle\(locals, async \([^)]*\) => \{\s*([^\n;]+);/.exec(body)?.[1] ?? '';
    expect(first).toMatch(/^limit\('sync', locals, request\)$/);
  });
  it("the schedule route's PUT starts with limit('schedule', …); its GET is not limited by schedule  [red if: the PUT is unlimited, or a read spends the write bucket]", () => {
    const src = route('schedule');
    const put = src.slice(src.indexOf('export const PUT'));
    const first = /withHandle\(locals, async \([^)]*\) => \{\s*([^\n;]+);/.exec(put)?.[1] ?? '';
    expect(first).toMatch(/^limit\('schedule', locals, request\)$/);
    const get = src.slice(src.indexOf('export const GET'), src.indexOf('export const PUT') > src.indexOf('export const GET') ? src.indexOf('export const PUT') : undefined);
    expect(get, 'positive control: the GET exists').toContain('export const GET');
    expect(get).not.toContain("limit('schedule'");
  });
});
