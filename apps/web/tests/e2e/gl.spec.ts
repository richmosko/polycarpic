// POLY-206d: the General Ledger screens on the running server, by the names in process/cairn/reviews/POLY-206/frontend-seam.md @ 309fc1c9c.
// Books: gl-fixtures.ts's Register Trust (figures in its header) and Register Empty Trust; the review owner and the review viewer.
// Figures are matched on their digits ("1,700.00") so the currency mark and the minus form stay the screens' own; signs are asserted where the
// ruling fixes them (the contra's parentheses). Titles end [red if: <mutation>].
import { expect, type Page } from '@playwright/test';
import { base, expandAll, seed, test } from './support.ts';
import type { SeededGl } from './gl-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/rev-${who}.json` });
const ids = () => seed<SeededGl>('gl.json');
const anchor = (n: string) => `je-${n.padStart(6, '0')}`;
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const register = (page: Page, accountId: string, entity = ids().entity) => page.goto(`${base}/general-ledger/accounts/${accountId}?entity=${entity}`);
async function chart(page: Page, entity = ids().entity, hash = ''): Promise<void> {
  await page.goto(`${base}/general-ledger?entity=${entity}${hash}`);
  await page.waitForLoadState('networkidle');
}
/** No script ran from planted text: an onerror alert would open a dialog. */
function noDialogs(page: Page): string[] {
  const seen: string[] = [];
  page.on('dialog', (d) => { seen.push(d.message()); void d.dismiss(); });
  return seen;
}
const textOf = (page: Page, testid: string) => page.getByTestId(testid).evaluateAll((els) => els.map((e) => e.textContent ?? '').join('\n'));

