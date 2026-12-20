// POLY-212d: Move account on the running server (DESIGN § Moving an account, account-move.html; ruling §6, §7). Books are move-fixtures.ts's
// `Move Co`: its own owner and viewer, read by no other spec, each case on its own accounts. Texts are MOVE_COPY's and the ruling's, with their
// characters (’ U+2019); selectors live in SEL. Titles end [red if: <mutation>].
import { expect, type Page } from '@playwright/test';
import { base, seed, test, expandAll } from './support.ts';
import { HOSTILE, type Acct, type SeededMove } from './move-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/move-${who}.json` });
const ids = () => seed<SeededMove>('move.json');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SEL = {
  table: (p: Page) => p.getByRole('table', { name: /chart of accounts, by number$/i }),
  /** The chart row whose name is exactly `name`. */
  row: (p: Page, name: string) => SEL.table(p).getByRole('row', { name: new RegExp(`^\\S+ ${esc(name)}( |$)`) }),
  actions: (p: Page, a: Acct) => p.getByRole('button', { name: new RegExp(`^Actions for ${esc(a.number)} `) }),
  dialog: (p: Page) => p.getByRole('dialog'),
  under: (p: Page) => SEL.dialog(p).getByRole('combobox', { name: 'Move under' }),
  search: (p: Page) => SEL.dialog(p).getByRole('searchbox'),
  option: (p: Page, a: Acct) => SEL.dialog(p).getByRole('treeitem', { name: new RegExp(`^(?:[\\d-]+ )?${esc(a.name)}(?:,|$)`) }),
  preview: (p: Page) => SEL.dialog(p).getByTestId('move-preview'),
  rows: (p: Page) => SEL.dialog(p).getByTestId('move-row'),
  save: (p: Page) => SEL.dialog(p).getByRole('button', { name: 'Move account' }),
  refusal: (p: Page) => SEL.dialog(p).getByTestId('move-refusal'),
  toast: (p: Page) => p.getByRole('status').filter({ hasText: /^Moved / }),
};
async function open(page: Page): Promise<void> {
  await page.goto(`${base}/general-ledger?entity=${ids().entity}`);
  await page.waitForLoadState('networkidle');
  await expandAll(page);
}
async function openMove(page: Page, a: Acct): Promise<void> {
  await SEL.actions(page, a).click();
  await page.getByRole('menuitem', { name: 'Move', exact: true }).click();
  await expect(SEL.dialog(page)).toBeVisible();
}
async function choose(page: Page, target: Acct): Promise<void> {
  await SEL.under(page).click();
  await SEL.search(page).fill(target.name);
  await SEL.option(page, target).click();
  await expect(SEL.preview(page)).toBeVisible();
}
/** The superuser's read of the test database, for what the page cannot show. */
async function sql(q: string): Promise<string[][]> {
  const s = seed<{ testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  return must(q, ids().db).rows;
}
const placeOf = async (a: Acct) => (await sql(`SELECT parent_id::text, number FROM public.ledger_account WHERE id = '${a.id}'`))[0]!;
/** A row of New numbers as [name, now, after]. */
const previewRows = async (page: Page) => (await SEL.rows(page).all()).map(async (r) => (await r.getByRole('cell').allTextContents()).map((t) => t.trim()));

test.describe.configure({ mode: 'default' });

test.describe('an owner moves accounts', () => {
  test.use(state('owner'));
  test('a leaf: the dialog is named for it, the preview shows its new number, Save moves it, and the chart shows it under Boats with that number  [red if: Save sends no expect, or the chart is not read again]', async ({ page }) => {
    const { kayak, boats } = ids();
    await open(page);
    await openMove(page, kayak);
    await expect(SEL.dialog(page)).toHaveAccessibleName(`Move ${kayak.number} ${kayak.name}`);
    await choose(page, boats);
    const want = `${boats.number}-001`;
    const rows = await Promise.all(await previewRows(page));
    expect(rows).toEqual([[kayak.name, kayak.number, want]]);
    await expect(SEL.dialog(page).getByTestId('move-count')).toHaveCount(0);
    await SEL.save(page).click();
    await expect(SEL.dialog(page)).toHaveCount(0);
    await expect(SEL.toast(page)).toHaveText(`Moved ${kayak.name} under ${boats.name}. Its number is now ${want}.`);
    await expect(SEL.row(page, kayak.name)).toHaveAccessibleName(new RegExp(`^${esc(want)} ${kayak.name}`));
    expect(await placeOf(kayak)).toEqual([boats.id, want]);
  });
  test('a group: the preview lists it and both accounts under it in chart order, with the count line; after Save each child\'s number follows  [red if: a child keeps its old number]', async ({ page }) => {
    const { trailers, flatbed, utility, yard } = ids();
    await open(page);
    await openMove(page, trailers);
    await choose(page, yard);
    const to = `${yard.number}-001`;
    expect(await Promise.all(await previewRows(page))).toEqual([
      [trailers.name, trailers.number, to], [flatbed.name, flatbed.number, `${to}-001`], [utility.name, utility.number, `${to}-002`]]);
    await expect(SEL.dialog(page).getByTestId('move-count')).toHaveText(`3 accounts get new numbers: ${trailers.name} and the 2 under it, in chart order.`);
    await SEL.save(page).click();
    await expect(SEL.toast(page)).toHaveText(`Moved ${trailers.name} and the 2 accounts under it under ${yard.name}. Its number is now ${to}; the accounts under it follow.`);
    expect([await placeOf(trailers), (await placeOf(flatbed))[1], (await placeOf(utility))[1]]).toEqual([[yard.id, to], `${to}-001`, `${to}-002`]);
  });
  test('the picker: a search lists a left-out place dimmed with its reason, and choosing it does nothing; an offered place previews  [red if: a left-out place is offered, or its reason is missing]', async ({ page }) => {
    const { canoe, oldDock, hullWear, boathouse } = ids();
    await open(page);
    await openMove(page, canoe);
    await SEL.under(page).click();
    const cases: [Acct, string][] = [
      [oldDock, `Inactive. An active account can’t go under an inactive one; make ${oldDock.name} active first.`],
      [hullWear, `A contra account: only contra accounts go under it, and ${canoe.name} isn’t one.`],
    ];
    for (const [place, why] of cases) {
      await SEL.search(page).fill(place.name);
      const opt = SEL.option(page, place);
      await expect(opt).toHaveAttribute('aria-disabled', 'true');
      await expect(opt).toContainText(why);
      await opt.click({ force: true }); // aria-disabled: the click must do nothing
      await expect(SEL.preview(page)).toHaveCount(0);
    }
    await SEL.search(page).fill('Suspense');
    const kept = SEL.dialog(page).getByRole('treeitem', { name: /Suspense/ });
    await expect(kept).toHaveAttribute('aria-disabled', 'true');
    await expect(kept).toContainText('Kept by the books for entries waiting for an account, so nothing goes under it.');
    await SEL.search(page).fill(boathouse.name);
    await expect(SEL.option(page, boathouse)).not.toHaveAttribute('aria-disabled', 'true');
    await SEL.option(page, boathouse).click();
    await expect(SEL.preview(page)).toBeVisible();
    await SEL.dialog(page).getByRole('button', { name: 'Cancel' }).click();
    expect((await placeOf(canoe))[1]).toBe(canoe.number);
  });
  test('the Allocation notice: Painting toward Alternative investment assets says Allocation starts counting it, before Save  [red if: the notice is missing when the class changes]', async ({ page }) => {
    const { painting, alternative } = ids();
    await open(page);
    await openMove(page, painting);
    await choose(page, alternative);
    await expect(SEL.dialog(page).getByTestId('move-alloc')).toContainText(`Allocation will start counting ${painting.name} as Alternative investment assets, for past dates too.`);
    await SEL.dialog(page).getByRole('button', { name: 'Cancel' }).click();
    expect((await placeOf(painting))[1]).toBe(painting.number);
  });
  test('preview_stale: another session takes the number; Save answers the note, the row is redrawn and marked changed, nothing is saved by itself; Save again moves it  [red if: the dialog saves on its own, or keeps the old number]', async ({ page, browser }) => {
    const { rowboat, sculler, docks, entity } = ids();
    await open(page);
    await openMove(page, rowboat);
    await choose(page, docks);
    expect(await Promise.all(await previewRows(page))).toEqual([[rowboat.name, rowboat.number, `${docks.number}-001`]]);
    // The second session: its own browser context, the same owner, through the API as the dialog does.
    const other = await browser.newContext(state('owner'));
    try {
      const api = `${base}/api/v1/entities/${entity}/accounts/${sculler.id}`;
      const p = await other.request.get(`${api}/move-preview?parentId=${docks.id}`);
      expect(p.status()).toBe(200);
      const m = await other.request.post(`${api}/move`, { headers: { origin: base }, data: { parentId: docks.id, expect: (await p.json()).expect } });
      expect(m.status()).toBe(200);
    } finally { await other.close(); }
    await SEL.save(page).click();
    await expect(SEL.refusal(page)).toHaveAttribute('data-code', 'preview_stale');
    await expect(SEL.refusal(page)).toContainText(`Not moved: the numbers changed. The chart changed after this opened, so ${rowboat.name} would now be ${docks.number}-002.`);
    await expect(SEL.rows(page).first()).toHaveAttribute('data-changed', 'true');
    expect(await Promise.all(await previewRows(page))).toEqual([[expect.stringContaining(rowboat.name), rowboat.number, `${docks.number}-002`]]);
    await page.waitForTimeout(500);
    expect(await placeOf(rowboat)).toEqual([expect.any(String), rowboat.number]);
    await SEL.save(page).click();
    await expect(SEL.dialog(page)).toHaveCount(0);
    expect(await placeOf(rowboat)).toEqual([docks.id, `${docks.number}-002`]);
  });
  test('a hostile name is text: the dialog title and the preview show the markup as characters, no element is made from it, in the picker either, and no script runs  [red if: a name is rendered as HTML (a {@html} on the picker\'s name)]', async ({ page }) => {
    const { hostile, boathouse } = ids();
    const alerts: string[] = [];
    page.on('dialog', async (d) => { alerts.push(d.message()); await d.dismiss(); });
    await open(page);
    await openMove(page, hostile);
    await expect(SEL.dialog(page)).toHaveAccessibleName(`Move ${hostile.number} ${HOSTILE}`);
    await choose(page, boathouse);
    await expect(SEL.preview(page)).toContainText(HOSTILE);
    expect(await SEL.dialog(page).locator('img, b').count()).toBe(0);
    await SEL.dialog(page).getByRole('button', { name: 'Cancel' }).click();
    // The same name as a place in another account's picker (a search marks part of it).
    await openMove(page, ids().canoe);
    await SEL.under(page).click();
    await SEL.search(page).fill(hostile.number); // the search matches at a word's start, and the name's words start with markup
    await expect(SEL.option(page, hostile)).toContainText(HOSTILE);
    expect(await SEL.dialog(page).locator('img, b').count()).toBe(0);
    await page.keyboard.press('Escape');
    await SEL.dialog(page).getByRole('button', { name: 'Cancel' }).click();
    expect(alerts).toEqual([]);
  });
});

test.describe('a viewer', () => {
  test.use(state('viewer'));
  test('has no Move anywhere: no Actions menu on a hand-added row, and no Move item  [red if: canMove is true for a viewer]', async ({ page }) => {
    await open(page);
    await expect(SEL.row(page, ids().boathouse.name)).toBeVisible();
    await expect(SEL.actions(page, ids().boathouse)).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Move', exact: true })).toHaveCount(0);
  });
});
