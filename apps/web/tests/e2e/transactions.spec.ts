// POLY-191: Transactions, For review and Posted, on the running server (DESIGN § Reviewing and posting imported drafts and
// styled-screens/import-review.html; seceng D58, tests 44 to 46). The drawn texts and accessible names are the contract; apostrophes are
// typographic, written as escapes. The books are review-fixtures.ts's. Cases in `Review Trust` run in file order and build on each other.
import { expect, type Page, type Route } from '@playwright/test';
import { base, seed, test, typeToFind } from './support.ts';
import { BULK_ROWS, type SeededReview } from './review-fixtures.ts';

const state = (who: 'owner' | 'viewer' | 'lone' | 'nobody') => ({ storageState: `tests/e2e/.auth/rev-${who}.json` });
const ids = () => seed<SeededReview>('review.json');
const M = '−'; // the minus sign of a drawn amount
const D = '·';
/** The books' rule target: a category, shown as its group and name (the group root itself takes no postings). */
const EXPENSES = 'Non-deductible expenses › Office supplies'; // POLY-243 K7: the short name; the path starts at the group, never "Expenses ›"
/** Choose a line's account in the searchable category picker (the control is a combobox button, not a select). */
const chooseAccount = async (page: Page, line: number, option: RegExp) => {
  await dialog(page).getByRole('combobox', { name: `Account, line ${line}` }).click();
  await typeToFind(page, option); // POLY-209 §5: the grouped picker shows options once something is typed
  await page.getByRole('treeitem', { name: option }).click();
};

async function open(page: Page, entity: string): Promise<void> {
  await page.goto(`${base}/transactions?entity=${entity}`);
  await page.waitForLoadState('networkidle');
}
const tab = (page: Page, name: 'For review' | 'Posted') => page.getByRole('tab', { name: new RegExp(`^${name}`) });
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = (page: Page) => page.getByRole('dialog');
const select = (page: Page, row: string) => page.getByRole('checkbox', { name: `Select ${row}` });

test.describe.configure({ mode: 'default' });

test.describe('a viewer reads and cannot act', () => {
  test.use(state('viewer'));
  test('no checkbox, no Post, View in place of Review, and the draft dialog is text only  [red if: a control is hidden by CSS only for some, or offered]', async ({ page }) => {
    await open(page, ids().looks);
    await expect(page.getByText('You can view drafts in Look Trust. A manager or owner reviews and posts them.')).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await expect(button(page, /^Post /)).toHaveCount(0);
    await expect(button(page, /^Review /)).toHaveCount(0);
    await button(page, `View Jan 12 ${D} Office Supply Co., ${M}$84.20`).click();
    await expect(dialog(page).getByText('Draft', { exact: true })).toBeVisible();
    await expect(dialog(page).getByRole('combobox')).toHaveCount(0);
    await expect(dialog(page).getByRole('textbox')).toHaveCount(0);
    await expect(dialog(page).getByRole('button', { name: /Post|Save|Add line|Remove/ })).toHaveCount(0);
    await expect(dialog(page).getByRole('button', { name: 'Close' }).first()).toBeVisible();
  });
});