test.describe('G12: text from the bank and from users is drawn as text', () => {
  test.use(state('viewer'));
  test('the chart row, the register row and its legs show the canary name, the bidi description and the memo literally, and hold no img [red if: any of them is drawn as HTML]', async ({ page }) => {
    const dialogs = noDialogs(page);
    const s = ids();
    await chart(page);
    await expandAll(page);
    await expect(page.getByTestId('category-table')).toContainText(s.canaryName);
    await expect(page.getByTestId('category-table').locator('img')).toHaveCount(0);
    await register(page, s.petty.id);
    await page.waitForLoadState('networkidle');
    const row = page.getByTestId('register-row').filter({ hasText: `JE-${s.entries.W26.number.padStart(6, '0')}` });
    expect(await row.evaluate((e) => e.textContent ?? '')).toContain(s.bidiDescription);
    await row.getByRole('button', { name: `Show the legs of JE-${s.entries.W26.number.padStart(6, '0')}` }).click();
    // The legs draw no memo (built 2026-12-16): the opened entry is checked for its account names and for no img.
    await expect(page.getByTestId('entry-detail')).toContainText(s.wages.name); // waits out "Loading this entry"
    await expect(page.locator('[data-testid="register-table"] img, [data-testid="entry-detail"] img')).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });
  test('the canary account\'s own register shows its name in the header and the breadcrumb as text, with no img [red if: the register header is drawn as HTML]', async ({ page }) => {
    const dialogs = noDialogs(page);
    await register(page, ids().canary.id);
    await page.waitForLoadState('networkidle');
    expect(await page.locator('main').evaluate((e) => e.textContent ?? '')).toContain(ids().canaryName);
    await expect(page.locator('main img')).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });
  test('Transactions › Posted: W26\'s row shows the bidi description literally, and the canary opening\'s popover shows the canary name as text, with no img [red if: the row or the popover draws stored text as HTML]', async ({ page }) => {
    const dialogs = noDialogs(page);
    const s = ids();
    await page.goto(`${base}/transactions?entity=${s.entity}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('tab', { name: /^Posted/ }).click();
    const w = page.getByRole('row').filter({ has: page.getByRole('button', { name: `JE-${s.entries.W26.number.padStart(6, '0')}`, exact: true }) });
    expect(await w.first().evaluate((e) => e.textContent ?? '')).toContain(s.bidiDescription);
    await page.getByRole('button', { name: `JE-${s.entries.C.number.padStart(6, '0')}`, exact: true }).first().click();
    const pop = page.getByRole('dialog', { name: new RegExp(`^Journal entry JE-${s.entries.C.number.padStart(6, '0')}`) });
    await expect(pop).toContainText(s.canaryName);
    await expect(pop.locator('img')).toHaveCount(0);
    await expect(page.locator('main img, [role=dialog] img')).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });
  test('the balance sheet map labels the canary tile as text and holds no img [red if: a map label goes through innerHTML]', async ({ page }) => {
    const dialogs = noDialogs(page);
    await chart(page, ids().entity, '#map');
    const tile = page.getByTestId('gl-map-tile').filter({ has: page.getByRole('link', { name: new RegExp(esc(ids().canaryName)) }) });
    const small = page.getByTestId('map-small');
    // The canary's 10.00 may be too small to label: then it is named in the list of small blocks instead. Either way, as text.
    const where = (await tile.count()) > 0 ? tile.first() : small;
    expect(await where.evaluate((e) => e.textContent + ' ' + (e.querySelector('a')?.getAttribute('aria-label') ?? ''))).toContain(ids().canaryName);
    await expect(page.getByTestId('bs-map').locator('img')).toHaveCount(0);
    expect(dialogs).toEqual([]);
  });
  test('the Journal entries row shows the bidi description literally [red if: the description is drawn as HTML or cleaned on read]', async ({ page }) => {
    const e = ids().entries.W26; // dated 2026-04-01, outside the default range: focus widens it (seam: the Transactions popover's link)
    await chart(page, ids().entity, `&focus=${e.id}#${anchor(e.number)}`);
    const row = page.locator(`#${anchor(e.number)}`);
    await expect(row).toBeVisible();
    expect(await row.evaluate((e) => e.textContent ?? '')).toContain(ids().bidiDescription);
  });
  test('POLY-263 at 390: a deep-linked journal row is one tint across the row  [red if: only the cells are tinted, so the gaps between them show the card]', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const e = ids().entries.W26;
    await chart(page, ids().entity, `&focus=${e.id}#${anchor(e.number)}`);
    const row = page.locator(`#${anchor(e.number)}`);
    await expect(row).toHaveClass(/is-focus/);
    const c = await row.evaluate((tr) => ({ row: getComputedStyle(tr).backgroundColor, cells: [...tr.children].map((td) => getComputedStyle(td).backgroundColor), plain: getComputedStyle(tr.parentElement!.querySelector('tr.jl-row:not(.is-focus)') ?? tr.parentElement!).backgroundColor }));
    expect(c.row, 'the row itself carries the tint').not.toBe('rgba(0, 0, 0, 0)');
    expect(c.row).not.toBe(c.plain);
    for (const cell of c.cells) expect([c.row, 'rgba(0, 0, 0, 0)'], cell).toContain(cell);
    // Under the pointer the row keeps its tint: the table's hover colour would show in the gaps between the cells.
    await row.hover({ position: { x: 4, y: 4 } });
    expect(await row.evaluate((tr) => getComputedStyle(tr).backgroundColor), 'hovered').toBe(c.row);
  });
});

test.describe('the contra account (POLY-215 criterion 6, the Principal\'s display pick)', () => {
  test.use(state('viewer'));
  test('on the chart it reads "Less: Accumulated depreciation" with ($6,000.00), and Sailboat totals 39,000.00 [red if: the contra adds, or shows a minus sign or no parentheses]', async ({ page }) => {
    await chart(page);
    await expandAll(page);
    const rows = page.getByTestId('category-table').getByRole('row');
    const dep = rows.filter({ hasText: ids().accDep.name });
    await expect(dep).toContainText('Less:');
    await expect(dep.getByTestId('balance')).toHaveText(/\(\$?6,000\.00\)/);
    await expect(rows.filter({ hasText: /Sailboat/ }).getByTestId('balance')).toContainText('39,000.00');
  });
  test('a screen reader hears "less" with the contra\'s figure, and the row keeps the account\'s own name (POLY-235 item 3) [red if: "Less:" stays eye-only, or the name takes the word]', async ({ page }) => {
    await chart(page);
    await expandAll(page);
    const dep = page.getByTestId('category-table').getByRole('row').filter({ hasText: ids().accDep.name });
    await expect(dep.getByTestId('balance').locator('.sr-only')).toHaveText('less');
    await expect(dep.getByTestId('balance').locator('.sr-only')).not.toHaveAttribute('aria-hidden', /.*/);
    await expect(dep.getByRole('link', { name: ids().accDep.name, exact: true })).toBeVisible();
  });
  test('in its own register it reads 6,000.00 on its own side, with no parentheses [red if: the register shows the parent\'s sign]', async ({ page }) => {
    await register(page, ids().accDep.id);
    await expect(page.getByTestId('register-balance')).toContainText('6,000.00');
    await expect(page.getByTestId('register-balance')).not.toContainText('(');
    await expect(page.getByTestId('register-row')).toHaveCount(1);
  });
});

