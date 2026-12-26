// POLY-262: the account picker as a tree on the running server (ruling.md K2 to K7 @ fdeb90acd; design.md layout B; styled-screens/account-picker.html;
// seam.md for the ids). POLY-240 indent, POLY-241 every level opens by keyboard and a parent that takes postings is chosen apart from opening it,
// POLY-260 one look for the five top levels, POLY-261 one line with an ellipsis. Logic is in picker-tree.test.ts; this file holds what only a
// browser shows: keys, focus, geometry and the open-on-value scroll. Books: chart-templates-fixtures.ts's Tpl Source Trust (the trust template:
// 5010 Investment expenses › 5200 Fiduciary fees › 5205 Trustee fees), as its owner, in New journal entry. Titles end [red if: <mutation>].
import { expect, type Locator, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import type { SeededTpl } from './chart-templates-fixtures.ts';

const ids = () => seed<SeededTpl>('chart-templates.json');
const WIDTHS = [
  { name: 'desktop', vp: { width: 1280, height: 800 }, step: 24 },
  { name: 'phone', vp: { width: 390, height: 844 }, step: 16 },
] as const;

const dialog = (p: Page) => p.getByRole('dialog');
const field = (p: Page) => dialog(p).getByRole('combobox', { name: 'Account, line 1' });
const tree = (p: Page) => p.getByRole('tree');
const search = (p: Page) => p.getByLabel('Search by name');
/** A row's own name, never a descendant's. */
const nameOf = (row: Locator) => row.getByTestId('pk-name').first();
async function openEntry(page: Page, vp: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(vp);
  await page.goto(`${base}/transactions?entity=${ids().source}`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'New journal entry', exact: true }).click();
  await field(page).click();
  await expect(tree(page)).toBeVisible();
}
/** The row the search field names as active; it must exist (K6: aria-activedescendant never names a missing id). */
async function active(page: Page): Promise<Locator> {
  const id = await search(page).getAttribute('aria-activedescendant');
  expect(id, 'aria-activedescendant is set').toBeTruthy();
  const row = page.locator(`[id="${id}"]`);
  await expect(row, `#${id} is rendered`).toHaveCount(1);
  await expect(row).toHaveAttribute('role', 'treeitem');
  return row;
}
/** Down until the active row's own name is `name` (at most 40 presses). */
async function downTo(page: Page, name: RegExp): Promise<Locator> {
  for (let i = 0; i < 40; i++) {
    const row = await active(page);
    if (name.test(((await nameOf(row).textContent()) ?? '').trim())) return row;
    await page.keyboard.press('ArrowDown');
  }
  throw new Error(`no row named ${name} within 40 rows`);
}
const leftOf = async (l: Locator) => (await l.boundingBox())!.x;

