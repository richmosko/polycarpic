// POLY-204: Sync now and Retry unlink on Connections, for Sync Co (connections-fixtures.ts), with the seeded owner and viewer. No worker runs in e2e,
// so each Sync now state is seeded on its own connection and the press only queues. Imported by connections.spec.ts so it runs in that file's worker.
// Test ids are frontend-204's (POLY-204 web seam). Titles end [red if: <mutation>].
import { expect, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import type { SeededConn } from './connections-fixtures.ts';

const ids = () => seed<SeededConn>('connections.json').sync;
const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/conn-${who}.json` });
const card = (page: Page, id: string) => page.locator(`section[aria-labelledby="conn-${id}"]`);
const open = async (page: Page) => {
  await page.goto(`${base}/custodial-accounts/connections?entity=${ids().entity}`);
  await expect(card(page, ids().press)).toBeVisible();
};

test.describe('POLY-204 Sync now: the owner', () => {
  test.use(state('owner'));

  test('a never-run connection offers Sync now; pressing it shows Syncing on the card, and a reload keeps it  [red if: the press does not queue, or Syncing is a client-only flag]', async ({ page }) => {
    await open(page);
    const c = card(page, ids().press);
    const button = c.getByTestId('sync-now');
    await expect(button).toBeVisible();
    await expect(button).not.toHaveAttribute('aria-disabled', 'true');
    await button.click();
    await expect(c.getByText('Syncing', { exact: true }).first()).toBeVisible();
    await expect(c.getByTestId('sync-running')).toBeVisible();
    await page.reload();
    await expect(card(page, ids().press).getByText('Syncing', { exact: true }).first()).toBeVisible();
  });

  test('a pending request reads Syncing with the button busy; a finished batch is the last-sync line, and no result box on load (the box answers a press)  [red if: the card reads the batch flag, not the request]', async ({ page }) => {
    await open(page);
    const pending = card(page, ids().pending);
    await expect(pending.getByText('Syncing', { exact: true }).first()).toBeVisible();
    await expect(pending.getByTestId('sync-now')).toHaveAttribute('aria-busy', 'true');
    const done = card(page, ids().done);
    // the batch is 2 h old: today, or yesterday when the run is before 02:00 in the browser's zone (the C4 case below fixes the zone)
    await expect(done.getByText(/^Last sync (today|yesterday), \d{1,2}:\d{2}\s?[AP]M:/)).toBeVisible();
    await expect(done.getByText('3 new', { exact: true })).toBeVisible();
    await expect(done.getByTestId('sync-result')).toHaveCount(0);
  });

  // POLY-221 C4 (design.md C4): the viewer's local day. The browser's zone is chosen so that its clock reads 01:xx now: the batch seeded
  // 2 h before (plus the minutes since the seed) is late on the local day before, so the line says "yesterday" and never a date.
  test('C4: a sync 2 hours back across the viewer\'s midnight reads "Last sync yesterday, <time>: " exactly  [red if: dayOf has no yesterday, or reads the day in UTC]', async ({ browser }) => {
    const now = new Date();
    let o = (25 - now.getUTCHours()) % 24; // whole hours east of UTC that put the local hour at 01
    if (o > 14) o -= 24;
    const timezoneId = o === 0 ? 'Etc/GMT' : `Etc/GMT${o > 0 ? '-' : '+'}${Math.abs(o)}`; // Etc/GMT signs are inverted
    const ctx = await browser.newContext({ ...state('owner'), timezoneId });
    try {
      const page = await ctx.newPage();
      await page.clock.setFixedTime(now);
      await open(page);
      expect(await page.evaluate(() => new Date().getHours()), `the fixture: local hour 01 in ${timezoneId}`).toBe(1);
      const done = card(page, ids().done);
      await expect(done.getByText(/^Last sync yesterday, \d{1,2}:\d{2}\s?[AP]M: /)).toBeVisible();
      await expect(done.getByText(/^Last sync [A-Z][a-z]{2} \d/), 'no date in its place').toHaveCount(0);
    } finally { await ctx.close(); }
  });

  test('a connection whose Sync now share is spent shows the button disabled and the "available again" line  [red if: syncFreeAt is not read]', async ({ page }) => {
    await open(page);
    const spent = card(page, ids().spent);
    await expect(spent.getByTestId('sync-now')).toHaveAttribute('aria-disabled', 'true');
    await expect(spent.getByTestId('sync-limit')).toHaveText(/^Sync now is available again (?:tomorrow at|[A-Z][a-z]{2} \d{1,2} at|at) \d{1,2}:\d{2}\s?[AP]M\. Persona 1 allows only so many syncs\.$/); // copy.ts when(): today, tomorrow or a date
    await expect(card(page, ids().press).getByTestId('sync-limit'), 'positive control: a free connection has none').toHaveCount(0);
  });

  test('under Off, "Next import" shows on a healthy card and never on one that needs attention (showsNextImport)  [red if: the line ignores the health]', async ({ page }) => {
    const off = ids().off;
    await page.goto(`${base}/custodial-accounts/connections?entity=${off.entity}`);
    await expect(card(page, off.ok).getByTestId('next-import')).toBeVisible();
    await expect(card(page, off.sick)).toBeVisible();
    await expect(card(page, off.sick).getByTestId('next-import')).toHaveCount(0);
  });

  test('Retry unlink shows on a connection unlinking past 120 s and not on one inside the window  [red if: the age is not read]', async ({ page }) => {
    await open(page);
    await expect(card(page, ids().stuckOld).getByTestId('retry-unlink')).toBeVisible();
    await expect(card(page, ids().stuckFresh).getByTestId('retry-unlink')).toHaveCount(0);
  });

  test('the schedule line names Settings › Imports and links there, with the manager wording  [red if: the link or its text is wrong]', async ({ page }) => {
    await open(page);
    const line = page.getByTestId('schedule-line');
    await expect(line).toContainText('Change it in Settings › Imports.');
    await expect(line.getByRole('link', { name: 'Settings › Imports' })).toHaveAttribute('href', new RegExp(`/settings/import\\?entity=${ids().entity}`));
  });
});

test.describe('POLY-204 Sync now: the viewer', () => {
  test.use(state('viewer'));

  test('sees the cards and their Syncing state but no Sync now and no Retry unlink, and the viewer wording on the schedule line  [red if: a control is drawn for a viewer]', async ({ page }) => {
    await open(page);
    await expect(card(page, ids().pending).getByText('Syncing', { exact: true }).first(), 'positive control: the viewer sees the state').toBeVisible();
    await expect(page.getByTestId('sync-now')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Sync now/ })).toHaveCount(0);
    await expect(page.getByTestId('retry-unlink')).toHaveCount(0);
    await expect(page.getByTestId('schedule-line')).toContainText('An owner or manager changes it in Settings › Imports.');
  });
});
