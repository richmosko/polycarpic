// POLY-215d: contra accounts on the running server (DESIGN § Contra accounts and styled-screens/contra-accounts.html @ f314c57e; ruling §5, §6; §7 A2).
// Books are contra-fixtures.ts's `Contra Co`: its own owner and viewer, read by no other spec. The texts are the ruling's §5, verbatim, with its
// characters (’ U+2019, · U+00B7, “ ” U+201C/D); selectors live in SEL, the one place to adjust once the markup lands. Titles end [red if: <mutation>].
// Cases run in file order; the ones that change an account say so. `#tree` is POLY-206's and not here.
import { expect, type Locator, type Page } from '@playwright/test';
import { base, seed, test, typeToFind, expandAll } from './support.ts';
import type { SeededContra } from './contra-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/contra-${who}.json` });
const ids = () => seed<SeededContra>('contra.json');
const tag = () => String(Date.now()).replace(/\d/g, (d) => 'abcdefghij'[+d]!); // letters only
const SEL = {
  table: (p: Page) => p.getByRole('table', { name: /chart of accounts, by number$/i }),
  /** The chart row whose name is exactly `name` (its accessible name is "<number> <name>[ badge][ Actions for …]"). */
  row: (p: Page, name: string) => SEL.table(p).getByRole('row', { name: new RegExp(`^\\S+ ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`) }),
  badge: (scope: Locator) => scope.locator('.contra-badge'),
  dialog: (p: Page) => p.getByRole('dialog'),
  sw: (d: Locator) => d.getByRole('switch', { name: 'Contra account · offsets its class' }),
  actions: (p: Page, name: string) => p.getByRole('button', { name: new RegExp(`^Actions for .*${name}$`) }),
  toast: (p: Page) => p.getByRole('status'),
  /** OpeningDialog's read-only lines, in order. */
  oline: (d: Locator, i: number) => d.locator('.cl-row').nth(i),
};
async function open(page: Page): Promise<void> {
  await page.goto(`${base}/general-ledger?entity=${ids().entity}`);
  await page.waitForLoadState('networkidle');
  await expandAll(page); // POLY-209: parents start closed
}
/** New journal entry is the page button of Transactions (on the General Ledger it is a row's menu item, which presets line 1). */
async function openTx(page: Page): Promise<void> {
  await page.goto(`${base}/transactions?entity=${ids().entity}`);
  await page.waitForLoadState('networkidle');
}
const addUnder = (page: Page, number: string) => page.getByRole('button', { name: new RegExp(`^Add an account under ${number} `) });
/** The superuser's read of the test database (seeds.json's server), for what the page cannot show. */
async function sql(q: string): Promise<string[][]> {
  const s = seed<{ testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  return must(q, ids().db).rows;
}

const EXPLAIN = {
  Assets: 'Its balance reduces Assets instead of adding to it, so its normal balance is the opposite side. For accumulated depreciation and the like.',
  Liabilities: 'Its balance reduces Liabilities instead of adding to it, so its normal balance is the opposite side. For a discount on a loan and the like.',
  Equity: 'Its balance reduces Equity instead of adding to it, so its normal balance is the opposite side. For owner draws and the like.',
  Income: 'Its balance reduces Income instead of adding to it, so its normal balance is the opposite side. For sales returns and discounts given and the like.',
  Expenses: 'Its balance reduces Expenses instead of adding to it, so its normal balance is the opposite side. For reimbursements and purchase discounts and the like.',
};
const SIDE_OFF = { Assets: 'Normal balance Dr · like every Assets account. A debit raises it.', Equity: 'Normal balance Cr · like every Equity account. A credit raises it.', Income: 'Normal balance Cr · like every Income account. A credit raises it.' };
const SIDE_ON = {
  Assets: 'Normal balance Cr · the opposite of Assets. A credit raises it, and its balance comes off Assets’ total.',
  Liabilities: 'Normal balance Dr · the opposite of Liabilities. A debit raises it, and its balance comes off Liabilities’ total.',
  Equity: 'Normal balance Dr · the opposite of Equity. A debit raises it, and its balance comes off Equity’s total.',
  Income: 'Normal balance Dr · the opposite of Income. A debit raises it, and its balance comes off Income’s total.',
  Expenses: 'Normal balance Cr · the opposite of Expenses. A credit raises it, and its balance comes off Expenses’ total.',
};
const UNDER_CONTRA = (n: string) => `On, because ${n} is a contra account. An account under a contra account offsets the same class, so it is one too.`;

test.describe.configure({ mode: 'default' });

test.describe('the badge (A2) and the chart (#chart)', () => {
  test.use(state('owner'));
  // A2: a side derived from the class would read Dr on the contra asset and Cr on the contra equity.
  test('a contra asset reads "Contra · Cr" and a contra equity "Contra · Dr", with the ruled tooltips; a plain row has no badge  [red if: the side comes from the class, or the badge only says "Contra"]', async ({ page }) => {
    await open(page);
    const a = SEL.badge(SEL.row(page, ids().accumDep.name));
    await expect(a).toHaveText('Contra · Cr');
    await expect(a).toHaveAttribute('title', 'Contra account: normal balance credit, the opposite of Assets');
    const e = SEL.badge(SEL.row(page, ids().draws.name));
    await expect(e).toHaveText('Contra · Dr');
    await expect(e).toHaveAttribute('title', 'Contra account: normal balance debit, the opposite of Equity');
    await expect(SEL.badge(SEL.row(page, ids().reimb.name))).toHaveText('Contra · Cr');
    await expect(SEL.badge(SEL.row(page, ids().returns.name))).toHaveText('Contra · Dr');
    await expect(SEL.badge(SEL.row(page, ids().discount.name))).toHaveText('Contra · Dr');
    await expect(SEL.badge(SEL.row(page, ids().sailboat.name))).toHaveCount(0);
  });
});

test.describe('Add account: the switch (#add-*)', () => {
  test.use(state('owner'));
  test('#add-no-under: from the page, No chosen, Under empty: the switch shows disabled with "Choose Under first" and no Dr/Cr line  [red if: the switch is live before the class is known]', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: /^Add account$/ }).first().click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
    await expect(SEL.sw(d)).toBeDisabled();
    await expect(d.getByText('Choose Under first. The class it offsets comes from the account it’s under.', { exact: true })).toBeVisible();
    await expect(d.getByText(/^Normal balance/)).toHaveCount(0);
  });
  test('#add-asset-off -> #add-asset-on under 1000: off to start, the Assets texts; on flips the Dr/Cr line; Add sends contra: true and the new row reads "Contra · Cr"  [red if: the switch starts on, the line does not follow it, or the flag is not sent]', async ({ page }) => {
    await open(page);
    await addUnder(page, '1000').click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
    const NAME = `Boat depreciation ${tag()}`;
    await d.getByLabel(/^name/i).fill(NAME);
    await expect(SEL.sw(d)).toHaveAttribute('aria-checked', 'false');
    await expect(d.getByText(EXPLAIN.Assets, { exact: true })).toBeVisible();
    await expect(d.getByText(SIDE_OFF.Assets, { exact: true })).toBeVisible();
    await SEL.sw(d).click();
    await expect(SEL.sw(d)).toHaveAttribute('aria-checked', 'true');
    await expect(d.getByText(SIDE_ON.Assets, { exact: true })).toBeVisible();
    const req = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === `/api/v1/entities/${ids().entity}/accounts`);
    await d.getByRole('button', { name: /^add account$/i }).click();
    expect((await req).postDataJSON()).toMatchObject({ name: NAME, contra: true });
    await expect(SEL.badge(SEL.row(page, NAME))).toHaveText('Contra · Cr');
  });
  test('#add-liability-on under 2000: the Liabilities explanation; on reads Dr  [red if: the class name is not the one Under gives]', async ({ page }) => {
    await open(page);
    await addUnder(page, '2000').click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
    await expect(d.getByText(EXPLAIN.Liabilities, { exact: true })).toBeVisible();
    await SEL.sw(d).click();
    await expect(d.getByText(SIDE_ON.Liabilities, { exact: true })).toBeVisible();
  });
  test('#add-equity-off and #add-equity-on under 3000', async ({ page }) => {
    await open(page);
    await addUnder(page, '3000').click();
    const d = SEL.dialog(page); // Equity asks no held-at question (drawn so)
    await expect(d.getByText(EXPLAIN.Equity, { exact: true })).toBeVisible();
    await expect(d.getByText(SIDE_OFF.Equity, { exact: true })).toBeVisible();
    await SEL.sw(d).click();
    await expect(d.getByText(SIDE_ON.Equity, { exact: true })).toBeVisible();
  });
  test('#add-under-contra: "Add account under it" on a contra row: the switch on and locked, with the reason naming the parent\'s number  [red if: a child of a contra account can be added plain]', async ({ page }) => {
    await open(page);
    await SEL.actions(page, ids().cparent.name).click();
    await page.getByRole('menuitem', { name: /^Add account under it$/ }).click();
    const d = SEL.dialog(page);
    const no = d.getByRole('radio', { name: /^No/ });
    if (await no.count()) await no.check();
    await expect(SEL.sw(d)).toHaveAttribute('aria-checked', 'true');
    await expect(SEL.sw(d)).toHaveAttribute('aria-disabled', 'true');
    await expect(d.getByText(UNDER_CONTRA(ids().cparent.number), { exact: true })).toBeVisible();
  });
  test('#cat-off, #cat-on: under the Income group the switch is offered off; on reads Dr with the Income texts  [red if: the switch is missing from the category form]', async ({ page }) => {
    await open(page);
    await addUnder(page, '4000').click();
    const d = SEL.dialog(page);
    await expect(SEL.sw(d)).toHaveAttribute('aria-checked', 'false');
    await expect(d.getByText(EXPLAIN.Income, { exact: true })).toBeVisible();
    await expect(d.getByText(SIDE_OFF.Income, { exact: true })).toBeVisible();
    await SEL.sw(d).click();
    await expect(d.getByText(SIDE_ON.Income, { exact: true })).toBeVisible();
  });
  test('#cat-expense-on: under an expense group the class is called Expenses; on reads Cr', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: /^Add an account under 6\d{3} / }).first().click();
    const d = SEL.dialog(page);
    await expect(d.getByText(EXPLAIN.Expenses, { exact: true })).toBeVisible();
    await SEL.sw(d).click();
    await expect(d.getByText(SIDE_ON.Expenses, { exact: true })).toBeVisible();
  });
  test('#picker-under: the Under picker carries the badge after a contra account\'s name  [red if: the picker drops the badge]', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: /^Add account$/ }).first().click();
    const d = SEL.dialog(page);
    await d.getByRole('radio', { name: /^No/ }).check();
    await d.getByRole('combobox', { name: 'Under' }).click();
    await typeToFind(page, ids().accumDep.name); // POLY-209 §5: options show once something is typed
    await expect(SEL.badge(page.getByRole('treeitem', { name: new RegExp(ids().accumDep.name) }))).toHaveText('Contra · Cr');
    await page.getByLabel('Search by name').fill(ids().draws.name);
    await expect(SEL.badge(page.getByRole('treeitem', { name: new RegExp(ids().draws.name) }))).toHaveText('Contra · Dr');
  });
});

