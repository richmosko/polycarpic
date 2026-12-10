// POLY-210g: Add account anywhere, make inactive, remove (DESIGN § Accounts added by hand, styled-screens/chart-of-accounts.html; ruling §6, §8, §9).
// Books are chart-fixtures.ts's `Accounts Co`: a bare Business no other spec reads. Texts are the spec's, verbatim, taken at origin 881556d3.
// The drawn texts and accessible names are the contract; selectors live in SEL, the one place to adjust once the markup lands. Titles end [red if: <mutation>].
// Red until the page exists. Cases run in file order and build on each other (each names its own accounts: letters only, no digit runs).
import { expect, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import type { SeededChart } from './chart-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/chart-${who}.json` });
const ids = () => seed<SeededChart>('chart.json');
const tag = () => String(Date.now()).replace(/\d/g, (d) => 'abcdefghij'[+d]!); // letters only: a digit run in a name would trip the name warning
const HELD_AT = 'Is it held at a bank, brokerage or other financial institution?';
const SEL = {
  table: (p: Page) => p.getByRole('table', { name: /chart of accounts, by number$/i }),
  dialog: (p: Page) => p.getByRole('dialog'),
  toast: (p: Page) => p.getByRole('status'),
};
async function open(page: Page, entity: string): Promise<void> {
  await page.goto(`${base}/general-ledger?entity=${entity}`);
  await page.waitForLoadState('networkidle');
}
const sent = (page: Page, entity: string, method: string, tail: string) => {
  const got: number[] = [];
  page.on('response', (r) => { if (r.request().method() === method && new URL(r.url()).pathname.startsWith(`/api/v1/entities/${entity}/${tail}`)) got.push(r.status()); });
  return got;
};
const addUnder = (page: Page, label: RegExp) => page.getByRole('button', { name: label });

test.describe.configure({ mode: 'default' });

test.describe('a manager adds an account anywhere', () => {
  test.use(state('owner'));
  test('the page button asks the held-at question first, with neither answer chosen and Continue off  [red if: the question is absent, reworded, or an answer is preselected]', async ({ page }) => {
    await open(page, ids().accounts);
    await page.getByRole('button', { name: /^Add account$/ }).first().click();
    const d = SEL.dialog(page);
    await expect(d.getByRole('heading', { name: 'Add an account' })).toBeVisible();
    await expect(d.getByText(HELD_AT)).toBeVisible();
    await expect(d.getByRole('radio', { name: /^Yes/ })).not.toBeChecked();
    await expect(d.getByRole('radio', { name: /^No/ })).not.toBeChecked();
    await expect(d.getByRole('button', { name: /^continue$/i })).toBeDisabled();
    await expect(d.getByText('Choose Yes or No to go on.')).toBeVisible();
    await expect(d.getByText('A loan or mortgage is No, even from a bank or lender.')).toBeVisible();
  });
  test('under Cash on hand: Yes is preselected, No stays available, and No adds cash on hand: POST …/accounts 201, toast with the new number  [red if: No is not offered, or the route is not accounts]', async ({ page }) => {
    const e = ids().accounts;
    await open(page, e);
    const posts = sent(page, e, 'POST', 'accounts');
    await addUnder(page, /^Add an account under 1100 /).click();
    const d = SEL.dialog(page);
    await expect(d.getByRole('radio', { name: /^Yes/ })).toBeChecked();
    await d.getByRole('radio', { name: /^No/ }).check();
    await d.getByRole('button', { name: /^continue$/i }).click();
    const NAME = `Cash in the safe ${tag()}`;
    await d.getByLabel(/^name/i).fill(NAME);
    await expect(d.getByText('Counts in Allocation as Cash and cash equivalents.')).toBeVisible();
    await expect(d.getByText(/^Given when you add it: the next free number under 1100\./)).toBeVisible();
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect.poll(() => posts).toEqual([201]);
    await expect(SEL.table(page).getByText(NAME, { exact: true })).toBeVisible();
    await expect(SEL.toast(page)).toContainText(/^Added 1100-\d{3} .* under Cash and cash equivalents$/);
  });
  test('a boat under Assets: outside Allocation, an asset with no tax treatment  [red if: the Allocation line is wrong, or a tax treatment is asked for]', async ({ page }) => {
    const e = ids().accounts;
    await open(page, e);
    await addUnder(page, /^Add an account under 1000 /).click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
    await d.getByRole('button', { name: /^continue$/i }).click();
    await d.getByLabel(/^name/i).fill(`Boat ${tag()}`);
    await expect(d.getByText('Outside Allocation, which shows cash and investments only. A home, a vehicle or money owed to you goes here.')).toBeVisible();
    await expect(d.getByText(/tax treatment/i)).toHaveCount(0);
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect(SEL.toast(page)).toContainText(/^Added 1000-\d{3} Boat /);
  });
  test('a loan under Liabilities: a liability line; a card from an issuer is Yes even if entered by hand (help line)  [red if: the help line is missing]', async ({ page }) => {
    const e = ids().accounts;
    await open(page, e);
    await addUnder(page, /^Add an account under 2000 /).click();
    const d = SEL.dialog(page);
    await expect(d.getByText('A card from an issuer is Yes, even if you will enter it by hand.')).toBeVisible();
    await d.getByRole('radio', { name: /^No/ }).check();
    await d.getByRole('button', { name: /^continue$/i }).click();
    await d.getByLabel(/^name/i).fill(`Car loan ${tag()}`);
    await expect(d.getByText('Money owed: a loan, a mortgage or a bill to pay.')).toBeVisible();
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect(SEL.toast(page)).toContainText(/^Added 2000-\d{3} Car loan /);
  });
  test('under Credit cards Yes is preselected and No makes a plain liability under 2100  [red if: No is refused under Credit cards]', async ({ page }) => {
    const e = ids().accounts;
    await open(page, e);
    const posts = sent(page, e, 'POST', 'accounts');
    await addUnder(page, /^Add an account under 2100 /).click();
    const d = SEL.dialog(page);
    await expect(d.getByRole('radio', { name: /^Yes/ })).toBeChecked();
    await d.getByRole('radio', { name: /^No/ }).check();
    await d.getByRole('button', { name: /^continue$/i }).click();
    await d.getByLabel(/^name/i).fill(`Store card ${tag()}`);
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect.poll(() => posts).toEqual([201]);
    await expect(SEL.toast(page)).toContainText(/^Added 2100-\d{3} Store card /);
  });
  test('Yes under Cash opens New custodial account offering exactly Checking, Savings and Brokerage  [red if: the types prop is not passed, or a type leaks]', async ({ page }) => {
    await open(page, ids().accounts);
    await addUnder(page, /^Add an account under 1100 /).click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^Yes/ }).check();
    await d.getByRole('button', { name: /^continue$/i }).click();
    await expect(d.getByRole('heading', { name: /new custodial account/i })).toBeVisible();
    const types = await d.getByLabel(/^account type/i).locator('option').allTextContents();
    expect(types.map((t) => t.trim()).filter(Boolean).sort()).toEqual(['Brokerage', 'Checking', 'Savings']);
  });
  test('Yes under Alternative offers only a crypto exchange; the page button offers every type but Tax authority  [red if: tax authority is offered on the Chart]', async ({ page }) => {
    await open(page, ids().accounts);
    await addUnder(page, /^Add an account under 1400 /).click();
    let d = SEL.dialog(page);
    await expect(d.getByText('A crypto wallet you hold yourself is No; an exchange such as Coinbase is Yes.')).toBeVisible();
    await d.getByRole('radio', { name: /^Yes/ }).check();
    await d.getByRole('button', { name: /^continue$/i }).click();
    expect((await d.getByLabel(/^account type/i).locator('option').allTextContents()).map((t) => t.trim()).filter(Boolean)).toEqual(['Crypto exchange']);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Add account$/ }).first().click();
    d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^Yes/ }).check();
    await d.getByRole('button', { name: /^continue$/i }).click();
    const all = (await d.getByLabel(/^account type/i).locator('option').allTextContents()).map((t) => t.trim());
    expect(all.join('|')).not.toMatch(/tax authority/i);
  });
  test('a taken name under the same parent is refused in place: 409, the dialog stays and the spec text shows  [red if: the refusal is swallowed]', async ({ page }) => {
    const e = ids().accounts;
    await open(page, e);
    const NAME = `Twice ${tag()}`;
    for (const expected of [201, 409]) {
      const posts = sent(page, e, 'POST', 'accounts');
      await addUnder(page, /^Add an account under 1000 /).click();
      const d = SEL.dialog(page);
      await d.getByRole('radio', { name: /^No/ }).check();
      await d.getByRole('button', { name: /^continue$/i }).click();
      await d.getByLabel(/^name/i).fill(expected === 201 ? NAME : NAME.toUpperCase());
      await d.getByRole('button', { name: /^add account$/i }).click();
      await expect.poll(() => posts).toEqual([expected]);
      if (expected === 409) {
        await expect(d).toBeVisible();
        await expect(d.getByRole('alert')).toContainText(/is already under 1000 .*Choose another name\./);
      }
    }
  });
  test('an empty name is refused with the spec text  [red if: the text differs]', async ({ page }) => {
    await open(page, ids().accounts);
    await addUnder(page, /^Add an account under 1000 /).click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
    await d.getByRole('button', { name: /^continue$/i }).click();
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect(d.getByText('Enter a name for the account.')).toBeVisible();
  });
});

