// POLY-210g: Add account anywhere, make inactive, remove (DESIGN § Accounts added by hand, styled-screens/chart-of-accounts.html; ruling §6, §8, §9).
// Books are chart-fixtures.ts's `Accounts Co`: a bare Business no other spec reads. Texts are the spec's, verbatim, taken at origin 881556d3.
// The drawn texts and accessible names are the contract; selectors live in SEL, the one place to adjust once the markup lands. Titles end [red if: <mutation>].
// Red until the page exists. Cases run in file order and build on each other (each names its own accounts: letters only, no digit runs).
import { expect, type Page } from '@playwright/test';
import { base, seed, test, expandAll } from './support.ts';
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
  await expandAll(page); // POLY-209: parents start closed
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
    const NAME = `Cash in the safe ${tag()}`;
    await d.getByLabel(/^name/i).fill(NAME);
    await expect(d.getByText('Counts in Allocation as Cash and cash equivalents.')).toBeVisible();
    await expect(d.getByText(/^Given when you add it: the next free number under 1100\./)).toBeVisible();
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect.poll(() => posts).toEqual([201]);
    await expect(SEL.table(page).getByText(NAME, { exact: true })).toBeVisible();
    await expect(SEL.toast(page)).toContainText(/^Added 1100-\d{3} .* under Cash and cash equivalents Set opening balance$/);
  });
  test('a boat under Assets: outside Allocation, an asset with no tax treatment  [red if: the Allocation line is wrong, or a tax treatment is asked for]', async ({ page }) => {
    const e = ids().accounts;
    await open(page, e);
    await addUnder(page, /^Add an account under 1000 /).click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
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
    expect(types.map((t) => t.trim()).filter((t) => t && !/^choose a type$/i.test(t)).sort()).toEqual(['Brokerage', 'Checking', 'Savings']);
  });
  test('Yes under Alternative offers only a crypto exchange; the page button offers every type but Tax authority  [red if: tax authority is offered on the Chart]', async ({ page }) => {
    await open(page, ids().accounts);
    await addUnder(page, /^Add an account under 1400 /).click();
    let d = SEL.dialog(page);
    await expect(d.getByText('A crypto wallet you hold yourself is No; an exchange such as Coinbase is Yes.')).toBeVisible();
    await d.getByRole('radio', { name: /^Yes/ }).check();
    await d.getByRole('button', { name: /^continue$/i }).click();
    expect((await d.getByLabel(/^account type/i).locator('option').allTextContents()).map((t) => t.trim()).filter((t) => t && !/^choose a type$/i.test(t))).toEqual(['Crypto exchange']);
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
    await expect(SEL.toast(page)).toContainText(new RegExp(`^1000-\\d{3} ${NAME} is inactive\\. It[’']s out of the account lists and takes no new entries\\.$`));
    await expect(SEL.table(page).getByRole('row', { name: new RegExp(NAME) }).getByText(/^Inactive\b/).first()).toBeVisible();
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
    await page.getByRole('button', { name: /^new account$/i }).first().click();
    const types = (await SEL.dialog(page).getByLabel(/^account type/i).locator('option').allTextContents()).map((t) => t.trim()).filter((t) => t && !/^choose a type$/i.test(t));
    expect(types.length).toBe(6);
    expect(types.join('|')).toMatch(/tax authority/i);
  });
});