test.describe('an owner reviews and posts', () => {
  test.use(state('owner'));

  test('the list: both tabs with counts, the gloss, newest bank date first, a rule row offers Post and a bare row does not', async ({ page }) => {
    await open(page, ids().books);
    await expect(tab(page, 'For review')).toHaveAttribute('aria-selected', 'true');
    await expect(tab(page, 'For review')).toContainText('6');
    await expect(tab(page, 'Posted')).toContainText('0');
    await expect(page.getByText('Imported bank transactions wait here as drafts until a manager or owner posts them to the ledger.')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Select all 6' })).toBeVisible();
    await expect(button(page, `Post Jan 12 ${D} Office Supply Co., ${M}$84.20 to ${EXPENSES}`)).toBeVisible();
    await expect(button(page, `Review Jan 11 ${D} Stripe Payout, +$1,500.00`)).toBeVisible();
    await expect(button(page, new RegExp(`^Post Jan 11 ${D} Stripe Payout`))).toHaveCount(0);
    await expect(page.getByText('No suggestion: no rule for this payee, and the bank sent no category.').first()).toBeVisible();
    // a rule that points at a group root stops suggesting: its row is bare (Review, no Post) and says so
    await expect(button(page, new RegExp(`^Post Jan 10 ${D} Root Rule Co\\.`))).toHaveCount(0);
    await expect(button(page, `Review Jan 10 ${D} Root Rule Co., ${M}$3.00`)).toBeVisible();
  });

  test('inline Post: the toast names the Journal ID, the row leaves and the counts move', async ({ page }) => {
    await open(page, ids().books);
    await button(page, `Post Jan 12 ${D} Office Supply Co., ${M}$84.20 to ${EXPENSES}`).click();
    await expect(page.getByText(new RegExp(`Posted as JE-\\d{6} ${D} Office Supply Co\\. ${M}\\$84\\.20`))).toBeVisible();
    await expect(button(page, `Review Jan 12 ${D} Office Supply Co., ${M}$84.20`)).toHaveCount(0);
    await expect(tab(page, 'For review')).toContainText('5');
    await expect(tab(page, 'Posted')).toContainText('1');
    await tab(page, 'Posted').click();
    await expect(page.getByText('Office Supply Co.').first()).toBeVisible();
    await expect(page.getByText('Rhea Owner').first()).toBeVisible();
  });

  test('Save draft keeps an unbalanced change; Review shows it again and Post stays disabled with its reason', async ({ page }) => {
    await open(page, ids().books);
    await button(page, `Review Jan 11 ${D} Amazon, ${M}$42.18`).click();
    await expect(dialog(page).getByText('Review and post')).toBeVisible();
    await chooseAccount(page, 2, /^Suspense$/); // POLY-262 layout B: the name, no number
    await dialog(page).getByRole('textbox', { name: 'Debit, line 2' }).fill('40.00');
    await expect(dialog(page).getByRole('button', { name: 'Post', exact: true })).toHaveAttribute('aria-disabled', 'true');
    await expect(dialog(page).getByText('Debits and credits must match to post.')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save draft' }).click();
    await expect(page.getByText(`Draft saved ${D} Amazon ${M}$42.18`)).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await button(page, `Review Jan 11 ${D} Amazon, ${M}$42.18`).click();
    await expect(dialog(page).getByRole('textbox', { name: 'Debit, line 2' })).toHaveValue('40.00');
  });

  test('the dialog posts a new payee and makes its rule', async ({ page }) => {
    await open(page, ids().books);
    await button(page, `Review Jan 11 ${D} Stripe Payout, +$1,500.00`).click();
    await chooseAccount(page, 2, /Consulting income/);
    await dialog(page).getByRole('checkbox', { name: /^Always use .*Consulting income.* for “Stripe Payout”/ }).check();
    await dialog(page).getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page.getByText(new RegExp(`Posted as JE-\\d{6} ${D} Stripe Payout \\+\\$1,500\\.00`))).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
  });

  test('removing a rule is confirmed in place, and its rows then need an account', async ({ page }) => {
    await open(page, ids().books);
    await button(page, `Review Jan 12 ${D} Philz Coffee, ${M}$4.25`).click();
    await expect(dialog(page).getByText('Filled by the rule for “Philz Coffee”.')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Remove this rule' }).click();
    await expect(dialog(page).getByText('Remove the rule for “Philz Coffee”?')).toBeVisible();
    await expect(dialog(page).getByText('This transaction will lose the account it filled in, and will need one chosen. Posted entries don’t change.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await dialog(page).getByRole('button', { name: 'Remove rule' }).click();
    await expect(dialog(page).getByText('Filled by the rule for “Philz Coffee”.')).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(button(page, new RegExp(`^Post Jan 12 ${D} Philz Coffee`))).toHaveCount(0);
  });

  test('Post selected: a row whose rule went away since the page loaded stays, and the banner says why  [red if: it posts on the old rule]', async ({ page, context }) => {
    await open(page, ids().books);
    // another tab removes Blue Bottle's rule after this page was read
    const other = await context.newPage();
    await open(other, ids().books);
    await button(other, `Review Jan 12 ${D} Blue Bottle Coffee, ${M}$6.50`).click();
    await dialog(other).getByRole('button', { name: 'Remove this rule' }).click();
    await dialog(other).getByRole('button', { name: 'Remove rule' }).click();
    await expect(dialog(other).getByText('Filled by the rule for “Blue Bottle Coffee”.')).toHaveCount(0);
    await other.close();

    await select(page, `Jan 12 ${D} Blue Bottle Coffee`).check();
    await button(page, 'Post 1 entry').click();
    await expect(page.getByText('Nothing was posted.')).toBeVisible();
    await expect(page.getByText('changed since you loaded the page. Review it again.')).toBeVisible();
  });
});

test.describe('posting more than one part (D58; tests 44 to 46)', () => {
  test.use(state('owner'));
  type Sent = { rows: { rawTransactionId: string }[] };
  const posted = (sent: Sent, from: number) => ({ results: sent.rows.map((r, i) => ({ rawTransactionId: r.rawTransactionId, status: 'posted', journalNumber: String(from + i) })) });
  /** Every post-selected request is answered here, never by the server: `answer(part)` is 1-based. */
  async function stub(page: Page, answer: (part: number, route: Route, sent: Sent) => Promise<void>) {
    const seen: { sizes: number[]; events: string[] } = { sizes: [], events: [] };
    await page.route('**/api/v1/entities/*/drafts/post-selected', async (route) => {
      const sent = route.request().postDataJSON() as Sent;
      const part = seen.sizes.push(sent.rows.length);
      seen.events.push(`start ${part}`);
      await answer(part, route, sent);
      seen.events.push(`answer ${part}`);
    });
    return seen;
  }
  async function selectAll(page: Page) {
    await open(page, ids().bulk);
    await page.getByRole('checkbox', { name: `Select all ${BULK_ROWS}` }).check();
    await button(page, `Post ${BULK_ROWS} entries`).click();
  }

  test('test 44: parts of at most 100, each sent only after the one before it is answered  [red if: parts go in parallel]', async ({ page }) => {
    const seen = await stub(page, async (part, route, sent) => {
      await new Promise((r) => setTimeout(r, 400));
      await route.fulfill({ json: posted(sent, (part - 1) * 100 + 1) });
    });
    await selectAll(page);
    await expect(page.getByText(`Posted ${BULK_ROWS} of ${BULK_ROWS}`)).toBeVisible();
    expect(seen.sizes).toEqual([100, 100, 1]);
    expect(seen.events).toEqual(['start 1', 'answer 1', 'start 2', 'answer 2', 'start 3', 'answer 3']);
  });

  test('test 45: a 429 on part 2 stops it: part 3 is never sent and the rest were not attempted  [red if: the client carries on]', async ({ page }) => {
    const seen = await stub(page, async (part, route, sent) => {
      if (part === 1) return route.fulfill({ json: posted(sent, 1) });
      return route.fulfill({ status: 429, json: { code: 'too_many' } });
    });
    await selectAll(page);
    await expect(page.getByText('too many requests in the last minute')).toBeVisible();
    await expect(page.getByText('Posted 100 of 201 entries, JE-000001 to JE-000100.')).toBeVisible();
    await expect(page.getByText('The other 101 were not attempted; they are still here and stay selected. Wait a minute, then post them.')).toBeVisible();
    await page.waitForTimeout(1500);
    expect(seen.sizes).toEqual([100, 100]);
  });

  test('test 46: a 500 on part 1 is not retried: exactly one request  [red if: there is an automatic retry]', async ({ page }) => {
    const seen = await stub(page, async (_part, route) => route.fulfill({ status: 500, json: { code: 'failed' } }));
    await selectAll(page);
    await expect(page.getByText('Nothing was posted.')).toBeVisible();
    await expect(page.getByText('the server didn’t answer')).toBeVisible();
    await page.waitForTimeout(2500);
    expect(seen.sizes).toEqual([100]);
  });
});

// seceng's ruled entry "The non-member's page load", (c) and (d): nothing of the entity in the page as served or in its data.
/** The page's HTML and its __data.json, both 200, at ?entity=<Foreign Trust> with the hint cookie naming it too. */
async function served(page: Page, posted: boolean): Promise<[html: string, data: string]> {
  await page.context().addCookies([{ name: 'poly-entity', value: ids().foreign, url: base }]);
  const query = `entity=${ids().foreign}${posted ? `&posted=${ids().foreignPosted}` : ''}`;
  const get = async (url: string) => {
    const got = await page.request.get(url, { maxRedirects: 0 });
    expect(got.status(), url).toBe(200);
    return got.text();
  };
  return [await get(`${base}/transactions?${query}`), await get(`${base}/transactions/__data.json?${query}`)];
}

test.describe("the foreign entity's own owner (the positive case)", () => {
  test.use(state('owner'));
  test('is sent every string the two cases below look for, in both forms', async ({ page }) => {
    const made = await page.request.post(`${base}/api/v1/entities/${ids().foreign}/drafts/post`, {
      headers: { origin: base },
      data: { rows: [{ rawTransactionId: ids().foreignPosted, draftVersion: 0, amount: '-13.00', postedDate: '2026-01-12' }], lines: [{ accountId: ids().foreignAccount, side: 'debit', amount: '13.00', memo: null }] },
    });
    expect(made.status(), await made.text()).toBe(200);
    for (const body of await served(page, true)) expect(ids().secrets.filter((x) => !body.includes(x))).toEqual([]);
  });
});

for (const who of ['lone', 'nobody'] as const) {
  test.describe(`${who === 'lone' ? 'a member of one entity only' : 'a user with nothing but their own empty Person'} naming a foreign entity`, () => {
    test.use(state(who));
    test('is answered 200 with nothing of it in the HTML or __data.json, with and without posted  [red if: the URL or the hint outranks membership]', async ({ page }) => {
      for (const posted of [false, true]) {
        const [html, data] = await served(page, posted);
        for (const body of [html, data]) expect(ids().secrets.filter((x) => body.includes(x))).toEqual([]);
        // (a2) and (b): the accounts sent are her own Person's only; for `lone` her own row and account are there, so an empty answer is
        // not what passed the lines above.
        expect(ids().notHers.filter((id) => data.includes(id))).toEqual([]);
        if (who === 'lone') {
          expect(data).toContain('Lone Own Bakery');
          expect(data).toContain(ids().loneExpenses);
        }
        // what she lands on is her own Person, with its counts
        await open(page, `${ids().foreign}${posted ? `&posted=${ids().foreignPosted}` : ''}`);
        await expect(tab(page, 'For review')).toContainText(who === 'lone' ? '1' : '0');
        await expect(tab(page, 'Posted')).toContainText('0');
        await expect(page.getByText(who === 'lone' ? 'Lone Own Bakery' : 'No imported transactions yet').first()).toBeVisible();
      }
    });
  });
}