test.describe('Set opening balance on a contra account (#opening-contra, A8)', () => {
  test.use(state('owner'));
  test('#opening-contra: a contra asset: the help, "Normal balance Cr · … which offsets Assets, starts at $6,000.00."; posted, its line is the credit  [red if: the line or the posted sign follows the class]', async ({ page }) => {
    await open(page);
    await SEL.actions(page, ids().accumDep.name).click();
    await page.getByRole('menuitem', { name: 'Set opening balance' }).click();
    const d = SEL.dialog(page);
    await expect(SEL.badge(d)).toHaveText('Contra · Cr');
    await expect(d.getByText('What it takes off Assets on that date: for accumulated depreciation, the depreciation taken so far.', { exact: true })).toBeVisible();
    await expect(d.getByText(/^Normal balance Cr$/)).toBeVisible(); // the lead stands alone while the amount is empty
    await d.getByRole('textbox', { name: 'Balance' }).fill('6000.00');
    await expect(d.getByText(`Normal balance Cr · ${ids().accumDep.name}, which offsets Assets, starts at $6,000.00.`, { exact: true })).toBeVisible();
    // Addendum 2 point 9: the read-only lines follow the stored side: Dr Opening Balance Equity, then Cr the account.
    await expect(SEL.oline(d, 0)).toContainText('DR');
    await expect(SEL.oline(d, 0)).toContainText('Opening Balance Equity');
    await expect(SEL.oline(d, 1)).toContainText('CR');
    await expect(SEL.oline(d, 1)).toContainText(ids().accumDep.name);
    await page.getByRole('button', { name: 'Post opening balance', exact: true }).click();
    await expect(page.getByText(/Opening balance posted as JE-\d{6}/)).toBeVisible();
    expect(await sql(`SELECT base_amount::numeric(20,2)::text FROM public.journal_line WHERE account_id = '${ids().accumDep.id}'`)).toEqual([['-6000.00']]);
  });
  test('#opening-contra-liability: a contra liability reads Dr and its help; the line is the debit', async ({ page }) => {
    await open(page);
    await SEL.actions(page, ids().discount.name).click();
    await page.getByRole('menuitem', { name: 'Set opening balance' }).click();
    const d = SEL.dialog(page);
    await expect(d.getByText('What it takes off what you owe on that date.', { exact: true })).toBeVisible();
    await d.getByRole('textbox', { name: 'Balance' }).fill('900.00');
    await expect(d.getByText(`Normal balance Dr · ${ids().discount.name}, which offsets Liabilities, starts at $900.00.`, { exact: true })).toBeVisible();
    await expect(SEL.oline(d, 0)).toContainText('DR');
    await expect(SEL.oline(d, 0)).toContainText(ids().discount.name);
    await expect(SEL.oline(d, 1)).toContainText('CR');
    await expect(SEL.oline(d, 1)).toContainText('Opening Balance Equity');
    await page.getByRole('button', { name: 'Post opening balance', exact: true }).click();
    await expect(page.getByText(/Opening balance posted as JE-\d{6}/)).toBeVisible();
    expect(await sql(`SELECT base_amount::numeric(20,2)::text FROM public.journal_line WHERE account_id = '${ids().discount.id}'`)).toEqual([['900.00']]);
  });
});

