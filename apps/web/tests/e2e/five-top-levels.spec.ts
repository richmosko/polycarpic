// POLY-243 acceptance: the chart's five top levels on the running server. Books: gl-fixtures.ts's Register Trust (bare, with posted living
// expenses), as the review owner. The picker's Expenses caption and the paths from the group are pinned in chart-templates.spec.ts (combo-cap,
// "never Expenses ›") and transactions.spec.ts (EXPENSES); this file holds the chart's shape and the Expenses total. Titles end [red if: <mutation>].
import { expect, type Page } from '@playwright/test';
import { base, expandAll, seed, test } from './support.ts';
import type { SeededGl } from './gl-fixtures.ts';

const ids = () => seed<SeededGl>('gl.json');
async function chart(page: Page): Promise<void> {
  await page.goto(`${base}/general-ledger?entity=${ids().entity}`);
  await page.waitForLoadState('networkidle');
  await expandAll(page);
}
const table = (p: Page) => p.getByTestId('category-table');
const row = (p: Page, number: string) => table(p).getByRole('row').filter({ has: p.getByRole('rowheader', { name: new RegExp(`^${number}\\b`) }) });
/** A figure's value in cents, read from its digits; a parenthesised figure is negative. */
const cents = (text: string): number => {
  const digits = text.replace(/[^\d.]/g, '');
  const v = Math.round(Number(digits) * 100);
  return /\(|−|-/.test(text) ? -v : v;
};

test.describe('POLY-243: five top levels on the chart', () => {
  test.use({ storageState: 'tests/e2e/.auth/rev-owner.json' });

  test('the top levels are Assets, Liabilities, Equity, Income and Expenses; the three expense groups sit under Expenses with their short names, in number order  [red if: a group is still a top level, or keeps its long name]', async ({ page }) => {
    await chart(page);
    const tops = await table(page).locator('tr.bg-muted\\/50').getByRole('rowheader').allTextContents();
    expect(tops.map((t) => t.trim().split(/\s/)[0])).toEqual(['1000', '2000', '3000', '4000', '5000']);
    await expect(row(page, '5000')).toContainText('Expenses');
    const groups = table(page).locator('tr.cat-subgroup');
    await expect(groups).toHaveCount(3);
    const names = (await groups.allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim());
    expect(names[0]).toMatch(/^5010 Investment expenses/);
    expect(names[1]).toMatch(/^6000 Deductible expenses/);
    expect(names[2]).toMatch(/^7000 Non-deductible expenses/);
    const numbers = (await table(page).getByRole('rowheader').allTextContents()).map((t) => t.trim().split(/\s/)[0]!);
    expect(numbers).toEqual([...numbers].sort());
    expect(numbers.indexOf('5000')).toBeLessThan(numbers.indexOf('5010'));
  });

  test('Expenses carries a total equal to its three groups, and it is not zero here  [red if: Expenses draws no figure, or a figure that is not the sum]', async ({ page }) => {
    await chart(page);
    const fig = async (n: string) => cents((await row(page, n).getByTestId('balance').textContent()) ?? '');
    await expect(row(page, '5000').getByTestId('balance')).toHaveCount(1);
    const total = await fig('5000');
    const parts = [await fig('5010'), await fig('6000'), await fig('7000')];
    expect(total).not.toBe(0);
    expect(total).toBe(parts.reduce((a, b) => a + b, 0));
  });

  test('Expenses offers no Add account and no actions menu; a group under it still offers Add account  [red if: an account can be added straight under Expenses, or the groups lose theirs]', async ({ page }) => {
    await chart(page);
    await expect(page.getByRole('button', { name: /^Add an account under 5000 / })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Actions for 5000 / })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Add an account under 7000 / })).toHaveCount(1);
  });

  // POLY-239, ruling K1 @ da646413d: the first level under a top level is one step in, each deeper level one more; the number never moves.
  for (const [vp, step] of [[{ width: 1280, height: 800 }, 42], [{ width: 390, height: 844 }, 12]] as const) test(`POLY-239 at ${vp.width}: names step ${step}px a level from the top level, the first level included; every number keeps one left edge  [red if: the first level sits level with Assets, or a number moves]`, async ({ page }) => {
    await page.setViewportSize(vp);
    await chart(page);
    // 5000 Expenses (a top level) › 7000 Non-deductible expenses › Groceries
    const rowOf = (n: string) => (/^\d/.test(n) ? row(page, n) : table(page).getByRole('row').filter({ has: page.getByRole('link', { name: n, exact: true }) }));
    const chain = ['5000', '7000', ids().groceries.name];
    const nameX = async (n: string) => rowOf(n).locator('td').first().evaluate((td) => {
      const w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.textContent?.trim() && !t.parentElement?.closest('button, .sr-only') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
      const t = w.nextNode();
      if (!t) return NaN;
      const r = document.createRange();
      r.selectNodeContents(t);
      return r.getBoundingClientRect().x;
    });
    const xs = [];
    for (const n of chain) xs.push(await nameX(n));
    expect(Math.round(xs[1]! - xs[0]!), '7000 is one step in from Expenses').toBe(step);
    expect(Math.round(xs[2]! - xs[1]!), 'Groceries one more').toBe(step);
    const nums = await table(page).getByRole('rowheader').evaluateAll((hs) => hs.filter((h) => (h as HTMLElement).offsetParent !== null).map((h) => Math.round(h.getBoundingClientRect().x)));
    expect(new Set(nums).size, 'one left edge for every number').toBe(1);
  });
});
