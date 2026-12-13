// POLY-108 (arch-ruling.md 5 and 9.1; DESIGN styled-screens/custodial-accounts.html, states #empty, #empty-viewer, #no-prices, #viewer):
// the Custodial Accounts page on the running server. The drawn texts are the contract; DESIGN draws no test ids, so everything is found by
// role and text. Titles end [red if: <mutation>]. Red today: the page has no loader, so it draws none of the figures.
import { expect, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import { FIGURES, type SeededCustodial } from './custodial-fixtures.ts';

const rx = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); // a figure as a literal pattern: its $ and . are not regex syntax
const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/cus-${who}.json` });
const ids = () => seed<SeededCustodial>('custodial.json');
const PRICES = 'Prices are not available yet, so market value and Unrealized show only for accounts that hold cash alone.';
const EMPTY_OWNER = 'Add the first with New account.'; // POLY-192: the owner's empty card points at the control
const EMPTY_VIEWER = 'An owner or manager of this entity adds them.';

async function open(page: Page, entity: string, cookie?: string): Promise<void> {
  if (cookie) await page.context().addCookies([{ name: 'custodial:group', value: cookie, url: base }]);
  await page.goto(`${base}/custodial-accounts?entity=${entity}`);
  await page.waitForLoadState('networkidle');
}
/** No control anywhere on the page creates, edits or syncs an account: the page has no action this loop (arch-ruling 5). */
async function expectNoActions(page: Page, where: string): Promise<void> {
  const main = page.getByRole('main');
  await expect(main.getByRole('button', { name: /new|add|create|sync|refresh|unlink|edit/i }), where).toHaveCount(0);
  await expect(main.getByRole('link', { name: /new|add|create/i }), where).toHaveCount(0);
  await expect(main.getByRole('textbox'), `${where}: no full-number input`).toHaveCount(0);
}

test.describe('#empty and #empty-viewer', () => {
  test.describe('an owner', () => {
    test.use(state('owner'));
    test('sees the title and the empty card ending "Add the first with New account."  [red if: the paragraph differs]', async ({ page }) => {
      await open(page, ids().empty);
      await expect(page.getByRole('heading', { name: 'All custodial accounts' })).toBeVisible();
      await expect(page.getByText(EMPTY_OWNER)).toBeVisible();
      await expect(page.getByText(EMPTY_VIEWER)).toHaveCount(0);
    });
    test('an entity holding only a tax authority reads as empty  [red if: tax authorities count toward the page]', async ({ page }) => {
      await open(page, ids().taxOnly);
      await expect(page.getByText(EMPTY_OWNER)).toBeVisible();
      await expect(page.getByText('IRS', { exact: true })).toHaveCount(0);
    });
  });
  test.describe('a viewer', () => {
    test.use(state('viewer'));
    test('is told who adds accounts  [red if: the viewer gets the owner copy]', async ({ page }) => {
      await open(page, ids().empty);
      await expect(page.getByText(EMPTY_VIEWER)).toBeVisible();
      await expect(page.getByText(EMPTY_OWNER)).toHaveCount(0);
      await expectNoActions(page, 'viewer, empty');
    });
  });
});

for (const who of ['owner', 'viewer'] as const) {
  test.describe(`#no-prices as ${who} (the viewer's page is identical: no action to hide)`, () => {
    test.use(state(who));

    test('the totals card: book and cash summed over assets, market and Unrealized dashes, the prices line, the owed line  [red if: a card is in the book total, owed is absolute, net is of market, or a figure is a float]', async ({ page }) => {
      await open(page, ids().full);
      const totals = page.getByRole('main');
      await expect(totals.getByText(FIGURES.totalsBook).first()).toBeVisible();
      await expect(totals.getByText(FIGURES.totalsCash).first()).toBeVisible();
      await expect(totals.getByText(PRICES)).toBeVisible();
      await expect(totals.getByText(new RegExp(`Owed on credit cards\\s*${rx(FIGURES.owed)}`))).toBeVisible();
      await expect(totals.getByText(new RegExp(`net book value\\s*${rx(FIGURES.net)}`))).toBeVisible();
      if (who === 'viewer') await expectNoActions(page, 'viewer, full'); // the owner has New account (POLY-192)
    });

    test('by institution (the default): groups by book value, a group holding non-cash shows a dash for market, a cash-only group keeps it, the card nets into its group  [red if: sorted by name, market shown for the brokerage, or the card dropped from its group]', async ({ page }) => {
      await open(page, ids().full);
      const heads = await page.getByRole('heading', { level: 2 }).allTextContents();
      const order = heads.map((h) => h.trim()).filter((h) => /^(Custodian X|Bank Y|Coinbase)/.test(h)).map((h) => h.split(/\s+\d/)[0]);
      expect(order).toEqual(['Custodian X', 'Bank Y', 'Coinbase']);
      const bank = page.locator('section').filter({ has: page.getByRole('heading', { name: /^Bank Y/ }) });
      await expect(bank.getByText('2 accounts').first()).toBeVisible();
      await expect(bank.getByText('$16,430.75').first()).toBeVisible(); // 17,634.75 less 1,204.00: market and book
      await expect(bank.getByText('−$1,204.00').first()).toBeVisible();
      const custodianX = page.locator('section').filter({ has: page.getByRole('heading', { name: /^Custodian X/ }) });
      await expect(custodianX.getByText('$200,110.00').first()).toBeVisible();
      await expect(custodianX.getByText('$13,504.98').first()).toBeVisible();
    });

    test('each account shows its name, then ··mask when on file, then the institution; the wallet has no mask; no link-health badge, and a chevron on every card  [red if: a full number, an unmasked tail, a link-health badge, or a card without its chevron]', async ({ page }) => {
      await open(page, ids().full);
      const main = page.getByRole('main');
      await expect(main.getByText('··1234').locator('visible=true')).toHaveCount(1); // the phone line carries the mask too (design check, phone ruling): hidden at this width
      await expect(main.getByText('··4821').locator('visible=true')).toHaveCount(1); // the phone line carries the mask too (design check, phone ruling): hidden at this width
      await expect(main.getByText('··2208').locator('visible=true')).toHaveCount(1); // the phone line carries the mask too (design check, phone ruling): hidden at this width
      const wallet = main.locator('article, li, div').filter({ hasText: 'Crypto Wallet' }).filter({ hasText: 'Coinbase' }).last();
      await expect(wallet.getByText(/··/)).toHaveCount(0);
      // design spec, Custodial accounts and their feeds: every custodial card has details, so every card has the chevron
      await expect(main.getByRole('button', { name: /details/i })).toHaveCount(await main.locator('[data-testid="custodial-card"]').count());
      expect(await main.locator('[data-testid="custodial-card"]').count()).toBeGreaterThan(0);
      await expect(main.getByText(/reconcil|link (health|expired|stale)/i)).toHaveCount(0); // the badges
      expect(await main.innerText()).not.toMatch(/(?<![\d.,])\d{9,}(?![\d.,])/); // no long digit run: a full account number never reaches the page
    });

    test('group by: Account type shows the type groups in the fixed order, the choice survives a reload, and a bad cookie gives Institution  [red if: the cookie is not written, is read per request wrong, or any value is trusted]', async ({ page }) => {
      await open(page, ids().full);
      await page.getByRole('radio', { name: 'Account type' }).or(page.getByRole('button', { name: 'Account type' })).first().click();
      await expect(page.getByRole('heading', { level: 2, name: /^Checking/ })).toBeVisible();
      const types = (await page.getByRole('heading', { level: 2 }).allTextContents()).map((h) => h.trim().split(/\s+\d/)[0]).filter((h) => /^(Checking|Savings|Brokerage|Crypto exchanges|Credit cards)$/.test(h!));
      expect(types).toEqual(['Checking', 'Brokerage', 'Crypto exchanges', 'Credit cards']);
      const cookie = (await page.context().cookies()).find((c) => c.name === 'custodial:group');
      expect(cookie?.value).toBe('type');
      expect(cookie?.path).toBe('/');
      await page.reload();
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('heading', { level: 2, name: /^Checking/ })).toBeVisible();
      await page.context().addCookies([{ name: 'custodial:group', value: 'x', url: base }]);
      await page.reload();
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('heading', { level: 2, name: /^Custodian X/ })).toBeVisible();
    });
  });
}

test.describe('no secrets in the page', () => {
  test.use(state('viewer'));
  test('the HTML and the page data carry the mask and no row columns  [red if: createdAt, an id of another entity or a full-number field is serialised]', async ({ page }) => {
    await open(page, ids().full);
    const html = await page.content();
    for (const bad of ['createdAt', 'created_at', 'accountNumber', 'number_mask', 'full_number']) expect(html, bad).not.toContain(bad);
    const data = await page.request.get(`${base}/custodial-accounts/__data.json?entity=${ids().full}`);
    expect(data.status()).toBe(200);
    const text = await data.text();
    for (const bad of ['createdAt', 'created_at', 'accountNumber', 'number_mask']) expect(text, `data: ${bad}`).not.toContain(bad);
  });
});