test.describe('make inactive, make active, remove', () => {
  test.use(state('owner'));
  const made = async (page: Page, parent: RegExp, name: string): Promise<void> => {
    await addUnder(page, parent).click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
    await d.getByRole('button', { name: /^continue$/i }).click();
    await d.getByLabel(/^name/i).fill(name);
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect(SEL.table(page).getByText(name, { exact: true })).toBeVisible();
  };
  test('Make inactive: PATCH 200, the Inactive badge, the spec toast; Make active: no confirmation, the spec toast  [red if: a confirm is asked on Make active]', async ({ page }) => {
    const e = ids().accounts;
    await open(page, e);
    const NAME = `Hide me ${tag()}`;
    await made(page, /^Add an account under 1000 /, NAME);
    const patches = sent(page, e, 'PATCH', 'accounts');
    await page.getByRole('button', { name: new RegExp(`^Actions for 1000-\\d{3} ${NAME}`) }).click();
    await page.getByRole('menuitem', { name: /^make inactive$/i }).click();
    const d = SEL.dialog(page);
    await expect(d.getByRole('heading', { name: new RegExp(`^Make 1000-\\d{3} ${NAME} inactive\\?$`) })).toBeVisible();
    await expect(d.getByText('An inactive account stays in the chart, its register, reports and exports, with its past entries unchanged.', { exact: false })).toBeVisible();
    await d.getByRole('button', { name: /^make inactive$/i }).click();
    await expect.poll(() => patches).toEqual([200]);
    await expect(SEL.toast(page)).toContainText(new RegExp(`^1000-\\d{3} ${NAME} is inactive\\. It's out of the account lists and takes no new entries\\.$`));
    await expect(SEL.table(page).getByRole('row', { name: new RegExp(NAME) }).getByText('Inactive', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: new RegExp(`^Actions for 1000-\\d{3} ${NAME}`) }).click();
    await page.getByRole('menuitem', { name: /^make active$/i }).click();
    await expect.poll(() => patches).toEqual([200, 200]);
    await expect(SEL.toast(page)).toContainText(new RegExp(`^1000-\\d{3} ${NAME} is active again\\.$`));
  });
  test('a parent with an active account under it keeps Make inactive listed but disabled, with its reason  [red if: the action is hidden, or enabled]', async ({ page }) => {
    await open(page, ids().accounts);
    const P = `Parent ${tag()}`;
    await made(page, /^Add an account under 2000 /, P);
    await page.getByRole('button', { name: new RegExp(`^Actions for 2000-\\d{3} ${P}`) }).click();
    await page.getByRole('menuitem', { name: /^add account under it$/i }).click();
    const d = SEL.dialog(page);
    await d.getByLabel(/^name/i).fill(`Child ${tag()}`);
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect(SEL.table(page).getByText(/^Child /)).toBeVisible();
    await page.getByRole('button', { name: new RegExp(`^Actions for 2000-\\d{3} ${P}`) }).click();
    const item = page.getByRole('menuitem', { name: /^make inactive$/i });
    await expect(item).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('Accounts under it are active. Make them inactive first.')).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^remove$/i })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('Accounts sit under it. Remove them first.')).toBeVisible();
  });
  test('Remove: the dialog names the account, DELETE answers 204, the row goes, the spec toast  [red if: the route is not DELETE …/accounts]', async ({ page }) => {
    const e = ids().accounts;
    await open(page, e);
    const NAME = `Remove me ${tag()}`;
    await made(page, /^Add an account under 1000 /, NAME);
    const deletes = sent(page, e, 'DELETE', 'accounts');
    await page.getByRole('button', { name: new RegExp(`^Actions for 1000-\\d{3} ${NAME}`) }).click();
    await page.getByRole('menuitem', { name: /^remove$/i }).click();
    const d = SEL.dialog(page);
    await expect(d.getByRole('heading', { name: new RegExp(`^Remove 1000-\\d{3} ${NAME}\\?$`) })).toBeVisible();
    await expect(d.getByText('Nothing has used it. Removing it takes it out of the chart for good; to put it back, add it again.')).toBeVisible();
    await d.getByRole('button', { name: /^remove$/i }).click();
    await expect.poll(() => deletes).toEqual([204]);
    await expect(SEL.table(page).getByText(NAME, { exact: true })).toHaveCount(0);
    await expect(SEL.toast(page)).toContainText(new RegExp(`^Removed 1000-\\d{3} ${NAME}$`));
  });
});