// ux-210's D1 and D2 (screens at ebae93b8): the Number line of the No branch, and the Under list when it is opened. Texts are the design's (chart-of-accounts.html).
test.describe('the No branch tells the number and lists the places  [D1, D2]', () => {
  test.use(state('owner'));
  for (const n of ['1400', '2000', '2100']) {
    test(`from ${n}: the Number line reads as drawn  [red if: the line is missing or reworded]`, async ({ page }) => {
      await open(page, ids().accounts);
      await addUnder(page, new RegExp(`^Add an account under ${n} `)).click();
      const d = SEL.dialog(page);
      await d.getByRole('radio', { name: /^No/ }).check();
      const line = d.getByText(new RegExp(`^Given when you add it: the next free number under ${n}\\. It starts at a zero balance\\.$`));
      await line.scrollIntoViewIfNeeded(); // the dialog body scrolls at a 720px-high viewport: scroll the line into view, as a person would
      await expect(d.getByText('Number', { exact: true })).toBeVisible();
      await expect(line).toBeVisible();
      await expect(line).toBeInViewport();
    });
  }
  test('opened from the page button, Under lists the places (Assets, Liabilities, Equity, Income and the groups under them)  [red if: the list is empty]', async ({ page }) => {
    await open(page, ids().accounts);
    await page.getByRole('button', { name: /^Add account$/ }).first().click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
    await d.getByRole('combobox', { name: /under/i }).click();
    await page.keyboard.type('1'); // POLY-209 §5: options show once something is typed; '1' (a number's start) lists the asset places
    const opts = page.getByRole('treeitem');
    await expect(opts.first()).toBeVisible();
    // D2: the list is a box inside the dialog body; clipped by it, the options exist but cannot be seen or reached. Each place must lie inside the dialog's own box, and one must choose.
    const box = (await d.boundingBox())!;
    const first = (await opts.first().boundingBox())!;
    expect(first.y + first.height, 'the first option lies inside the dialog').toBeLessThanOrEqual(box.y + box.height);
    expect(first.y).toBeGreaterThanOrEqual(box.y);
    // clipped, a box still has a position: ask the page what is under its centre, before anything scrolls
    const hit = await opts.first().evaluate((el) => { const r = el.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!t && (t === el || el.contains(t)); });
    expect(hit, 'the first option is what a click on it would reach (not clipped by the dialog body)').toBe(true);
    // POLY-262 layout B: a row's accessible name is its name; a number match shows the number beside it (pk-number), never in the name
    const names = await opts.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    expect(names.length).toBeGreaterThan(5);
    for (const want of [/^Assets(, |$)/, /^Cash and cash equivalents(, |$)/]) expect(names.some((t) => want.test(t)), String(want)).toBe(true);
    // POLY-209 §5: a number matches from its start, so each other place is found by its own number
    for (const [n, want] of [['2000', 'Liabilities'], ['3000', 'Equity'], ['4000', 'Income']] as const) {
      await page.getByLabel('Search by name').fill(n);
      const hit = page.getByRole('treeitem', { name: want, exact: true });
      await expect(hit, want).toBeVisible();
      await expect(hit.getByTestId('pk-number'), `${want} shows its number on a number match`).toHaveText(n);
    }
    await page.getByLabel('Search by name').fill('2000');
    await page.getByRole('treeitem', { name: 'Liabilities', exact: true }).click();
    await expect(d.getByRole('combobox', { name: /under/i })).toContainText('Liabilities');
    await expect(d.getByRole('combobox', { name: /under/i })).not.toContainText('2000');
  });
});