test.describe('New journal entry (#picker-je, #je-contra-*, #je-gloss)', () => {
  test.use(state('owner'));
  const chooseAccount = async (page: Page, line: number, option: RegExp) => {
    await SEL.dialog(page).getByRole('combobox', { name: `Account, line ${line}` }).click();
    await typeToFind(page, option); // POLY-209 §5
    await page.getByRole('treeitem', { name: option }).click();
  };
  test('#picker-je: a contra option ends in its badge in place of the Dr/Cr marker  [red if: the plain marker shows the class side]', async ({ page }) => {
    await openTx(page);
    await page.getByRole('button', { name: 'New journal entry', exact: true }).click();
    await SEL.dialog(page).getByRole('combobox', { name: 'Account, line 1' }).click();
    await typeToFind(page, ids().draws.name); // POLY-209 §5: options show once something is typed
    await expect(SEL.badge(page.getByRole('treeitem', { name: new RegExp(ids().draws.name) }))).toHaveText('Contra · Dr');
    await page.getByLabel('Search by name').fill(ids().reimb.name);
    await expect(SEL.badge(page.getByRole('treeitem', { name: new RegExp(ids().reimb.name) }))).toHaveText('Contra · Cr');
  });
  test('#je-contra-equity and #je-contra-income: the lines read "<name>, which offsets <Class>, goes up by …"  [red if: the plain sentence or the class side is used]', async ({ page }) => {
    await openTx(page);
    await page.getByRole('button', { name: 'New journal entry', exact: true }).click();
    const d = SEL.dialog(page);
    await chooseAccount(page, 1, new RegExp(ids().draws.name));
    await d.getByRole('textbox', { name: 'Debit, line 1' }).fill('2000.00');
    await expect(d.getByText(`Normal balance Dr · ${ids().draws.name}, which offsets Equity, goes up by $2,000.00.`, { exact: true })).toBeVisible();
    await chooseAccount(page, 2, new RegExp(ids().returns.name));
    await d.getByRole('textbox', { name: 'Debit, line 2' }).fill('80.00');
    await expect(d.getByText(`Normal balance Dr · ${ids().returns.name}, which offsets Income, goes up by $80.00.`, { exact: true })).toBeVisible();
  });
  test('#je-contra-asset: a credit on the contra asset goes up', async ({ page }) => {
    await openTx(page);
    await page.getByRole('button', { name: 'New journal entry', exact: true }).click();
    const d = SEL.dialog(page);
    await chooseAccount(page, 1, new RegExp(ids().accumDep.name));
    await d.getByRole('textbox', { name: 'Credit, line 1' }).fill('500.00');
    await expect(d.getByText(`Normal balance Cr · ${ids().accumDep.name}, which offsets Assets, goes up by $500.00.`, { exact: true })).toBeVisible();
  });
  // The ruling's table names /general-ledger: there New journal entry is the row's menu item, which presets line 1 with that account (lead, 2026-12-15).
  test('#je-contra-asset from /general-ledger: the row menu presets the contra asset on line 1 and its credit reads the contra sentence  [red if: the menu passes the class side or no account]', async ({ page }) => {
    await open(page);
    await SEL.actions(page, ids().accumDep.name).click();
    await page.getByRole('menuitem', { name: 'New journal entry on this account', exact: true }).click();
    const d = SEL.dialog(page);
    await d.getByRole('textbox', { name: 'Credit, line 1' }).fill('500.00');
    await expect(d.getByText(`Normal balance Cr · ${ids().accumDep.name}, which offsets Assets, goes up by $500.00.`, { exact: true })).toBeVisible();
  });
  test('#je-gloss: the plain-words popover has the contra paragraph', async ({ page }) => {
    await openTx(page);
    await page.getByRole('button', { name: 'New journal entry', exact: true }).click();
    await SEL.dialog(page).getByRole('button', { name: 'Debit and credit, in plain words' }).click();
    const pop = page.getByRole('dialog', { name: 'Debit and credit, in plain words' });
    await expect(pop.getByText('A contra account takes the opposite side of its class, so its balance comes off the class’s total. Its line says what happens to its own balance: “Accumulated depreciation, which offsets Assets, goes up by $500.00.”', { exact: true })).toBeVisible();
  });
});