test.describe('the page speaks of accounts', () => {
  test.use(state('owner'));
  // The word is "account" on the General Ledger page, never "category": the bank's own label and 7990 Uncategorized expenses are the exceptions.
  test('no visible text on the Chart calls an account a category (a bank\'s category and Uncategorized expenses excepted)  [red if: a label still says category]', async ({ page }) => {
    await open(page, ids().person);
    const text = (await page.locator('main').innerText()).replace(/Uncategorized expenses/g, '').replace(/a bank.s category/gi, '');
    expect(text).not.toMatch(/\bcategor(y|ies)\b/i);
  });
  test('account numbers are left-aligned  [red if: the number column is right-aligned]', async ({ page }) => {
    await open(page, ids().accounts);
    const align = await SEL.table(page).getByRole('rowheader').first().evaluate((el) => getComputedStyle(el).textAlign);
    expect(['left', 'start']).toContain(align);
  });
});

test.describe('Custodial Accounts keeps every type', () => {
  test.use(state('owner'));
  test('the New custodial account dialog on its own page still offers all six types, Tax authority included  [red if: the types prop narrows the default]', async ({ page }) => {
    await page.goto(`${base}/custodial-accounts?entity=${ids().accounts}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: /new custodial account|add account/i }).first().click();
    const types = (await SEL.dialog(page).getByLabel(/^account type/i).locator('option').allTextContents()).map((t) => t.trim()).filter(Boolean);
    expect(types.length).toBe(6);
    expect(types.join('|')).toMatch(/tax authority/i);
  });
});

test.describe('a viewer reads and cannot change', () => {
  test.use(state('viewer'));
  test('no Add account, no actions menu on the same chart  [red if: a control is offered to a viewer]', async ({ page }) => {
    await open(page, ids().accounts);
    await expect(page.getByRole('button', { name: /^Add (an )?account/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(0);
  });
});
