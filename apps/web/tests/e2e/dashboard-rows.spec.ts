// POLY-226: the dashboard's account rows on the running server: sparklines and last fed, at 1280 and 390 wide. Words and rules from DESIGN
// 5.2 (Last fed, Sparkline, Phone) and styled-screens/dashboard.html#rows, never from the built page. Seam: process/cairn/reviews/POLY-226/
// seam.md (The DOM). Figures are worked out from dashboard-rows-fixtures.ts. Titles end [red if: <wrong build>].
import { expect, type Locator, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import { ROWS_NAMES as N, type SeededRows } from './dashboard-rows-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/dash-${who}.json` });
const ids = () => seed<SeededRows>('dashboard-rows.json');
const ATTENTION = 'Its connection needs attention: Custodial Accounts › Connections.';

async function open(page: Page): Promise<void> {
  await page.goto(`${base}/dashboard?entity=${ids().rows}`);
  await page.waitForLoadState('networkidle');
}
const accounts = (page: Page) => page.getByRole('main').getByTestId('accounts-card');
/** A row by its name inside a group (the brokerage is listed under two). */
const row = (page: Page, name: string, group = 'Cash and cash equivalents'): Locator =>
  accounts(page).locator('.account-group').filter({ hasText: group }).locator('.account-row').filter({ has: page.locator('.name', { hasText: name }) });
const spark = (r: Locator) => r.locator('.spark-slot svg.spark[role="img"]');

// the hero's range, as netWorthSeries draws it: 1 month back from today (UTC), clamped to the month's end
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthsBefore(d: Date, k: number): Date {
  const idx = d.getUTCFullYear() * 12 + d.getUTCMonth() - k;
  const y = Math.floor(idx / 12);
  const m = idx - y * 12;
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
}
function rangeText(k: number): string {
  const today = new Date();
  const first = monthsBefore(today, k);
  const year = first.getUTCFullYear() !== today.getUTCFullYear();
  const f = (d: Date) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${year ? `, ${d.getUTCFullYear()}` : ''}`;
  return `${f(first)} to ${f(today)}`;
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\$]/g, '\\$&');

for (const who of ['owner', 'viewer'] as const) {
  test.describe(`#rows as ${who} at 1280: Dash Rows (a viewer sees the same rows)`, () => {
    test.use({ ...state(who), viewport: { width: 1280, height: 900 } });

    test('cash and card rows draw a sparkline named with the range and both balances  [red if: a label, a sign or a range date differs]', async ({ page }) => {
      await open(page);
      await expect(spark(row(page, N.checking))).toHaveAttribute('aria-label', `Balance, ${rangeText(1)}: from $1,000.00 to $870.00`);
      await expect(spark(row(page, N.stale))).toHaveAttribute('aria-label', `Balance, ${rangeText(1)}: from $9,020.00 to $8,164.58`);
      await expect(spark(row(page, N.brokerage))).toHaveAttribute('aria-label', `Balance, ${rangeText(1)}: from $2,000.00 to $2,000.00`);
      // the hand-made card: owed, from its first line (15 days ago) on
      await expect(spark(row(page, N.hand, 'Credit cards'))).toHaveAttribute('aria-label', `Owed, ${rangeText(1)}: from $100.00 to $214.99`);
      // a flat line still draws (at mid-height); a moving one has as many points as days in the range
      await expect(spark(row(page, N.brokerage)).locator('polyline')).toHaveCount(1);
    });
    test('investment rows carry no sparkline and no slot  [red if: a fixed income, marketable or alternative row draws one]', async ({ page }) => {
      await open(page);
      const mk = row(page, N.brokerage, 'Marketable securities');
      await expect(mk).toHaveCount(1);
      await expect(mk.locator('.spark-slot')).toHaveCount(0);
      await expect(accounts(page).locator('.account-group').filter({ hasText: 'Marketable securities' }).locator('svg.spark')).toHaveCount(0);
    });
    test('fewer than two points: the slot is kept, nothing is drawn  [red if: the slot is dropped or a line is drawn]', async ({ page }) => {
      await open(page);
      for (const n of [N.savings, N.never]) {
        await expect(row(page, n).locator('.spark-slot'), n).toHaveCount(1);
        await expect(spark(row(page, n)), n).toHaveCount(0);
      }
    });
    test('the 1 year tab redraws each line over the year  [red if: the rows keep the month\'s series]', async ({ page }) => {
      await open(page);
      await page.getByRole('main').getByRole('tab').filter({ hasText: '1 year' }).click();
      await expect(spark(row(page, N.checking))).toHaveAttribute('aria-label', `Balance, ${rangeText(12)}: from $1,000.00 to $870.00`);
    });
    test('each fed row says when it was last fed, with the exact moment in its time element  [red if: the words, the datetime or the title differ]', async ({ page }) => {
      await open(page);
      const t = row(page, N.checking).locator('.fed time');
      await expect(t).toHaveText('Fed 16 hours ago');
      const dt = Date.parse((await t.getAttribute('datetime'))!);
      expect(Math.abs(dt - (Date.parse(ids().seededAt) - 16 * 3_600_000 - 60_000)), 'the batch\'s finish time').toBeLessThan(120_000);
      await expect(t).toHaveAttribute('title', /^Last fed [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{2}:\d{2} UTC$/);
      await expect(row(page, N.savings).locator('.fed time')).toHaveText('Fed 2 hours ago');
      await expect(row(page, N.never).locator('.fed')).toHaveText('Not fed yet');
      for (const g of ['Cash and cash equivalents', 'Marketable securities']) await expect(row(page, N.brokerage, g).locator('.fed time'), g).toHaveText('Fed 16 hours ago');
    });
    test('a stale feed: full ink, semibold, after a warning icon, and the reason in its title  [red if: stale is told by colour alone or the reason is missing]', async ({ page }) => {
      await open(page);
      const f = row(page, N.stale).locator('.fed');
      await expect(f).toHaveClass(/\bis-stale\b/);
      await expect(f.locator('time')).toHaveText('Fed 9 days ago');
      await expect(f.locator('time')).toHaveAttribute('title', new RegExp(`^Last fed .+ UTC\\. ${esc(ATTENTION)}$`));
      await expect(f.locator('svg')).toHaveCount(1);
      expect(Number(await f.evaluate((el) => getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(600);
      // a fresh row is neither
      await expect(row(page, N.checking).locator('.fed')).not.toHaveClass(/\bis-stale\b/);
      await expect(row(page, N.checking).locator('.fed svg')).toHaveCount(0);
    });
    test('a row no feed covers has no fed line: the hand-made card  [red if: a hand-added account says Fed or Not fed yet]', async ({ page }) => {
      await open(page);
      const h = row(page, N.hand, 'Credit cards');
      await expect(h).toHaveCount(1);
      await expect(h.locator('.fed')).toHaveCount(0);
      await expect(h).not.toContainText(/Fed|Not fed/);
    });
    test('the line sits between the name and the balance, 80 by 24  [red if: the slot moves or changes size]', async ({ page }) => {
      await open(page);
      const r = row(page, N.checking);
      const [name, slot, bal] = await Promise.all([r.locator('.name').boundingBox(), r.locator('.spark-slot').boundingBox(), r.locator('.balance').boundingBox()]);
      expect(slot!.x).toBeGreaterThanOrEqual(name!.x + name!.width - 1);
      expect(slot!.x + slot!.width).toBeLessThanOrEqual(bal!.x + 1);
      expect(Math.round(slot!.width)).toBe(80);
      expect(Math.round(slot!.height)).toBe(24);
    });
  });

  test.describe(`#rows as ${who} at 390 (phone)`, () => {
    test.use({ ...state(who), viewport: { width: 390, height: 844 } });

    test('the line takes its own line under the name and figures, the row\'s full width, 24 tall  [red if: it shares the name\'s line or is cut short]', async ({ page }) => {
      await open(page);
      for (const n of [N.checking, N.stale]) {
        const r = row(page, n);
        const [box, name, bal, slot] = await Promise.all([r.boundingBox(), r.locator('.name').boundingBox(), r.locator('.balance').boundingBox(), r.locator('.spark-slot').boundingBox()]);
        expect(slot!.y, `${n}: under the name`).toBeGreaterThanOrEqual(name!.y + name!.height - 1);
        expect(slot!.y, `${n}: under the balance`).toBeGreaterThanOrEqual(bal!.y + bal!.height - 1);
        expect(Math.round(slot!.height), n).toBe(24);
        expect(slot!.width, `${n}: the row's full width`).toBeGreaterThanOrEqual(box!.width * 0.75);
      }
    });
    test('names wrap and are never cut; amounts never wrap  [red if: a name ends in an ellipsis or is clipped, or a balance breaks]', async ({ page }) => {
      await open(page);
      const name = row(page, N.stale).locator('.name');
      await expect(name).toHaveText(N.stale);
      const m = await name.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight, lh: parseFloat(getComputedStyle(el).lineHeight) || 20, h: el.getBoundingClientRect().height, to: getComputedStyle(el).textOverflow }));
      expect(m.sw, 'no horizontal clip').toBeLessThanOrEqual(m.cw + 1);
      expect(m.sh, 'no vertical clip').toBeLessThanOrEqual(m.ch + 1);
      expect(m.h, 'the long name wraps onto a second line').toBeGreaterThan(m.lh * 1.5);
      for (const n of [N.stale, N.checking]) {
        const b = row(page, n).locator('.balance');
        const h = await b.evaluate((el) => ({ h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight) || 20 }));
        expect(h.h, `${n}: one line`).toBeLessThan(h.lh * 1.5);
      }
    });
    test('the fed line and the stale mark hold at phone width  [red if: a line is dropped on a phone]', async ({ page }) => {
      await open(page);
      await expect(row(page, N.checking).locator('.fed time')).toHaveText('Fed 16 hours ago');
      await expect(row(page, N.stale).locator('.fed')).toHaveClass(/\bis-stale\b/);
      await expect(row(page, N.hand, 'Credit cards').locator('.fed')).toHaveCount(0);
      await expect(spark(row(page, N.checking))).toBeVisible();
    });
  });
}
