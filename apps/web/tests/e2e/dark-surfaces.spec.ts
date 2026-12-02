// POLY-181 criteria 5 and 6 (design: design-system-spec.md § Sidebar → Shell colours / The account popover): in dark mode the sidebar (and the phone
// menu sheet) is a dark surface, and the account popover has its own edge and a fill apart from the page. Computed styles a user sees; the expected
// colours come from src/app.css through token(), thresholds from the design's measurements. Titles end [red if: <mutation>].
import { expect, test, type Page } from '@playwright/test';
import { base } from './support.ts';
import { contrast, luminance, token } from './tokens.ts';

const DARK_SURFACE_MAX_LUMINANCE = 0.05; // #1F2528 measures 0.018; today's light card #F7F8F8 measures 0.94
const POPOVER_VS_PAGE_MIN = 1.11; // DESIGN: dark #14171A vs the page is 1.11:1
const bg = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).backgroundColor);

for (const mode of ['light', 'dark'] as const) {
  test.describe(`desktop shell, ${mode}`, () => {
    test.use({ viewport: { width: 1409, height: 840 } });
    test.beforeEach(async ({ context, page }) => {
      if (mode === 'dark') await context.addCookies([{ name: 'poly-theme', value: 'dark', url: base }]);
      await page.goto(`${base}/dashboard`);
      await page.waitForLoadState('networkidle');
    });

    test('the sidebar is the --sidebar fill, a dark surface in both themes, with readable text  [red if: dark mode keeps the light card]', async ({ page }) => {
      const fill = await bg(page, '[data-testid="sidebar"]');
      expect(fill).toBe(token(mode, '--sidebar'));
      expect(luminance(fill), 'a dark surface').toBeLessThan(DARK_SURFACE_MAX_LUMINANCE);
      const ink = await page.getByTestId('sidebar').getByRole('link', { name: 'Dashboard', exact: true }).evaluate((e) => getComputedStyle(e).color);
      expect(contrast(ink, fill), 'link text on the sidebar').toBeGreaterThanOrEqual(4.5);
    });

    test('the account popover has the --popover-border edge, its fill apart from the page  [red if: no popover border token, a 1px --border edge, or a fill that melts into the page]', async ({ page }) => {
      await page.getByTestId('sidebar').getByRole('button', { name: 'Ada Lovelace' }).click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      const s = await menu.evaluate((e) => { const c = getComputedStyle(e); return { fill: c.backgroundColor, edge: c.borderTopColor, width: c.borderTopWidth, style: c.borderTopStyle }; });
      expect([s.width, s.style]).toEqual(['1px', 'solid']);
      expect(s.edge, 'the edge is --popover-border').toBe(token(mode, '--popover-border'));
      expect(s.fill).toBe(token(mode, '--popover'));
      if (mode === 'dark') expect(contrast(s.fill, token('dark', '--background')), 'popover fill vs the page').toBeGreaterThanOrEqual(POPOVER_VS_PAGE_MIN);
    });
  });
}

test.describe('phone sheet and its account popover, dark', () => {
  test.use({ storageState: 'tests/e2e/.auth/ent-mona.json', viewport: { width: 390, height: 844 } });
  test.beforeEach(async ({ context, page }) => {
    await context.addCookies([{ name: 'poly-theme', value: 'dark', url: base }]);
    await page.goto(`${base}/dashboard`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  });

  test('the menu sheet is a dark --sidebar surface  [red if: the sheet is the light card in dark mode]', async ({ page }) => {
    const fill = await page.getByRole('dialog', { name: 'Menu', exact: true }).evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(fill).toBe(token('dark', '--sidebar'));
    expect(luminance(fill)).toBeLessThan(DARK_SURFACE_MAX_LUMINANCE);
  });

  test('the account popover above the sheet has the --popover-border edge and is told apart from the sheet and the page  [red if: no edge, or a fill that melts into the sheet]', async ({ page }) => {
    await page.getByRole('dialog', { name: 'Menu', exact: true }).getByRole('button', { name: 'Mona Owner' }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    const s = await menu.evaluate((e) => { const c = getComputedStyle(e); return { fill: c.backgroundColor, edge: c.borderTopColor, width: c.borderTopWidth }; });
    expect([s.width, s.edge]).toEqual(['1px', token('dark', '--popover-border')]);
    expect(contrast(s.fill, token('dark', '--background')), 'vs the page').toBeGreaterThanOrEqual(POPOVER_VS_PAGE_MIN);
    expect(s.fill, 'differs from the sheet').not.toBe(token('dark', '--sidebar'));
  });
});
