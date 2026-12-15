// POLY-133 Addendum 2 (A2.2–A2.5; states: docs/DESIGN/styled-screens/phone-shell.html): the phone shell at 390×844, light and dark. Titles end [red if: <mutation>].
// Signed in as the entities seed's users (no new sign-in, POLY-143): mona owns several entities, nora one.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { base, seed } from './support.ts';
import type { SeededEntities } from './entities-fixtures.ts';

const state = (who: string) => ({ storageState: `tests/e2e/.auth/ent-${who}.json` });
const WIDTH = 390;
const openButton = (page: Page): Locator => page.getByRole('button', { name: 'Open menu', exact: true });
const sheet = (page: Page): Locator => page.getByRole('dialog', { name: 'Menu', exact: true });
const title = (page: Page): Locator => page.getByRole('heading', { level: 1 });
const switcher = (page: Page): Locator => page.getByTestId('top-row').locator('button[aria-haspopup="menu"]').first();
const overflow = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const cookieValue = async (page: Page, name: string): Promise<string | undefined> => (await page.context().cookies()).find((c) => c.name === name)?.value;

for (const mode of ['light', 'dark'] as const) {
  test.describe(`the phone shell, ${mode}`, () => {
    test.use({ ...state('mona'), viewport: { width: WIDTH, height: 844 } });
    test.beforeEach(async ({ context, page }) => {
      if (mode === 'dark') await context.addCookies([{ name: 'poly-theme', value: 'dark', url: base }]);
      await page.goto(`${base}/dashboard`);
      await page.waitForLoadState('networkidle');
    });

    test('two tiers: Open menu (44×44, dialog attributes) left of the selector, the title below; no docked sidebar; no horizontal overflow (A2.2, A2.3)  [red if: the sidebar covers the screen, Open menu is small or unlabelled, or the page scrolls sideways]', async ({ page }) => {
      const btn = openButton(page);
      await expect(btn).toBeVisible();
      await expect(btn).toHaveAttribute('aria-haspopup', 'dialog');
      await expect(btn).toHaveAttribute('aria-expanded', 'false');
      expect(await btn.getAttribute('aria-controls')).toBeTruthy();
      const b = (await btn.boundingBox())!;
      expect([Math.round(b.width), Math.round(b.height)]).toEqual([44, 44]);
      const s = (await switcher(page).boundingBox())!;
      expect(s.x, 'the selector is right of Open menu').toBeGreaterThan(b.x + b.width);
      expect(Math.abs(s.y + s.height / 2 - (b.y + b.height / 2)), 'one tier').toBeLessThan(b.height / 2);
      expect((await title(page).boundingBox())!.y, 'the title is the second tier').toBeGreaterThanOrEqual(b.y + b.height - 1);
      await expect(page.getByTestId('sidebar')).toBeHidden();
      await expect(sheet(page)).toHaveCount(0);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      // A3.2 on a page that passes no actions: /dashboard passes Refresh since POLY-63 (DESIGN §5.2 #book-more-open), /reports passes none
      await page.goto(`${base}/reports`);
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('button', { name: 'More actions' }), 'A3.2: this page passes no actions, so nothing renders').toHaveCount(0);
    });

    // POLY-178 (row 178-2): the sheet's avatar circle is the drawn fill too.
    test('the sheet\'s avatar circle is --secondary, not --sidebar-border  [red if: the circle keeps bg-sidebar-border]', async ({ page }) => {
      await openButton(page).click();
      const circle = sheet(page).getByRole('button', { name: 'Mona Owner' }).locator('span', { hasText: /^M$/ }).first();
      const fill = await circle.evaluate((e) => getComputedStyle(e).backgroundColor);
      const resolve = (token: string) => page.evaluate((t) => { const p = document.createElement('div'); p.style.backgroundColor = `var(${t})`; document.body.append(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c; }, token);
      expect(fill).toBe(await resolve('--secondary'));
      expect(fill).not.toBe(await resolve('--sidebar-border'));
    });

    test('the selector trigger and its open list fit the width (several entities)  [red if: the trigger or the list runs past 390]', async ({ page }) => {
      const t = (await switcher(page).boundingBox())!;
      expect(t.x + t.width).toBeLessThanOrEqual(WIDTH);
      await switcher(page).click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      const m = (await menu.boundingBox())!;
      expect(m.x).toBeGreaterThanOrEqual(0);
      expect(m.x + m.width).toBeLessThanOrEqual(WIDTH);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });

    test('open: a dialog named Menu, focus on the current item, expanded even with sidebar:state=false, the cookie unchanged (A2.4)  [red if: focus stays behind, the sheet follows the rail, or it writes sidebar:state]', async ({ page, context }) => {
      await context.addCookies([{ name: 'sidebar:state', value: 'false', url: base }]);
      await page.reload();
      await page.waitForLoadState('networkidle');
      await openButton(page).click();
      const dlg = sheet(page);
      await expect(dlg).toBeVisible();
      await expect(openButton(page)).toHaveAttribute('aria-expanded', 'true');
      const current = dlg.getByRole('link', { name: 'Dashboard', exact: true });
      await expect(current).toBeFocused();
      await expect(current).toHaveAttribute('aria-current', 'page');
      await expect(dlg.getByRole('link', { name: 'Transactions', exact: true }), 'labels show: expanded, not a rail').toBeVisible();
      await expect(dlg.getByRole('button', { name: 'Close menu', exact: true })).toBeVisible();
      expect(await cookieValue(page, 'sidebar:state')).toBe('false');
    });

    test('Esc closes the sheet and focus returns to Open menu; a tap on the scrim does the same (A2.4)  [red if: Esc or the scrim leaves it open, or focus is lost]', async ({ page }) => {
      await openButton(page).click();
      await expect(sheet(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
      await expect(openButton(page)).toBeFocused();
      await expect(openButton(page)).toHaveAttribute('aria-expanded', 'false');
      await openButton(page).click();
      const box = (await sheet(page).boundingBox())!;
      expect(box.x + box.width, 'a strip of scrim is left to tap').toBeLessThan(WIDTH - 8);
      await page.mouse.click(WIDTH - 4, 400);
      await expect(sheet(page)).toHaveCount(0);
      await expect(openButton(page)).toBeFocused();
    });

    test('following a nav item navigates keeping ?entity=, closes the sheet and focuses the new title (A2.4, S10)  [red if: the link drops the entity, the sheet stays open, or focus is left on a removed link]', async ({ page }) => {
      const { familyTrust } = seed<SeededEntities>('entities.json');
      await page.goto(`${base}/dashboard?entity=${familyTrust}`);
      await page.waitForLoadState('networkidle');
      await openButton(page).click();
      await sheet(page).getByRole('link', { name: 'Tax', exact: true }).click();
      await page.waitForURL((u) => u.pathname === '/tax' && u.searchParams.get('entity') === familyTrust);
      await expect(sheet(page)).toHaveCount(0);
      await expect(title(page)).toBeFocused();
      await expect(switcher(page)).toContainText('Family Trust');
    });
  });
}

test.describe('the phone shell, one entity', () => {
  test.use({ ...state('solo'), viewport: { width: WIDTH, height: 844 } });
  test('the trigger fits beside Open menu (criterion 1)  [red if: the trigger runs past 390 or overlaps Open menu]', async ({ page }) => {
    await page.goto(`${base}/dashboard`);
    await page.waitForLoadState('networkidle');
    const t = (await switcher(page).boundingBox())!;
    const b = (await openButton(page).boundingBox())!;
    expect(t.x + t.width).toBeLessThanOrEqual(WIDTH);
    expect(t.x).toBeGreaterThanOrEqual(b.x + b.width);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
});

test.describe('the fold at 760 and 761', () => {
  test.use(state('mona'));
  test('760 folds to the sheet layout, 761 keeps the docked sidebar (A2.2)  [red if: the fold sits at another width]', async ({ page }) => {
    await page.setViewportSize({ width: 760, height: 844 });
    await page.goto(`${base}/dashboard`);
    await page.waitForLoadState('networkidle');
    await expect(openButton(page)).toBeVisible();
    await expect(page.getByTestId('sidebar')).toBeHidden();
    await page.setViewportSize({ width: 761, height: 844 });
    await expect(openButton(page)).toHaveCount(0);
    await expect(page.getByTestId('sidebar')).toBeVisible();
  });
  test('widening past 760 with the sheet open closes it (A2.4)  [red if: the sheet stays over the docked layout]', async ({ page }) => {
    await page.setViewportSize({ width: 760, height: 844 });
    await page.goto(`${base}/dashboard`);
    await page.waitForLoadState('networkidle');
    await openButton(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.setViewportSize({ width: 900, height: 844 });
    await expect(sheet(page)).toHaveCount(0);
  });
});

test.describe('the sheet, swipe', () => {
  test.use({ ...state('mona'), viewport: { width: WIDTH, height: 844 } });
  test('a left swipe on the sheet closes it (A2.4)  [red if: a swipe does nothing]', async ({ page }) => {
    await page.goto(`${base}/dashboard`);
    await page.waitForLoadState('networkidle');
    await openButton(page).click();
    const dlg = sheet(page);
    await expect(dlg).toBeVisible();
    const box = (await dlg.boundingBox())!;
    const y = Math.round(box.y + box.height / 2);
    await dlg.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: Math.round(box.x + box.width - 20), clientY: y, bubbles: true });
    await dlg.dispatchEvent('pointermove', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: Math.round(box.x + 30), clientY: y, bubbles: true });
    await dlg.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: Math.round(box.x + 30), clientY: y, bubbles: true });
    await expect(sheet(page)).toHaveCount(0);
  });
});