// STUBBED ON PURPOSE: nobody had seen the two refusals on screen. A balance or a use cannot be made through this page, so the server's answer is stood in (the code, as the routes send it);
// what is asserted is the text the person reads, verbatim from copy-manage.ts / the design ("Not made inactive", "Not removed").
test.describe('the two refusals read as drawn  [has_balance, in_use]', () => {
  test.use(state('owner'));
  const make = async (page: Page, name: string) => {
    await open(page, ids().accounts);
    await addUnder(page, /^Add an account under 1000 /).click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
    await d.getByLabel(/^name/i).fill(name);
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect(SEL.toast(page)).toContainText(/^Added 1000-\d{3} /);
  };
  test('Make inactive refused has_balance: "<number> <name> holds a balance now. An asset, liability or equity account can be made inactive only when its balance is zero."  [red if: the text differs]', async ({ page }) => {
    const NAME = `Held ${tag()}`;
    await make(page, NAME);
    await page.route('**/api/v1/entities/*/accounts/*', (route) => route.request().method() === 'PATCH'
      ? route.fulfill({ status: 422, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify({ code: 'has_balance' }) }) : route.fallback());
    await page.getByRole('button', { name: new RegExp(`^Actions for 1000-\\d{3} ${NAME}`) }).click();
    await page.getByRole('menuitem', { name: /^make inactive$/i }).click();
    await SEL.dialog(page).getByRole('button', { name: /^make inactive$/i }).click();
    const alert = SEL.dialog(page).getByRole('alert');
    await expect(alert).toContainText('Not made inactive');
    await expect(alert).toContainText(new RegExp(`1000-\\d{3} ${NAME} holds a balance now\\. An asset, liability or equity account can be made inactive only when its balance is zero\\.`));
  });
  test('Remove refused in_use: "<number> <name> was used after this page loaded, by an entry, a transaction in For review, a rule or a bank’s category. An account that has been used stays in the books; you can make it inactive instead."  [red if: the text differs]', async ({ page }) => {
    const NAME = `Used ${tag()}`;
    await make(page, NAME);
    await page.route('**/api/v1/entities/*/accounts/*', (route) => route.request().method() === 'DELETE'
      ? route.fulfill({ status: 409, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify({ code: 'in_use' }) }) : route.fallback());
    await page.getByRole('button', { name: new RegExp(`^Actions for 1000-\\d{3} ${NAME}`) }).click();
    await page.getByRole('menuitem', { name: /^remove$/i }).click();
    await SEL.dialog(page).getByRole('button', { name: /^remove$/i }).click();
    const alert = SEL.dialog(page).getByRole('alert');
    await expect(alert).toContainText('Not removed');
    await expect(alert).toContainText(new RegExp(`1000-\\d{3} ${NAME} was used after this page loaded, by an entry, a transaction in For review, a rule or a bank[’']s category\\. An account that has been used stays in the books; you can make it inactive instead\\.`));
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

// POLY-190 C8 and C9 on the page (texts: copy.ts nameChars; copy-manage.ts activeParent, activeParentLead). C9's race is real: a second tab of the
// same session makes the parent inactive after this tab loaded, so the database answers parent_inactive, not a stubbed route.
test.describe('POLY-190: a hidden character, and making active under an inactive parent', () => {
  test.use(state('owner'));
  const addNamed = async (page: Page, name: string): Promise<void> => {
    await addUnder(page, /^Add an account under 1000 /).click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
    await d.getByLabel(/^name/i).fill(name);
    await d.getByRole('button', { name: /^add account$/i }).click();
  };
  const actions = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^Actions for \\d{4}(-\\d{3})+ ${name}`) });
  test('C8: a name with U+200B is refused with the hidden-character text, and no row is added  [red if: the name is admitted, or the text differs]', async ({ page }) => {
    await open(page, ids().accounts);
    const NAME = `Zero${String.fromCodePoint(0x200b)}width ${tag()}`;
    await addNamed(page, NAME);
    await expect(SEL.dialog(page).getByText('Use letters, numbers, spaces and punctuation only. This name has a hidden character in it.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(SEL.table(page).getByText(NAME.slice(NAME.indexOf(' ') + 1))).toHaveCount(0);
  });
  test('C9: Make active, after another tab made the parent inactive, says so and the account stays inactive; reopened, Make active is off with its reason  [red if: the parent_inactive answer reads as a failure, or the account turns active]', async ({ page }) => {
    const e = ids().accounts;
    await open(page, e);
    const P = `Upper ${tag()}`;
    const C = `Lower ${tag()}`;
    await addNamed(page, P);
    await expect(SEL.table(page).getByText(P, { exact: true })).toBeVisible();
    await actions(page, P).click();
    await page.getByRole('menuitem', { name: /^add account under it$/i }).click();
    await SEL.dialog(page).getByLabel(/^name/i).fill(C);
    await SEL.dialog(page).getByRole('button', { name: /^add account$/i }).click();
    await expect(SEL.table(page).getByText(C, { exact: true })).toBeVisible();
    await actions(page, C).click();
    await page.getByRole('menuitem', { name: /^make inactive$/i }).click();
    await SEL.dialog(page).getByRole('button', { name: /^make inactive$/i }).click();
    await expect(SEL.toast(page)).toContainText(new RegExp(`${C} is inactive\\.`));
    // the second tab: the parent goes inactive after this tab loaded
    const other = await page.context().newPage();
    await open(other, e);
    await actions(other, P).click();
    await other.getByRole('menuitem', { name: /^make inactive$/i }).click();
    await SEL.dialog(other).getByRole('button', { name: /^make inactive$/i }).click();
    await expect(SEL.toast(other)).toContainText(new RegExp(`${P} is inactive\\.`));
    await other.close();
    const patches = sent(page, e, 'PATCH', 'accounts');
    await actions(page, C).click();
    await page.getByRole('menuitem', { name: /^make active$/i }).click();
    await expect.poll(() => patches.length).toBe(1);
    expect(patches[0], 'the database refused it').not.toBe(200);
    await expect(page.getByRole('alert')).toContainText('Not made active'); // a refused toast is an alert
    await expect(page.getByRole('alert')).toContainText(new RegExp(`The account above \\d{4}(-\\d{3})+ ${C} was made inactive after this page loaded\\. Make that one active first\\.`));
    await expect(SEL.table(page).getByRole('row', { name: new RegExp(C) }).getByText(/^Inactive\b/).first()).toBeVisible();
    await actions(page, C).click();
    await expect(page.getByRole('menuitem', { name: /^make active$/i })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('The account above it is inactive. Make that one active first.')).toBeVisible();
  });
});