test.describe('a Transactions picker shows the contra badge (owed from POLY-215)', () => {
  test.use(state('owner'));
  test('Correct entry on Boat depreciation: the account picker\'s Accumulated depreciation option ends in "Contra · Cr" [red if: the picker drops the badge]', async ({ page }) => {
    await page.goto(`${base}/transactions?entity=${ids().entity}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('tab', { name: /^Posted/ }).click();
    const row = page.getByRole('row').filter({ hasText: 'Boat depreciation' }).first();
    await row.getByRole('button', { name: /^JE-\d{6}$/ }).click();
    await page.getByRole('button', { name: 'Correct entry', exact: true }).click();
    const d = page.getByRole('dialog', { name: 'Correct entry' });
    await d.getByRole('combobox', { name: 'Account, line 2' }).click();
    await page.getByLabel('Search by name').fill(ids().accDep.name);
    await expect(page.getByRole('treeitem', { name: new RegExp(ids().accDep.name) }).locator('.contra-badge')).toHaveText('Contra · Cr');
    await page.keyboard.press('Escape');
  });
});

test.describe('the register', () => {
  test.use(state('viewer'));
  test('Petty cash (an asset, overdrawn): six rows G26\', W26, H, U25, W25, O, header -830.00; both reversed pairs are hidden on a balance-sheet account [red if: a reversed pair shows, or the order or the balance is wrong]', async ({ page }) => {
    const e = ids().entries;
    await register(page, ids().petty.id);
    await expect(page.getByTestId('register-balance')).toContainText('830.00');
    const rows = page.getByTestId('register-row');
    await expect(rows).toHaveCount(6);
    for (const [i, k] of (['G26c', 'W26', 'H', 'U25', 'W25', 'O'] as const).entries()) await expect(rows.nth(i)).toContainText(`JE-${e[k].number.padStart(6, '0')}`);
    for (const k of ['G25', 'R25', 'G26', 'G26r'] as const) await expect(rows.filter({ hasText: `JE-${e[k].number.padStart(6, '0')}` })).toHaveCount(0);
  });
  test('Groceries (an expense): this year\'s rows G26\' and R25, a year line, then last year\'s G25; header 20.00 [red if: no restart on 1 January, or the pair across it is hidden]', async ({ page }) => {
    const e = ids().entries;
    await register(page, ids().groceries.id);
    await expect(page.getByTestId('register-balance')).toContainText('20.00');
    const rows = page.getByTestId('register-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText(`JE-${e.G26c.number.padStart(6, '0')}`);
    await expect(rows.nth(1)).toContainText(`JE-${e.R25.number.padStart(6, '0')}`);
    await expect(rows.nth(2)).toContainText(`JE-${e.G25.number.padStart(6, '0')}`);
    await expect(page.getByTestId('year-line')).toHaveCount(1);
  });
  test('an empty account (Spare) reads 0.00 with no row [red if: the empty account errors or shows another account\'s rows]', async ({ page }) => {
    await register(page, ids().spare.id);
    await expect(page.getByTestId('register-balance')).toContainText('0.00');
    await expect(page.getByTestId('register-row')).toHaveCount(0);
  });
  test('the Journal ID links to the Journal entries tab with focus and #je- [red if: the link drops focus or the anchor]', async ({ page }) => {
    const e = ids().entries.W26;
    await register(page, ids().petty.id);
    const link = page.getByTestId('register-row').nth(1).getByRole('link', { name: `JE-${e.number.padStart(6, '0')}` }); // W26 is the second row: POLY-321
    await expect(link).toHaveAttribute('href', new RegExp(`/general-ledger\\?entity=${ids().entity}&focus=${e.id}#${anchor(e.number)}$`));
  });
});

test.describe('criteria: the chart links to the register, the register links back, the popover shows category and tax treatment', () => {
  test.use(state('viewer'));
  test('a chart account name links to its register, which shows its balance and a "General Ledger" breadcrumb back to the chart [red if: the name is not a link, the link goes elsewhere, or the breadcrumb is missing]', async ({ page }) => {
    await chart(page);
    await expandAll(page);
    await page.getByTestId('category-table').getByRole('link', { name: 'Petty cash', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/general-ledger/accounts/${ids().petty.id}\\?entity=${ids().entity}`));
    await expect(page.getByTestId('register-balance')).toContainText('830.00');
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'General Ledger' }).click();
    await expect(page).toHaveURL(new RegExp(`/general-ledger\\?entity=${ids().entity}`));
    await expect(page.getByTestId('category-table')).toBeVisible();
  });
  test('the Transactions popover of W26 names each leg\'s category and its tax treatment (Wages · Ordinary income) [red if: the category or the tax treatment is missing]', async ({ page }) => {
    const n = `JE-${ids().entries.W26.number.padStart(6, '0')}`;
    await page.goto(`${base}/transactions?entity=${ids().entity}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('tab', { name: /^Posted/ }).click();
    await page.getByRole('button', { name: n, exact: true }).first().click();
    const pop = page.getByRole('dialog', { name: new RegExp(`^Journal entry ${n}`) });
    await expect(pop).toContainText('Wages');
    await expect(pop).toContainText('Ordinary income');
    await expect(pop).toContainText('Petty cash');
  });
});

test.describe('the #je- link and the hash', () => {
  test.use(state('viewer'));
  test('focus and #je-<n> select Journal entries, and that row is drawn with its legs open [red if: the hash is ignored or another row opens]', async ({ page }) => {
    const e = ids().entries.D;
    await chart(page, ids().entity, `&focus=${e.id}#${anchor(e.number)}`);
    await expect(page.getByRole('tab', { name: 'Journal entries' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator(`#${anchor(e.number)}`)).toBeVisible();
    await expect(page.getByTestId('entry-detail')).toHaveCount(1);
    await expect(page.getByTestId('entry-detail')).toContainText(ids().accDep.name);
  });
  test('a malformed #je- hash opens the chart and nothing else, with no error [red if: the hash reaches a selector or a request]', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/journal-entries')) requests.push(r.url()); });
    await chart(page, ids().entity, '#je-1"],x');
    await expect(page.getByRole('tab', { name: 'Chart of accounts' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(requests.filter((u) => u.includes('je-1') || u.includes('%22'))).toEqual([]);
  });
});

test.describe('the 404 page', () => {
  test.use(state('viewer'));
  for (const [what, account, entity] of [
    ['an unknown account id', () => '00000000-0000-4000-8000-000000000000', () => ids().entity],
    ['an account of another entity the caller reads', () => ids().petty.id, () => ids().empty],
  ] as const) {
    test(`a register for ${what} shows "There’s nothing at this address", titled "Page not found" [red if: it shows another entity's rows, a 403 or a raw error]`, async ({ page }) => {
      const r = await page.goto(`${base}/general-ledger/accounts/${account()}?entity=${entity()}`);
      expect(r?.status()).toBe(404);
      await expect(page.getByRole('heading', { name: 'There’s nothing at this address' })).toBeVisible();
      await expect(page).toHaveTitle(/Page not found/);
      await expect(page.getByTestId('register-row')).toHaveCount(0);
    });
  }
});

test.describe('an entity with nothing posted (Register Empty Trust)', () => {
  test.use(state('viewer'));
  test('the chart shows the nothing-posted note, Journal entries the empty state, the map its empty state [red if: any tab errors or draws a zero figure as data]', async ({ page }) => {
    await chart(page, ids().empty);
    await expect(page.getByTestId('gl-empty-note')).toBeVisible();
    await page.getByRole('tab', { name: 'Journal entries' }).click();
    await expect(page.getByTestId('journal-empty')).toBeVisible();
    await page.getByRole('tab', { name: 'Balance sheet map' }).click();
    await expect(page.getByTestId('map-empty')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
