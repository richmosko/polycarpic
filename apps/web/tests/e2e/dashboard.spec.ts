// POLY-63: the per-entity dashboard on the running server. Words and figures come from DESIGN §5.2 (#dashboard-book, the seed-less table)
// @ 984664e8 and be1c0a3d and the frames styled-screens/dashboard.html #book, #no-accounts(-viewer), #no-entries(-viewer) @ 2771ec25, never
// from the built page. Figures are worked out from dashboard-fixtures.ts. Titles end [red if: <wrong build>].
import { expect, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import { DASH_NAMES, type SeededDash } from './dashboard-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/dash-${who}.json` });
const ids = () => seed<SeededDash>('dashboard.json');
const BASIS = 'At book value: the ledger’s cost basis from posted entries, not market value.';
const CHART_EMPTY = 'The chart starts with the first posted entry.';
const SUMMARY_EMPTY = 'Assets and liabilities show here once an account holds a posted entry.';
const NO_ACCOUNTS_OWNER = 'Add the bank, brokerage and credit card accounts this entity holds, and their balances show here.';
const NO_ACCOUNTS_VIEWER = 'A manager or owner of this entity adds them, and their balances show here.';
const NO_POSTED = 'No posted transactions yet.';
const NO_ENTRIES_OWNER = 'Imported transactions show here once you post them on Transactions; journal entries made by hand show once saved.';
const NO_ENTRIES_VIEWER = 'They show here once a manager or owner posts them.';
// DESIGN §5.2 @ 2081a74c (the empty-card words)
const TAX_EMPTY = 'Not set up yet. This card will show your pending tax liability, safe-harbor gap and next due date.';
const ALLOC_EMPTY = 'Not set up yet. This card will compare your actual asset allocation with your target.';

async function open(page: Page, entity: string): Promise<void> {
  await page.goto(`${base}/dashboard?entity=${entity}`);
  await page.waitForLoadState('networkidle');
}
const main = (page: Page) => page.getByRole('main');
/** A card by its drawn title. DESIGN draws no test ids; the builder's ids (lib/dashboard/*.svelte) only locate the card, and every
 *  assertion reads its text. The title itself is checked as a heading. */
const CARD_ID: Record<string, string> = { 'Net worth': 'net-worth', Accounts: 'accounts-card', Summary: 'summary-card', 'Recent activity': 'recent-activity' };
const card = (page: Page, name: string) => main(page).getByTestId(CARD_ID[name]!);

for (const who of ['owner', 'viewer'] as const) {
  test.describe(`#book as ${who}: Dash Full (a viewer sees the same figures)`, () => {
    test.use(state(who));

    test('net worth at book value, the basis line and the 1-month change  [red if: the figure is not assets minus liabilities, the basis line differs, or the change is unsigned]', async ({ page }) => {
      await open(page, ids().full);
      for (const t of ['Net worth', 'Accounts', 'Summary', 'Recent activity']) await expect(main(page).getByRole('heading', { name: t, exact: true }), t).toBeVisible();
      const hero = card(page, 'Net worth');
      await expect(hero).toContainText('$41,390.80');
      await expect(hero).toContainText(BASIS);
      await expect(hero).toContainText('▼ $84.20 (0.2%)');
      await expect(hero).toContainText('1 month change');
    });
    test('the 1 month and 1 year tabs draw the chart; its name carries the dates  [red if: a tab is missing or the chart has no accessible name]', async ({ page }) => {
      await open(page, ids().full);
      const tabs = main(page).getByRole('tab');
      await expect(tabs).toHaveText(['1 month', '1 year']);
      await expect(main(page).getByRole('img', { name: /^Net worth at book value, / })).toBeVisible();
      await tabs.filter({ hasText: '1 year' }).click();
      await expect(tabs.filter({ hasText: '1 year' })).toHaveAttribute('aria-selected', 'true');
      await expect(main(page).getByRole('img', { name: /^Net worth at book value, \w{3} \d{1,2}, \d{4} to \w{3} \d{1,2}, \d{4}$/ })).toBeVisible();
    });
    test('Accounts: nature groups with book totals, rows "Type · Institution", then Credit cards owing negative  [red if: a group, total, row or sign differs]', async ({ page }) => {
      await open(page, ids().full);
      const acc = card(page, 'Accounts');
      for (const t of ['Cash and cash equivalents', '$11,890.80', 'Primary Checking', 'Checking · Bank Y', '$9,890.80', 'Brokerage · Custodian X', '$2,000.00',
        'Marketable securities', '$30,000.00', 'Credit cards', 'Visa', 'Credit card · Bank Y', '−$500.00']) await expect(acc, t).toContainText(t);
      await expect(acc).not.toContainText('Fixed income securities');
      await expect(acc).not.toContainText('Alternative investment assets');
      const text = (await acc.innerText()).replace(/\s+/g, ' ');
      expect(text.indexOf('Cash and cash equivalents')).toBeLessThan(text.indexOf('Marketable securities'));
      expect(text.indexOf('Marketable securities')).toBeLessThan(text.indexOf('Credit cards'));
    });
    test('no price word anywhere: no EOD price, no market value but the basis line (POLY-M4)  [red if: a price label appears]', async ({ page }) => {
      await open(page, ids().full);
      const text = await main(page).innerText();
      expect(text).not.toMatch(/EOD price|Unrealized|\bPrices?\b/);
      expect(text.match(/market value/gi)?.length ?? 0, 'only in the basis line').toBe(1);
    });
    test('Summary: assets and liabilities in whole dollars, largest first  [red if: a total differs from the same read or a zero group shows]', async ({ page }) => {
      await open(page, ids().full);
      const sum = card(page, 'Summary');
      for (const t of ['Marketable securities', '$30,000', 'Cash and cash equivalents', '$11,891', 'Credit cards', '$500']) await expect(sum, t).toContainText(t);
      await expect(sum).not.toContainText('Other assets');
      await expect(sum).not.toContainText('Fixed income securities');
    });
    test('Recent activity: the grocery payment first, with its category and signed amount, linking to its entry on Transactions for this entity  [red if: the order, text, sign or link differs]', async ({ page }) => {
      await open(page, ids().full);
      const rec = card(page, 'Recent activity');
      const first = rec.getByRole('link').filter({ hasText: 'Grocery Co.' });
      await expect(first).toContainText('Groceries');
      await expect(first).toContainText('−$84.20');
      const href = new URL((await first.getAttribute('href'))!, base);
      expect(href.pathname).toBe('/transactions');
      expect([href.searchParams.get('entity'), href.searchParams.get('entry')]).toEqual([ids().full, ids().groceryEntry]);
      await expect(rec.getByTestId('activity-row').first(), 'newest first').toContainText('Grocery Co.');
      await expect(rec.getByTestId('activity-row'), 'five rows of the seven that move custodial money (DESIGN §5.2)').toHaveCount(5);
      await expect(rec.getByRole('link', { name: /All transactions/ })).toBeVisible();
    });
    test('Pending tax liability and Asset allocation render their empty cards  [red if: the words differ]', async ({ page }) => {
      await open(page, ids().full);
      await expect(main(page)).toContainText(TAX_EMPTY);
      await expect(main(page)).toContainText(ALLOC_EMPTY);
      await expect(main(page).getByRole('link', { name: /Pending tax liability/ })).toBeVisible();
      await expect(main(page).getByRole('link', { name: /Asset allocation/ })).toBeVisible();
    });
    test('the page shows no member\'s name: not the owner\'s, not the viewer\'s  [red if: an actor reaches the page]', async ({ page }) => {
      await open(page, ids().full);
      const text = await main(page).innerText();
      for (const n of Object.values(DASH_NAMES)) expect(text).not.toContain(n);
    });
    test('More holds Refresh, which re-reads the page  [red if: no Refresh, or it reads nothing]', async ({ page }) => {
      await open(page, ids().full);
      await page.getByRole('button', { name: 'More actions' }).click();
      const reread = page.waitForRequest((r) => r.url().includes('/dashboard/__data.json'));
      await page.getByRole('menuitem', { name: 'Refresh' }).click();
      await reread;
      await expect(card(page, 'Net worth')).toContainText('$41,390.80');
    });
  });
}

test.describe('a viewer has no write control (criterion 9)', () => {
  test.use(state('viewer'));
  test('on Dash Full, Dash Empty and Dash Zero: no button or link that adds, posts, edits or removes  [red if: a write control is drawn for a viewer]', async ({ page }) => {
    for (const e of [ids().full, ids().empty, ids().zero]) {
      await open(page, e);
      await expect(main(page).getByRole('button', { name: /add|new|create|post|edit|delete|remove|go to/i }), e).toHaveCount(0);
      await expect(main(page).getByRole('link', { name: /add|new|create|go to/i }), e).toHaveCount(0);
    }
  });
});

test.describe('the seat rule (criterion 9)', () => {
  test.use(state('viewer'));
  test('asking for ?entity=<an entity the viewer holds no seat on> draws a dashboard of the viewer\'s own and no figure or name of it, never 403 or Page not found  [red if: the foreign entity leaks or the page refuses]', async ({ page }) => {
    const res = await page.goto(`${base}/dashboard?entity=${ids().other}`);
    expect(res?.status()).toBe(200);
    await page.waitForLoadState('networkidle');
    await expect(card(page, 'Net worth')).toBeVisible();
    const html = await page.content();
    for (const s of ['98,765.43', '98765.43', 'XCANARY', 'Dash Other']) expect(html, s).not.toContain(s);
    await expect(page.getByText('Page not found')).toHaveCount(0);
  });
});

test.describe('a parent with its own accounts (criterion 1)', () => {
  test.use(state('owner'));
  test('Dash Home, a Household, shows the ordinary dashboard of its own account only, though its owner also holds Dash Full (seceng F1)  [red if: another entity\'s accounts, totals or rows reach it]', async ({ page }) => {
    await open(page, ids().home);
    await expect(card(page, 'Net worth')).toContainText('$7,000.00');
    const acc = card(page, 'Accounts');
    await expect(acc).toContainText('Home Checking');
    for (const t of ['Primary Checking', 'XCANARY', 'Zero Checking']) await expect(acc).not.toContainText(t);
    // seceng F1: the owner holds Dash Full and Dash Home; nothing of Full's may reach Home's cards
    await expect(card(page, 'Accounts')).not.toContainText('Marketable securities');
    await expect(card(page, 'Accounts')).not.toContainText('Credit cards');
    await expect(card(page, 'Summary')).not.toContainText('$30,000');
    for (const t of ['Grocery Co.', 'Corner Shop', 'Book Store']) await expect(card(page, 'Recent activity')).not.toContainText(t);
  });
  // design-check.md D2 (DESIGN § Delta coloring): Home's one entry is older than a month, so its change is exactly $0.00
  test('a change of exactly $0.00 reads in muted ink with no arrow (design check D2)  [red if: it takes the foreground, positive or negative ink]', async ({ page }) => {
    await open(page, ids().home);
    const change = page.getByTestId('net-worth-change');
    await expect(change).toHaveText('$0.00 (0.0%) 1 month change');
    await expect(change).toHaveClass(/(^|\s)text-muted-foreground(\s|$)/);
    await expect(change).not.toHaveClass(/text-positive|text-destructive/);
  });
});

// The seed-less states (DESIGN §5.2 "Dashboard with nothing to sum"; frames #no-accounts, #no-entries and their -viewer forms @ 2771ec25).
for (const who of ['owner', 'viewer'] as const) {
  test.describe(`nothing to sum as ${who}`, () => {
    test.use(state(who));
    test(`no accounts (#no-accounts${who === 'viewer' ? '-viewer' : ''}): $0.00, the basis line, no change line, no tabs, the chart box and every empty card  [red if: a card is missing, a word differs or the page errors]`, async ({ page }) => {
      const res = await page.goto(`${base}/dashboard?entity=${ids().empty}`);
      expect(res?.status()).toBe(200);
      await page.waitForLoadState('networkidle');
      const hero = card(page, 'Net worth');
      await expect(hero).toContainText('$0.00');
      await expect(hero).toContainText(BASIS);
      await expect(hero).not.toContainText('1 month change');
      await expect(main(page).getByRole('tab')).toHaveCount(0);
      await expect(main(page)).toContainText(CHART_EMPTY);
      const acc = card(page, 'Accounts');
      await expect(acc).toContainText('No accounts yet.');
      await expect(acc).toContainText(who === 'owner' ? NO_ACCOUNTS_OWNER : NO_ACCOUNTS_VIEWER);
      await expect(acc).not.toContainText(who === 'owner' ? NO_ACCOUNTS_VIEWER : NO_ACCOUNTS_OWNER);
      await expect(acc.getByRole('link', { name: 'Go to Custodial Accounts' }).or(acc.getByRole('button', { name: 'Go to Custodial Accounts' }))).toHaveCount(who === 'owner' ? 1 : 0);
      await expect(card(page, 'Summary')).toContainText(SUMMARY_EMPTY);
      const rec = card(page, 'Recent activity');
      await expect(rec).toContainText(NO_POSTED);
      await expect(rec).not.toContainText(NO_ENTRIES_OWNER);
      await expect(rec).not.toContainText(NO_ENTRIES_VIEWER);
      await expect(main(page)).toContainText(TAX_EMPTY);
      await expect(main(page)).toContainText(ALLOC_EMPTY);
    });
    test(`accounts, no posted entries (#no-entries${who === 'viewer' ? '-viewer' : ''}): every group and row at $0.00, Credit cards at $0.00, the Recent activity copy for the role  [red if: a zero row is dropped, a word differs or the page errors]`, async ({ page }) => {
      const res = await page.goto(`${base}/dashboard?entity=${ids().zero}`);
      expect(res?.status()).toBe(200);
      await page.waitForLoadState('networkidle');
      await expect(card(page, 'Net worth')).toContainText('$0.00');
      await expect(card(page, 'Net worth')).not.toContainText('1 month change');
      await expect(main(page).getByRole('tab')).toHaveCount(0);
      await expect(main(page)).toContainText(CHART_EMPTY);
      const acc = card(page, 'Accounts');
      for (const t of ['Cash and cash equivalents', 'Zero Checking', 'Checking · Bank Y', 'Zero Brokerage', 'Brokerage · Custodian X', 'Credit cards', 'Zero Visa', 'Credit card · Bank Y']) await expect(acc, t).toContainText(t);
      await expect(acc).not.toContainText('No accounts yet.');
      await expect(acc).not.toContainText('−$');
      await expect(card(page, 'Summary')).toContainText(SUMMARY_EMPTY);
      const rec = card(page, 'Recent activity');
      await expect(rec).toContainText(NO_POSTED);
      await expect(rec).toContainText(who === 'owner' ? NO_ENTRIES_OWNER : NO_ENTRIES_VIEWER);
      await expect(rec.getByRole('link', { name: 'Go to Transactions' }).or(rec.getByRole('button', { name: 'Go to Transactions' }))).toHaveCount(who === 'owner' ? 1 : 0);
    });
  });
}
