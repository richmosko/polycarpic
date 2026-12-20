// POLY-65: the General Ledger's Chart of accounts tab (DESIGN styled-screens/chart-of-accounts.html at 5449d4f7, 150c7052; ruling Addendum 7).
// Books are chart-fixtures.ts's. The drawn texts and accessible names are the contract; selectors live in SEL, the one place to adjust once the
// markup lands. Titles end [red if: <mutation>]. Red until the page exists. Cases in `Chart Person` run in file order and build on each other.
import { expect, type Page } from '@playwright/test';
import { base, seed, test, expandAll } from './support.ts';
import type { SeededChart } from './chart-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/chart-${who}.json` });
const ids = () => seed<SeededChart>('chart.json');
const tag = () => String(Date.now()).replace(/\d/g, (d) => 'abcdefghij'[+d]!); // letters only: a digit run in a name would trip the name warning
const SEL = {
  table: (p: Page) => p.getByRole('table', { name: /chart of accounts, by number$/i }),
  numbers: async (p: Page) => (await SEL.table(p).getByRole('rowheader').allTextContents()).map((t) => t.trim().split(/\s/)[0]!),
  dialog: (p: Page) => p.getByRole('dialog'),
};
async function open(page: Page, entity: string): Promise<void> {
  await page.goto(`${base}/general-ledger?entity=${entity}`);
  await page.waitForLoadState('networkidle');
  await expandAll(page); // POLY-209: parents start closed
}
/** The statuses of one kind of call to the entity's API, collected as they happen. */
const sent = (page: Page, entity: string, method: string, tail: string) => {
  const got: number[] = [];
  page.on('response', (r) => { if (r.request().method() === method && [`/api/v1/entities/${entity}/${tail}`].some((b) => new URL(r.url()).pathname === b || new URL(r.url()).pathname.startsWith(`${b}/`))) got.push(r.status()); });
  return got;
};

test.describe.configure({ mode: 'default' });

test.describe('an owner reads and edits the chart', () => {
  test.use(state('owner'));
  test('every account is a row in number order, the template under its four groups  [red if: a row is dropped, or the order is by name]', async ({ page }) => {
    await open(page, ids().person);
    await expect(page.getByRole('tab', { name: 'Chart of accounts', selected: true })).toBeVisible();
    const numbers = await SEL.numbers(page);
    expect(numbers.length).toBe(ids().total);
    expect(numbers).toEqual([...numbers].sort());
    for (const n of ['1000', '4000', '5000', '5010', '6000', '7000']) expect(numbers).toContain(n); // POLY-243: 5000 Expenses holds 5010, 6000, 7000
  });
  test('Add account under a group: the POST …/accounts answers 201 and the new row appears, with no held-at question  [red if: the POST is not made, or the list is not re-read, or a category is asked about an institution]', async ({ page }) => {
    const { person, total } = ids();
    await open(page, person);
    const posts = sent(page, person, 'POST', 'accounts');
    const NAME = `Added ${tag()}`;
    await page.getByRole('button', { name: /^Add an account under 6000 / }).click();
    const d = SEL.dialog(page);
    await expect(d.getByText('Is it held at a bank, brokerage or other financial institution?')).toHaveCount(0); // a category is never held at an institution
    await d.getByLabel(/^name/i).fill(NAME);
    await d.getByRole('radio').first().check(); // the deductible group offers several treatments: the person picks one
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect.poll(() => posts).toEqual([201]);
    await expect(SEL.table(page).getByText(NAME, { exact: true })).toBeVisible();
    expect((await SEL.numbers(page)).length).toBe(total + 1);
  });
  test('a same-name sibling is refused in place: 409, the dialog stays and says why  [red if: the refusal is swallowed, or the dialog closes]', async ({ page }) => {
    const { person } = ids();
    await open(page, person);
    const posts = sent(page, person, 'POST', 'accounts');
    await page.getByRole('button', { name: /^Add an account under 7000 / }).click();
    const d = SEL.dialog(page);
    await d.getByLabel(/^name/i).fill('Entertainment'); // a category already directly under 7000
    await d.getByRole('button', { name: /^add account$/i }).click();
    await expect.poll(() => posts).toEqual([409]);
    await expect(d).toBeVisible();
    await expect(d.getByRole('alert')).toContainText('is already under 7000');
  });
  // POLY-215 (ruling §5, DESIGN § Contra accounts): Rename became Edit, titled Edit account, footer Cancel and Save.
  test('Edit an account\'s name: the PATCH …/accounts answers 200 and the row shows the new name  [red if: the name is not re-read]', async ({ page }) => {
    const { person } = ids();
    await open(page, person);
    const patches = sent(page, person, 'PATCH', 'accounts');
    const NAME = `Renamed ${tag()}`;
    await page.getByRole('button', { name: /^Actions for 7265 / }).click();
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    const d = page.getByRole('dialog', { name: 'Edit account' });
    await d.getByLabel(/^name/i).fill(NAME);
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => patches).toEqual([200]);
    await expect(SEL.table(page).getByText(NAME, { exact: true })).toBeVisible();
  });
  test('the page line says a manager adds an account anywhere and links Custodial Accounts; the old "can\'t be added or renamed here yet" sentence is gone  [red if: the withdrawn sentence stays]', async ({ page }) => {
    await open(page, ids().person);
    await expect(page.getByText(/A manager or owner adds an account anywhere in it, and moves one with Move in its menu\./)).toBeVisible();
    await expect(page.getByText(/can.t be added or renamed here yet/)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Custodial Accounts' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Add an account under 1000 / })).toBeVisible();
    for (const n of ['1000', '1200', '2000', '3000']) await expect(page.getByRole('button', { name: new RegExp(`^Actions for ${n} `) })).toHaveCount(0); // a class row or system row has no actions menu
  });
});

test.describe('a viewer reads and cannot edit', () => {
  test.use(state('viewer'));
  test('the same rows, no Add account and no actions menu, and the viewer note  [red if: a control is hidden by CSS only for some, or offered]', async ({ page }) => {
    await open(page, ids().person);
    await expect(page.getByText(/You can view .*chart of accounts/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Add an account/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(0);
    expect((await SEL.numbers(page)).length).toBeGreaterThanOrEqual(ids().total);
  });
  test('a Trust shows its four groups with no category under them  [red if: the empty state is blank]', async ({ page }) => {
    await open(page, ids().trust);
    const numbers = await SEL.numbers(page);
    for (const n of ['4000', '5000', '5010', '6000', '7000']) expect(numbers).toContain(n);
    expect(numbers.filter((n) => /^[4-7]\d{3}$/.test(n) && !['4000', '4100', '4200', '5000', '5010', '6000', '7000'].includes(n))).toEqual([]);
  });
});
