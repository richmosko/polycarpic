// POLY-65: Bank categories on the Rules page under Transactions (DESIGN styled-screens/rules.html at 5449d4f7, c79b9929; ruling Addenda 7 to 9) and
// the blocked card on For review. Books are chart-fixtures.ts's. The drawn texts and names are the contract; selectors live in SEL.
// Titles end [red if: <mutation>]. Red until the page exists. Cases run in file order and build on each other.
import { expect, type Page } from '@playwright/test';
import { base, seed, test, typeToFind } from './support.ts';
import type { SeededChart } from './chart-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/chart-${who}.json` });
const ids = () => seed<SeededChart>('chart.json');
const SEL = {
  table: (p: Page) => p.getByRole('table', { name: /bank.s categories and the category each suggests/i }),
  row: (p: Page, bank: string) => SEL.table(p).getByRole('row').filter({ has: p.getByRole('rowheader').filter({ hasText: bank }) }),
  // frontend-65's names: the picker is a combobox labelled `Suggest this category: <bank category>`; its options are in a listbox, the first is `Not mapped: suggest nothing`
  picker: (p: Page, bank: string) => p.getByRole('combobox', { name: `Suggest this category: ${bank}` }),
};
async function open(page: Page, entity: string): Promise<void> {
  await page.goto(`${base}/transactions/rules?entity=${entity}`);
  await page.waitForLoadState('networkidle');
}
const puts = (page: Page, entity: string) => {
  const got: number[] = [];
  page.on('response', (r) => { if (r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/v1/entities/${entity}/provider-categories`) got.push(r.status()); });
  return got;
};
const BANK = (key: string) => key; // the bank's own text is shown as it was sent

test.describe.configure({ mode: 'default' });

test.describe('an owner reads and maps the bank categories', () => {
  test.use(state('owner'));
  test('the table lists each bank category once with its waiting count and its mapped account; the sidebar keeps Transactions current  [red if: a pair repeats, or a count is the posted rows]', async ({ page }) => {
    const { person, mapped, unmapped } = ids();
    await open(page, person);
    await expect(page.getByRole('heading', { name: 'Bank categories' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Transactions' }).getByRole('link', { name: 'Rules' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('link', { name: 'Transactions', exact: true }).first()).toBeVisible();
    const side = page.getByRole('navigation', { name: 'Main' }).locator('a[aria-current="page"]');
    await expect(side).toHaveCount(1);
    await expect(side).toHaveAttribute('aria-label', 'Transactions');
    const m = SEL.row(page, BANK(mapped.bank));
    await expect(m).toHaveCount(1);
    await expect(m).toContainText(`${mapped.waiting} waiting`);
    await expect(SEL.picker(page, mapped.bank)).not.toContainText(`${mapped.number}`); // POLY-262 layout B: names only
    await expect(SEL.picker(page, mapped.bank)).toContainText(mapped.name);
    await expect(SEL.row(page, unmapped.bank)).toContainText(`${unmapped.waiting} waiting`);
    await expect(SEL.row(page, unmapped.bank)).toContainText('Not mapped');
  });
  test('mapping an unmapped category: the PUT answers 200 and the row shows the account  [red if: the PUT is not made, or the list is not re-read]', async ({ page }) => {
    const { person, unmapped, other } = ids();
    await open(page, person);
    const sentPuts = puts(page, person);
    await SEL.picker(page, unmapped.bank).click();
    await typeToFind(page, other.name); // POLY-209 §5
    await page.getByRole('treeitem', { name: new RegExp(`^${other.name}(?:, \\d+ \\w+)?$`) }).click();
    await expect.poll(() => sentPuts).toEqual([200]);
    await expect(SEL.picker(page, unmapped.bank)).toContainText(other.name);
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(SEL.picker(page, unmapped.bank)).toContainText(other.name);
  });
  test('a refused save (422 bad_account) says so under the row, and the picker goes back to what is saved  [red if: the refusal is swallowed, or the picker keeps the unsaved choice]', async ({ page }) => {
    const { person, mapped, other } = ids();
    await open(page, person);
    await page.route(`**/api/v1/entities/${person}/provider-categories`, async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback();
      await route.fulfill({ status: 422, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify({ code: 'bad_account' }) });
    });
    await SEL.picker(page, mapped.bank).click();
    await typeToFind(page, other.name); // POLY-209 §5
    await page.getByRole('treeitem', { name: new RegExp(`^${other.name}(?:, \\d+ \\w+)?$`) }).click();
    const alert = SEL.row(page, mapped.bank).getByRole('alert');
    await expect(alert).toContainText(`Not saved. ${other.number} ${other.name} can’t be used as a category`);
    await expect(alert).toContainText(`this row still suggests ${mapped.number} ${mapped.name}`);
    await expect(alert).toContainText('Choose another category.');
    await expect(SEL.picker(page, mapped.bank)).toContainText(mapped.name);
  });
});

test.describe('a viewer reads and cannot change', () => {
  test.use(state('viewer'));
  test('the table is text: no picker, and the viewer note  [red if: a picker is offered]', async ({ page }) => {
    const { person, mapped } = ids();
    await open(page, person);
    await expect(page.getByText(/You can view how .* maps the bank.s categories/)).toBeVisible();
    await expect(page.getByRole('combobox', { name: /^Suggest this category: / })).toHaveCount(0);
    await expect(SEL.row(page, mapped.bank)).toContainText(mapped.name);
  });
});

test.describe('the blocked card on For review', () => {
  test.use(state('owner'));
  // card_account_missing: a card with no liability account loads blocked with its own words. The row is selectable by design (bulk Post skips it and
  // names it in the caution line); it offers no Post of its own.
  test('the row on a card without a liability account says so, is selectable, and offers no Post  [red if: it reads as an unlinked account, or offers Post]', async ({ page }) => {
    const { person, card } = ids();
    await page.goto(`${base}/transactions?entity=${person}`);
    await page.waitForLoadState('networkidle');
    const row = page.locator('.draft-row').filter({ hasText: card.payee });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('has no liability account');
    await expect(row.getByRole('checkbox')).toBeEnabled();
    await expect(row.getByRole('button', { name: /^Post/ })).toHaveCount(0);
    await row.getByRole('checkbox').check();
    // nothing ready: the bulk Post offers no entry, and the caution line names this row with its reason
    await expect(page.getByRole('button', { name: 'Post 0 entries' })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#bulk-note-ready')).toContainText(card.payee);
    await expect(page.locator('#bulk-note-ready')).toContainText('liability account');
  });
});

// A plain map, remap, clear, map-again check on one row with no reload. The fault of 543c45d0 (a second save sent the old mapVersion) needs a window Playwright
// cannot open (save 2 after invalidateAll returns, before the streamed bank promise resolves), so that guard is the unit test versionFor in bank.test.ts (65d44e2e). The database side (audit count, the last choice stored) is chart-routes' and chart-provider-category's.
test.describe('saving one bank category several times without a reload', () => {
  test.use(state('owner'));
  test('map, remap, clear to Not mapped, map again: each save is a 200, no stale line appears, and the list ends on the last choice  [red if: a later save sends the old version and answers 409 stale]', async ({ page }) => {
    const { person, rapid, other, mapped } = ids();
    await open(page, person);
    const sent = puts(page, person);
    // POLY-209 §5: type before an account option; "Not mapped" is the picker's own choice, not an account, so nothing is typed for it
    const pick = async (name: RegExp) => { await SEL.picker(page, rapid.bank).click(); if (!/Not mapped/.test(name.source)) await typeToFind(page, name); await page.getByRole('treeitem', { name }).click(); };
    await pick(new RegExp(`^${other.name}(?:, \\d+ \\w+)?$`));
    await pick(new RegExp(`^${mapped.name}(?:, \\d+ \\w+)?$`));
    await pick(/^Not mapped/);
    await pick(new RegExp(`^${other.name}(?:, \\d+ \\w+)?$`));
    await expect.poll(() => sent.length).toBe(4);
    await expect(page.getByText(/Changed by someone else a moment ago/)).toHaveCount(0);
    expect(sent, 'no save was refused').toEqual([200, 200, 200, 200]);
    await expect(SEL.picker(page, rapid.bank)).toContainText(other.name);
    // the server's own list agrees with the last choice, read with the page's session
    const list = await page.request.get(`${base}/api/v1/entities/${person}/provider-categories`);
    expect(list.status()).toBe(200);
    const item = (await list.json()).items.find((i: { providerCategory: string }) => i.providerCategory === rapid.bank);
    expect(item.map.account.number).toBe(other.number);
  });
});