test.describe('POLY-262: the account picker as a tree', () => {
  test.use({ storageState: 'tests/e2e/.auth/tpl-owner.json' });

  for (const w of WIDTHS) {
    test(`${w.name}: POLY-263 the search field carries a search icon, and the typed text starts after it  [red if: no icon, or the text runs under it]`, async ({ page }) => {
      await openEntry(page, w.vp);
      const icon = page.getByTestId('pk-search-icon');
      await expect(icon).toBeVisible();
      const [i, f] = [(await icon.boundingBox())!, (await search(page).boundingBox())!];
      expect(i.x).toBeGreaterThanOrEqual(f.x);
      expect(i.y).toBeGreaterThanOrEqual(f.y);
      expect(i.y + i.height).toBeLessThanOrEqual(f.y + f.height);
      const pad = await search(page).evaluate((e) => parseFloat(getComputedStyle(e).paddingLeft));
      expect(f.x + pad, 'the text starts right of the icon').toBeGreaterThan(i.x + i.width);
      await expect(icon).toHaveAttribute('aria-hidden', 'true');
    });
  }

  for (const w of WIDTHS) {
    test(`${w.name}: the five top levels drawn alike, closed, names only; focus in the search field  [red if: a Show line, a caption or a number in the list]`, async ({ page }) => {
      await openEntry(page, w.vp);
      await expect(field(page)).toHaveAttribute('aria-haspopup', 'tree');
      await expect(field(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(search(page)).toBeFocused();
      const tops = tree(page).locator('[role="treeitem"][aria-level="1"]');
      await expect(tops).toHaveCount(5);
      const names: string[] = [];
      for (let i = 0; i < 5; i++) {
        const t = tops.nth(i);
        await expect(t).toHaveAttribute('aria-expanded', 'false');
        await expect(t).not.toHaveAttribute('aria-selected', /.*/);
        names.push(((await nameOf(t).textContent()) ?? '').trim());
        // Lead ruling 2026-12-20: the full name, plus the count on a closed parent; never a number.
        await expect(t).toHaveAccessibleName(new RegExp(`^${names[i]}, \\d+ accounts?$`));
      }
      expect(names).toEqual(['Assets', 'Liabilities', 'Equity', 'Income', 'Expenses']);
      expect(await tree(page).locator('[data-testid="pk-name"]').allTextContents(), 'no number beside a name').not.toContainEqual(expect.stringMatching(/^\s*\d{4}/));
      await expect(page.getByTestId('pk-number')).toHaveCount(0);
      await expect(page.getByTestId('combo-cap')).toHaveCount(0);
      await expect(tree(page).getByRole('button', { name: 'show' })).toHaveCount(0);
    });

    test(`${w.name}: by keyboard alone, Right opens each level down to 5205 Trustee fees, one ${w.step}px step a level; Enter chooses it; Esc closes  [red if: only the top levels open, or the step differs]`, async ({ page }) => {
      await openEntry(page, w.vp);
      const chain: Locator[] = [];
      for (const name of [/^Expenses$/, /^Investment expenses$/, /^Fiduciary fees$/]) {
        const row = await downTo(page, name);
        chain.push(row);
        await page.keyboard.press('ArrowRight');
        await expect(row).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('ArrowRight'); // into its first child
      }
      const leaf = await downTo(page, /^Trustee fees$/);
      chain.push(leaf);
      expect(await Promise.all(chain.map((r) => r.getAttribute('aria-level')))).toEqual(['1', '2', '3', '4']);
      await expect(leaf).toHaveAccessibleName('Trustee fees');
      await expect(chain[2]!).toHaveAccessibleName('Fiduciary fees'); // open: no count
      // 5200 takes postings: a parent that can be chosen, apart from its chevron (K6).
      await expect(chain[2]!).toHaveAttribute('aria-selected', 'false');
      // Lead ruling 2026-12-20: the toggle's label names the account without its number.
      await expect(tree(page).getByRole('button', { name: 'Close Fiduciary fees', exact: true })).toHaveCount(1);
      for (const label of await tree(page).getByRole('button', { name: /^(Open|Close) / }).evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label') ?? b.textContent ?? ''))) expect(label, 'no number in a toggle label').not.toMatch(/\d{4}/);
      await expect(chain[0]!).not.toHaveAttribute('aria-selected', /.*/);
      const xs = await Promise.all(chain.map((r) => leftOf(nameOf(r))));
      for (let i = 1; i < xs.length; i++) expect(Math.round(xs[i]! - xs[i - 1]!), `level ${i + 1} is one step in`).toBe(w.step);
      // Left on the leaf moves to its parent; Left again closes it.
      await page.keyboard.press('ArrowLeft');
      expect(await (await active(page)).getAttribute('id')).toBe(await chain[2]!.getAttribute('id'));
      await page.keyboard.press('ArrowLeft');
      await expect(chain[2]!).toHaveAttribute('aria-expanded', 'false');
      await expect(tree(page).getByRole('button', { name: 'Open Fiduciary fees', exact: true })).toHaveCount(1);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await downTo(page, /^Trustee fees$/);
      await page.keyboard.press('Enter');
      await expect(tree(page)).toHaveCount(0);
      await expect(field(page)).toBeFocused();
      await expect(field(page).getByTestId('pk-value')).toHaveText('Trustee fees');
      await expect(field(page)).not.toContainText('5205');
      // Opened again: the chosen deep row is visible inside the list, active and selected, its parents open (K4).
      await field(page).click();
      const chosen = tree(page).getByRole('treeitem', { name: /Trustee fees/ }).first();
      await expect(chosen).toHaveAttribute('aria-selected', 'true');
      expect(await (await active(page)).getAttribute('id')).toBe(await chosen.getAttribute('id'));
      const list = (await tree(page).boundingBox())!;
      const row = (await nameOf(chosen).boundingBox())!;
      expect(row.y, 'below the list top').toBeGreaterThanOrEqual(list.y);
      expect(row.y + row.height, 'above the list foot').toBeLessThanOrEqual(list.y + list.height + 1);
      await page.keyboard.press('Escape');
      await expect(tree(page)).toHaveCount(0);
      await expect(field(page)).toBeFocused();
    });

    test(`${w.name}: every name is one line cut with an ellipsis, its full name in its title; the list spans as drawn  [red if: a name wraps, or the list keeps the field's width on a desktop]`, async ({ page }) => {
      await openEntry(page, w.vp);
      for (const name of [/^Expenses$/, /^Investment expenses$/, /^Fiduciary fees$/]) {
        await downTo(page, name);
        await page.keyboard.press('ArrowRight');
      }
      const names = tree(page).locator('[data-testid="pk-name"]');
      const n = await names.count();
      expect(n).toBeGreaterThan(8);
      for (let i = 0; i < n; i++) {
        const el = names.nth(i);
        if (!(await el.isVisible())) continue;
        const s = await el.evaluate((e) => { const c = getComputedStyle(e); return [c.whiteSpace, c.textOverflow, c.overflowX, c.display]; });
        expect(s, `name ${i}`).toEqual(['nowrap', 'ellipsis', 'hidden', 'block']);
        expect((await el.boundingBox())!.height, `name ${i} is one line`).toBeLessThan(26);
        const title = await el.evaluate((e) => e.closest('[role="treeitem"]')?.getAttribute('title') ?? e.getAttribute('title'));
        expect(title, `name ${i} has its full name`).toBe(((await el.textContent()) ?? '').trim());
      }
      const box = (await tree(page).boundingBox())!;
      const f = (await field(page).boundingBox())!;
      if (w.name === 'phone') {
        expect(Math.abs(box.width - f.width), 'the field’s full width').toBeLessThanOrEqual(3);
        // K16 (ruling @ da646413d): with parents open, the list stays above the dialog's sticky footer and inside the page's right edge.
        const foot = (await dialog(page).locator('.je-modal-footer').boundingBox())!;
        const search_ = (await search(page).boundingBox())!;
        expect(box.y + box.height, 'the list ends above the footer').toBeLessThanOrEqual(foot.y + 1);
        expect(search_.y, 'the search field is above the footer too').toBeLessThanOrEqual(foot.y);
        expect(Math.max(box.x + box.width, search_.x + search_.width), 'inside the right edge').toBeLessThanOrEqual(w.vp.width + 1);
        expect(Math.min(box.x, search_.x), 'inside the left edge').toBeGreaterThanOrEqual(-1);
      }
      else {
        const credit = (await dialog(page).getByRole('textbox', { name: 'Credit, line 1' }).boundingBox())!;
        expect(Math.abs(box.x - f.x), 'left edge at the Account field').toBeLessThanOrEqual(3);
        expect(Math.abs(box.x + box.width - (credit.x + credit.width)), 'right edge under the Credit column').toBeLessThanOrEqual(3);
      }
    });
  }

  test.describe('by touch at 390', () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
    test('POLY-241: a tap opens a level; a parent that takes postings opens from its chevron and is chosen from its name  [red if: a tap on a parent chooses it, or touch cannot open a level]', async ({ page }) => {
      await page.goto(`${base}/transactions?entity=${ids().source}`);
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: 'New journal entry', exact: true }).tap();
      await field(page).tap();
      await expect(tree(page)).toBeVisible();
      const row = (name: string) => tree(page).getByRole('treeitem', { name: new RegExp(`^${name}(, \\d+ accounts?)?$`) });
      for (const name of ['Expenses', 'Investment expenses']) {
        await nameOf(row(name)).tap();
        await expect(row(name)).toHaveAttribute('aria-expanded', 'true');
      }
      await tree(page).getByRole('button', { name: 'Open Fiduciary fees', exact: true }).tap();
      await expect(row('Fiduciary fees')).toHaveAttribute('aria-expanded', 'true');
      await expect(tree(page), 'the chevron opens, it does not choose').toBeVisible();
      await nameOf(row('Fiduciary fees')).tap();
      await expect(tree(page)).toHaveCount(0);
      await expect(field(page).getByTestId('pk-value')).toHaveText('Fiduciary fees');
    });
  });

  test('search: one flat list with the path from the group by name; a number match shows its number; the open tree comes back when cleared  [red if: a path carries a number, or clearing resets the tree]', async ({ page }) => {
    await openEntry(page, WIDTHS[0].vp);
    await downTo(page, /^Expenses$/);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type('trustee fees');
    const hit = tree(page).getByRole('treeitem', { name: 'Trustee fees', exact: true });
    await expect(hit).toContainText('Investment expenses › Fiduciary fees');
    await expect(hit).not.toContainText('5010');
    await expect(hit.getByTestId('pk-number')).toHaveCount(0);
    await search(page).fill('5205');
    await expect(tree(page).getByTestId('pk-number')).toHaveText(['5205']);
    await search(page).fill('');
    await expect(tree(page).locator('[role="treeitem"][aria-level="1"]').filter({ has: page.getByTestId('pk-name').getByText('Expenses', { exact: true }) })).toHaveAttribute('aria-expanded', 'true');
  });
});
