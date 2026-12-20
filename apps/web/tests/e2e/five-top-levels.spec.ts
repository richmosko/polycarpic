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
});
