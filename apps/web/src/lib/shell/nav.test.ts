// POLY-128 criterion 2 (R3): the one NAV list, eight items, in ARCH §2.4 / PRD order.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as navModule from './nav.ts';
import { NAV } from './nav.ts';

const routes = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'routes');

describe('NAV', () => {
  it('lists the eight items in order with their hrefs  [red if: item added, dropped, renamed or reordered]', () => {
    expect(NAV.map((n) => [n.label, n.href])).toEqual([
      ['Dashboard', '/dashboard'],
      ['Transactions', '/transactions'],
      ['General Ledger', '/general-ledger'],
      ['Custodial Accounts', '/custodial-accounts'],
      ['Allocation', '/allocation'],
      ['Tax', '/tax'],
      ['Reports', '/reports'],
      ['Entities', '/entities'],
    ]);
  });
  it('every item has a stub page  [red if: an href has no +page.svelte]', () => {
    for (const n of NAV) expect(existsSync(join(routes, n.href, '+page.svelte')), n.href).toBe(true);
  });
});

// POLY-177 (ruling R5 + Addendum 1; §5 row 177-2): the top-bar title is decided by pageTitle(pathname, status). An exact-path map passes only
// the NAV paths, so the Settings pages and the error statuses are pinned too.
describe('pageTitle', () => {
  const pageTitle = (p: string, s: number): string => (navModule as unknown as { pageTitle: (p: string, s: number) => string }).pageTitle(p, s);
  it('a NAV path at status 200 is its label  [red if: pageTitle is missing or a label is wrong]', () => {
    for (const n of NAV) expect(pageTitle(n.href, 200), n.href).toBe(n.label);
  });
  it('any path under /settings is "Settings", not the fallback  [red if: an exact-path map is used]', () => {
    for (const p of ['/settings/second-step', '/settings/sessions', '/settings/anything/else']) expect(pageTitle(p, 200), p).toBe('Settings');
  });
  it('an unknown path at 200 keeps the fallback "Polycarpic"; "/settingsx" is not under /settings  [red if: the prefix test is loose]', () => {
    expect(pageTitle('/nowhere', 200)).toBe('Polycarpic');
    expect(pageTitle('/settingsx', 200)).toBe('Polycarpic');
  });
  it('below 500 an error status wins over the path, NAV path included: "Page not found"  [red if: the status is ignored]', () => {
    for (const [p, s] of [['/no-such-page', 404], ['/entities', 404], ['/settings/second-step', 404], ['/dashboard', 403]] as const) expect(pageTitle(p, s), `${p} ${s}`).toBe('Page not found');
  });
  it('500 and above: "Something went wrong"  [red if: a server error reads as not found]', () => {
    for (const s of [500, 502, 503]) expect(pageTitle('/dashboard', s), String(s)).toBe('Something went wrong');
  });
});
