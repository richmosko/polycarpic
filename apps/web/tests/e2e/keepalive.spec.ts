// POLY-169 AC 7, seceng I6: no page keeps a session alive by itself. A signed-in page and the set-up page are left open, with no input, for
// 25 simulated hours of the browser's clock. They ask the server for nothing. The server's day is then passed on the session row (its clock
// cannot be faked; with no request, moving the row is the same as waiting), and the next navigation lands on Sign in.
// The source half is src/keepalive-source.test.ts. Titles end [red if: <mutation>].
import { expect, test, type Page } from '@playwright/test';
import { base, seed } from './support.ts';
import type { SeededConn } from './connections-fixtures.ts';

const HOURS = 25;

async function pass(email: string) {
  const { db, server } = seed<{ db: string; server: unknown }>('db.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(server);
  const { must } = await import('../../../../tests/db/helpers/pg.ts');
  const mine = `user_id = (SELECT id FROM public."user" WHERE email = '${email}')`;
  must(`UPDATE public.session SET expires_at = expires_at - interval '${HOURS} hours' WHERE ${mine}`, db);
  must(`UPDATE public.session SET created_at = created_at - interval '${HOURS} hours', updated_at = updated_at - interval '${HOURS} hours' WHERE ${mine}`, db);
}
/** The page at `path` with the browser's clock under the test, settled; then every request it makes to this origin is recorded. */
async function leftOpen(page: Page, path: string) {
  await page.clock.install();
  await page.goto(`${base}${path}`);
  await page.waitForLoadState('networkidle');
  const asked: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin === new URL(base).origin && !u.pathname.startsWith('/_app/')) asked.push(`${r.method()} ${u.pathname}`); });
  return asked;
}
async function idleADay(page: Page) {
  // an hour at a time, so a request a timer starts has the chance to leave before the next hour runs
  for (let h = 0; h < HOURS; h++) { await page.clock.runFor(3_600_000); await page.waitForTimeout(20); }
}

for (const [label, state, path, email] of [
  ['a signed-in page', 'idle', '/dashboard', 'idle@e2e.test'],
  ['the set-up page', 'idlev', '/settings/second-step?setup=1', 'idlev@e2e.test'],
] as const)
  test.describe(label, () => {
    test.use({ storageState: `tests/e2e/.auth/${state}.json` });
    test(`I6: ${label}, left open for ${HOURS} hours with no input, asks for nothing, and the next navigation lands on /sign-in  [red if: a timer, socket or stream keeps the session alive, or an idle session is still served]`, async ({ page }) => {
      const asked = await leftOpen(page, path);
      expect(new URL(page.url()).pathname).toBe(path.split('?')[0]);
      await idleADay(page);
      expect(asked).toEqual([]);
      await pass(email);
      await page.goto(`${base}/entities`);
      const at = new URL(page.url());
      expect([at.pathname, at.searchParams.get('ended'), at.searchParams.get('next')]).toEqual(['/sign-in', '1', '/entities']);
      // DESIGN 5.16 as the Principal chose it (DECISIONS 2026-11-30): one text for every cause, giving no reason.
      await expect(page.getByRole('status')).toHaveText('You were signed out. Sign in again to carry on. If your password no longer works, use Forgot your password, then tell the person who runs Polycarpic.');
    });
  });

test('planted: a setInterval that fetches / is seen over the same hours  [red if: the case above cannot see a keep-alive]', async ({ page }) => {
  const asked = await leftOpen(page, '/dashboard');
  await page.evaluate(() => { setInterval(() => { void fetch('/'); }, 60 * 60_000); });
  await idleADay(page);
  expect(asked.filter((a) => a === 'GET /').length).toBeGreaterThan(0);
});

// POLY-194 N34 (seceng): the Connections page with a connection stuck unlinking re-reads for 120 s from its arrival (at most 24 reads, one every 5 s) and then
// asks for nothing; the rest of the 25 hours passes with no request and the session, idle for a day, is refused.
test.describe('the Connections page with a stuck unlink', () => {
  // Its own viewer (connections-fixtures.ts `idle`): `pass` below ages the session by a day, and conn-owner is signed in for connections.spec.ts in the other worker.
  test.use({ storageState: 'tests/e2e/.auth/conn-idle.json' });
  test(`N34: the re-read stops at 120 s, no request after that for ${HOURS} hours, and the next navigation lands on /sign-in  [red if: the re-read has no deadline, runs at another pace, or a timer outlives it]`, async ({ page }) => {
    const { entity } = seed<SeededConn>('connections.json');
    const list = `GET /api/v1/entities/${entity}/connections`;
    const asked = await leftOpen(page, `/custodial-accounts/connections?entity=${entity}`);
    // Each step waits for the read it started to finish (real time), so a slow server under a full parallel run cannot hide a read: the count is the
    // page's pace, never the machine's (POLY-253 gate run: 7 reads with a fixed 60 ms wait, 4 of 4 green alone).
    let inflight = 0;
    page.on('request', (r) => { if (new URL(r.url()).pathname.endsWith('/connections')) inflight++; });
    const done = (r: import('@playwright/test').Request) => { if (new URL(r.url()).pathname.endsWith('/connections')) inflight--; };
    page.on('requestfinished', done);
    page.on('requestfailed', done);
    for (let s = 0; s < 130; s += 5) {
      await page.clock.runFor(5_000);
      await page.waitForTimeout(60);
      await expect.poll(() => inflight, { timeout: 10_000 }).toBe(0);
    }
    const during = asked.filter((a) => a === list).length;
    expect(during, 'a read every 5 s, and no more than 24').toBeGreaterThanOrEqual(10);
    expect(during).toBeLessThanOrEqual(24);
    expect(asked.filter((a) => a !== list)).toEqual([]);
    const settled = asked.length;
    await idleADay(page);
    expect(asked.length, 'nothing is asked after the window').toBe(settled);
    await pass('conn-idle@e2e.test');
    await page.goto(`${base}/entities`);
    expect(new URL(page.url()).pathname).toBe('/sign-in');
  });
});