test.describe('Edit account (#edit-*)', () => {
  test.use(state('owner'));
  const edit = async (page: Page, name: string) => {
    await SEL.actions(page, name).click();
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    const d = page.getByRole('dialog', { name: 'Edit account' });
    await expect(d).toBeVisible();
    return d;
  };
  test('the menu item is "Edit" (Rename is gone) and opens "Edit account" with Cancel and Save  [red if: the old Rename item stays]', async ({ page }) => {
    await open(page);
    await SEL.actions(page, ids().sailboat.name).click();
    await expect(page.getByRole('menuitem', { name: /^rename$/i })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    const d = page.getByRole('dialog', { name: 'Edit account' });
    await expect(d.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await expect(d.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  });
  test('#edit-unused: an unused account turns contra: PATCH sends { name, contra: true }; the row reads "Contra · Cr"  (changes Tractor)', async ({ page }) => {
    await open(page);
    const d = await edit(page, ids().editable.name);
    await expect(SEL.sw(d)).toHaveAttribute('aria-checked', 'false');
    await expect(SEL.sw(d)).not.toHaveAttribute('aria-disabled', 'true');
    await SEL.sw(d).click();
    const req = page.waitForRequest((r) => r.method() === 'PATCH' && new URL(r.url()).pathname === `/api/v1/entities/${ids().entity}/accounts/${ids().editable.id}`);
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    expect((await req).postDataJSON()).toEqual({ name: ids().editable.name, contra: true });
    await expect(SEL.badge(SEL.row(page, ids().editable.name))).toHaveText('Contra · Cr');
  });
  test('#edit-locked: an account with entries: the switch is locked with the entries reason; the name can still change  [red if: contraLock is ignored]', async ({ page }) => {
    await open(page);
    const d = await edit(page, ids().used.name);
    await expect(SEL.sw(d)).toHaveAttribute('aria-checked', 'true');
    await expect(SEL.sw(d)).toHaveAttribute('aria-disabled', 'true');
    await expect(d.getByText('Can’t be changed: it has entries. The name can. If it’s wrong, add a new account with the right setting and move the entries to it with Correct entry.', { exact: true })).toBeVisible();
    await expect(d.getByLabel(/^name/i)).toBeEditable();
  });
  test('the children lock: "Can’t be changed: it has accounts under it. The name can."', async ({ page }) => {
    await open(page);
    const d = await edit(page, ids().parent.name);
    await expect(SEL.sw(d)).toHaveAttribute('aria-disabled', 'true');
    await expect(d.getByText('Can’t be changed: it has accounts under it. The name can.', { exact: true })).toBeVisible();
  });
  test('the parent lock: a sub-account of a contra account shows the switch on and locked with the Add line', async ({ page }) => {
    await open(page);
    const d = await edit(page, ids().cchild.name);
    await expect(SEL.sw(d)).toHaveAttribute('aria-checked', 'true');
    await expect(SEL.sw(d)).toHaveAttribute('aria-disabled', 'true');
    await expect(d.getByText(UNDER_CONTRA(ids().cparent.number), { exact: true })).toBeVisible();
  });
  test('#edit-refused: a first entry that arrives after Edit opened: Save answers 409 and the dialog says nothing was saved, Close only  (posts on Trailer)', async ({ page }) => {
    await open(page);
    const d = await edit(page, ids().racer.name);
    await d.getByLabel(/^name/i).fill(`Trailer renamed ${tag()}`);
    await SEL.sw(d).click();
    const r = await page.request.post(`${base}/api/v1/entities/${ids().entity}/journal-entries`, { headers: { origin: base }, data: { kind: 'opening', accountId: ids().racer.id, postingDate: '2026-01-01', amount: '10.00' } });
    expect(r.status()).toBe(201);
    const res = page.waitForResponse((x) => x.request().method() === 'PATCH' && new URL(x.url()).pathname.endsWith(`/accounts/${ids().racer.id}`));
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    expect((await res).status()).toBe(409);
    await expect(d.getByText(`Not saved. ${ids().racer.number} ${ids().racer.name} got its first entry after this opened, so it can’t change to or from contra now and nothing was saved. The name wasn’t saved either; close and rename it again.`, { exact: true })).toBeVisible();
    await expect(d.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    await expect(d.getByRole('button', { name: 'Close', exact: true }).last()).toBeVisible();
    expect(await sql(`SELECT name, contra::text FROM public.ledger_account WHERE id = '${ids().racer.id}'`)).toEqual([[ids().racer.name, 'false']]);
  });
});

test.describe('Edit account: the toasts and the 422 note (Addendum 2 point 5a, 5b; spec table @ a94680d6)', () => {
  test.use(state('owner'));
  const edit = async (page: Page, name: string) => {
    await SEL.actions(page, name).click();
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    return page.getByRole('dialog', { name: 'Edit account' });
  };
  const patches = (page: Page) => {
    const got: string[] = [];
    page.on('request', (r) => { if (r.method() === 'PATCH' && /\/accounts\/[0-9a-f-]{36}$/.test(new URL(r.url()).pathname)) got.push(r.postData() ?? ''); });
    return got;
  };
  const t = () => ids().toasts;
  // Mutants: one toast for every case; the rename toast shown when only the switch moved; the switch toast missing its period.
  test('only the name: "Renamed <number> to <name>", and nothing about contra  (renames Barn)', async ({ page }) => {
    await open(page);
    const d = await edit(page, t().nameOnly.name);
    const NAME = `Barn renamed ${tag()}`;
    await d.getByLabel(/^name/i).fill(NAME);
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(SEL.toast(page)).toContainText(`Renamed ${t().nameOnly.number} to ${NAME}`);
    await expect(SEL.toast(page)).not.toContainText('contra account');
  });
  test('only the switch, on: "<number> <name> is now a contra account."  (Silo)', async ({ page }) => {
    await open(page);
    const d = await edit(page, t().onOnly.name);
    await SEL.sw(d).click();
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(SEL.toast(page)).toContainText(`${t().onOnly.number} ${t().onOnly.name} is now a contra account.`);
    await expect(SEL.toast(page)).not.toContainText('Renamed');
  });
  test('only the switch, off: "<number> <name> is no longer a contra account."  (Kiln depreciation)', async ({ page }) => {
    await open(page);
    const d = await edit(page, t().offOnly.name);
    await SEL.sw(d).click();
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(SEL.toast(page)).toContainText(`${t().offOnly.number} ${t().offOnly.name} is no longer a contra account.`);
  });
  test('the name and the switch, on: "Renamed <number> to <name>. It is now a contra account."  (Shed)', async ({ page }) => {
    await open(page);
    const d = await edit(page, t().bothOn.name);
    const NAME = `Shed depreciation ${tag()}`;
    await d.getByLabel(/^name/i).fill(NAME);
    await SEL.sw(d).click();
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(SEL.toast(page)).toContainText(`Renamed ${t().bothOn.number} to ${NAME}. It is now a contra account.`);
  });
  test('the name and the switch, off: "Renamed <number> to <name>. It is no longer a contra account."  (Mill depreciation)', async ({ page }) => {
    await open(page);
    const d = await edit(page, t().bothOff.name);
    const NAME = `Mill ${tag()}`;
    await d.getByLabel(/^name/i).fill(NAME);
    await SEL.sw(d).click();
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(SEL.toast(page)).toContainText(`Renamed ${t().bothOff.number} to ${NAME}. It is no longer a contra account.`);
  });
  // Addendum 2 point 2: the dialog compares name.normalize('NFC').trim() and the switch with the row; spaces alone are no change.
  test('nothing changed, and only surrounding spaces added: the dialog closes with no request and no toast  [red if: Save always sends]', async ({ page }) => {
    await open(page);
    const sentPatches = patches(page);
    let d = await edit(page, t().nothing.name);
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(d).toHaveCount(0);
    d = await edit(page, t().nothing.name);
    await d.getByLabel(/^name/i).fill(`  ${t().nothing.name}  `);
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(d).toHaveCount(0);
    await page.waitForTimeout(300); // a request would have left by now: the button's handler is synchronous up to fetch
    expect(sentPatches).toEqual([]);
    await expect(SEL.toast(page).filter({ hasText: t().nothing.name })).toHaveCount(0);
  });
  // 5b: contra_parent is reachable only by a raw call, so the 422 is mocked. Wording: <name> read as the row's name (nothing was saved); see test-seam.md.
  test('a mocked 422 contra_parent: the note, the dialog open, the switch locked with its line, Save still enabled  (Truck depreciation, nothing written)', async ({ page }) => {
    await open(page);
    await page.route(`**/api/v1/entities/${ids().entity}/accounts/${ids().cchild.id}`, (r) => r.request().method() === 'PATCH'
      ? r.fulfill({ status: 422, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify({ code: 'contra_parent' }) })
      : r.continue());
    const d = await edit(page, ids().cchild.name);
    await d.getByLabel(/^name/i).fill(`Truck depreciation ${tag()}`);
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    const c = ids().cchild;
    await expect(d.getByText(`Not saved. ${c.number} ${c.name} is under ${ids().cparent.number} ${ids().cparent.name}, a contra account, so it must be one too, and nothing was saved.`, { exact: true })).toBeVisible();
    await expect(d).toBeVisible();
    await expect(SEL.sw(d)).toHaveAttribute('aria-checked', 'true');
    await expect(SEL.sw(d)).toHaveAttribute('aria-disabled', 'true');
    await expect(d.getByText(UNDER_CONTRA(ids().cparent.number), { exact: true })).toBeVisible();
    await expect(d.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  });
});

test.describe('the Edit item appears where Rename did (Addendum 1 point 2)', () => {
  test.use(state('owner'));
  const items = async (page: Page, label: RegExp) => {
    const b = page.getByRole('button', { name: label });
    if ((await b.count()) === 0) return [] as string[]; // no menu at all: no Edit either
    await b.first().click();
    const names = await page.getByRole('menuitem').allTextContents();
    await page.keyboard.press('Escape');
    return names.map((n) => n.trim());
  };
  test('1900 Suspense and the custodial 1100-NNN have no Edit; a category has one  [red if: Edit shows everywhere]', async ({ page }) => {
    await open(page);
    expect(await items(page, /^Actions for 1900 /)).not.toContain('Edit');
    expect(await items(page, new RegExp(`^Actions for ${ids().custodialNumber} `))).not.toContain('Edit');
    expect(await items(page, new RegExp(`^Actions for .*${ids().fees.name}$`))).toContain('Edit');
  });
});

test.describe('Correct an opening entry from Transactions › Posted (Addendum 2 point 6)', () => {
  test.use(state('owner'));
  const correctOpening = async (page: Page, name: string) => {
    await page.goto(`${base}/transactions?entity=${ids().entity}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('tab', { name: /^Posted/ }).click();
    const row = page.getByRole('row').filter({ hasText: `Opening balance · ${name}` }).first();
    await row.getByRole('button', { name: /^JE-\d{6}$/ }).click();
    await page.getByRole('button', { name: 'Correct entry', exact: true }).click();
    return page.getByRole('dialog', { name: 'Correct opening balance' });
  };
  // Mutant: the leg's class inferred from its normal side (a contra asset, Cr, opens as a liability: "What you owe on …").
  // Lead's pick (2026-12-15, designer's built-screen check): no badge in the subtitle, which names no account; the contra sentence on the line carries it.
  test('the contra asset\'s opening (posted earlier in this file) reads the contra opening line and help; the subtitle has no badge  [red if: it reads "What you owe on"]', async ({ page }) => {
    const d = await correctOpening(page, ids().accumDep.name);
    await expect(d.getByText('What it takes off Assets on that date: for accumulated depreciation, the depreciation taken so far.', { exact: true })).toBeVisible();
    await expect(d.getByText(`Normal balance Cr · ${ids().accumDep.name}, which offsets Assets, starts at $6,000.00.`, { exact: true })).toBeVisible();
    await expect(d.locator('.je-modal-subtitle .contra-badge')).toHaveCount(0);
    await expect(d.locator('.je-modal-subtitle')).toContainText('Opening balance · ');
    await expect(d.getByText(/What you owe on/)).toHaveCount(0);
  });
  test('a plain liability\'s opening still reads "What you owe on <name> starts at <amount>."', async ({ page }) => {
    const d = await correctOpening(page, ids().loan.name);
    await expect(d.getByText(`Normal balance Cr · What you owe on ${ids().loan.name} starts at $9,000.00.`, { exact: true })).toBeVisible();
  });
});

test.describe('a viewer', () => {
  test.use(state('viewer'));
  test('sees the badges and no Edit, no Add account  [red if: the badge is a manager-only element]', async ({ page }) => {
    await open(page);
    await expect(SEL.badge(SEL.row(page, ids().accumDep.name))).toHaveText('Contra · Cr');
    await expect(SEL.badge(SEL.row(page, ids().draws.name))).toHaveText('Contra · Dr');
    await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Add account$/ })).toHaveCount(0);
  });
});
