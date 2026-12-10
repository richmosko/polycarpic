// POLY-65: the General Ledger's Chart of accounts tab (DESIGN styled-screens/chart-of-accounts.html at 5449d4f7, 150c7052; ruling Addendum 7).
// Books are chart-fixtures.ts's. The drawn texts and accessible names are the contract; selectors live in SEL, the one place to adjust once the
// markup lands. Titles end [red if: <mutation>]. Red until the page exists. Cases in `Chart Person` run in file order and build on each other.
import { expect, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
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
    for (const n of ['1000', '4000', '5000', '6000', '7000']) expect(numbers).toContain(n);
  });
  test('Add category under a group: the POST answers 201 and the new row appears  [red if: the POST is not made, or the list is not re-read]', async ({ page }) => {
    const { person, total } = ids();
    await open(page, person);
    const posts = sent(page, person, 'POST', 'categories');
    const NAME = `Added ${tag()}`;
    await page.getByRole('button', { name: /^Add a category under 6000 / }).click();
    const d = SEL.dialog(page);
    await d.getByLabel(/^name/i).fill(NAME);
    await d.getByRole('radio').first().check(); // the deductible group offers several treatments: the person picks one
    await d.getByRole('button', { name: /^add category$/i }).click();
    await expect.poll(() => posts).toEqual([201]);
    await expect(SEL.table(page).getByText(NAME, { exact: true })).toBeVisible();
    expect((await SEL.numbers(page)).length).toBe(total + 1);
  });
  test('a same-name sibling is refused in place: 409, the dialog stays and says why  [red if: the refusal is swallowed, or the dialog closes]', async ({ page }) => {
    const { person } = ids();
    await open(page, person);
    const posts = sent(page, person, 'POST', 'categories');
    await page.getByRole('button', { name: /^Add a category under 7000 / }).click();
    const d = SEL.dialog(page);
    await d.getByLabel(/^name/i).fill('Entertainment'); // a category already directly under 7000
    await d.getByRole('button', { name: /^add category$/i }).click();
    await expect.poll(() => posts).toEqual([409]);
    await expect(d).toBeVisible();
    await expect(d.getByRole('alert')).toContainText(/already/i);
  });
  test('Rename a category: the PATCH answers 200 and the row shows the new name  [red if: the name is not re-read]', async ({ page }) => {
    const { person } = ids();
    await open(page, person);
    const patches = sent(page, person, 'PATCH', 'categories');
    const NAME = `Renamed ${tag()}`;
    await page.getByRole('button', { name: /^Rename 7265 / }).click();
    const d = SEL.dialog(page);
    await d.getByLabel(/^name/i).fill(NAME);
    await d.getByRole('button', { name: /^save name$/i }).click();
    await expect.poll(() => patches).toEqual([200]);
    await expect(SEL.table(page).getByText(NAME, { exact: true })).toBeVisible();
  });
  test('the intro ends with the Custodial Accounts sentence and link, and no control edits an asset, liability or equity row  [red if: a system row is editable]', async ({ page }) => {
    await open(page, ids().person);
    await expect(page.getByText(/Assets, liabilities and equity can.t be added or renamed here yet; bank, brokerage and card accounts are added on/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Custodial Accounts' }).first()).toBeVisible();
    for (const n of ['1000', '1200', '2000', '3000']) await expect(page.getByRole('button', { name: new RegExp(`^Rename ${n} `) })).toHaveCount(0);
  });
});

test.describe('a viewer reads and cannot edit', () => {
  test.use(state('viewer'));
  test('the same rows, no Add category and no Rename, and the viewer note  [red if: a control is hidden by CSS only for some, or offered]', async ({ page }) => {
    await open(page, ids().person);
    await expect(page.getByText(/You can view .*chart of accounts/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Add a category/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Rename / })).toHaveCount(0);
    expect((await SEL.numbers(page)).length).toBeGreaterThanOrEqual(ids().total);
  });
  test('a Trust shows its four groups with no category under them  [red if: the empty state is blank]', async ({ page }) => {
    await open(page, ids().trust);
    const numbers = await SEL.numbers(page);
    for (const n of ['4000', '5000', '6000', '7000']) expect(numbers).toContain(n);
    expect(numbers.filter((n) => /^[4-7]\d{3}$/.test(n) && !['4000', '4100', '4200', '5000', '6000', '7000'].includes(n))).toEqual([]);
  });
});
