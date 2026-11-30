// POLY-169 AC 7, seceng I6: no page keeps a session alive by itself. A signed-in page and the set-up page are left open, with no input, for
// 25 simulated hours of the browser's clock. They ask the server for nothing. The server's day is then passed on the session row (its clock
// cannot be faked; with no request, moving the row is the same as waiting), and the next navigation lands on Sign in.
// The source half is src/keepalive-source.test.ts. Titles end [red if: <mutation>].
import { expect, test, type Page } from '@playwright/test';
import { base, seed } from './support.ts';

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
