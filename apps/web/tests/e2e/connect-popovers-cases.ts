// POLY-253: each (i) pop-over in New connection's cards opens whole inside the dialog, at desktop and phone width, in the body face (DESIGN 5.19 `.fs-pop`).
// Imported by connections.spec.ts, so it runs in the worker of the switched-off tests that retire the key. Opens the window on Save Hand Co and saves
// nothing, so connect-save-cases.ts's cases are untouched. Titles end [red if: <mutation>].
import { expect, type Locator, type Page } from '@playwright/test';
import { base, seed, stampStepUp, test } from './support.ts';
import type { SeededSave } from './connect-save-fixtures.ts';

const ids = () => seed<SeededSave>('connect-save.json');

async function inside(page: Page, dialog: Locator, button: Locator): Promise<number> {
  await button.scrollIntoViewIfNeeded();
  await button.click();
  const pop = page.locator(`#${await button.getAttribute('aria-controls')}`);
  await expect(pop).toBeVisible();
  // No scroll here: scrolling the pop-over into view would slide a sideways-overflowing dialog body and hide the fault.
  const [d, p] = [(await dialog.boundingBox())!, (await pop.boundingBox())!];
  const name = await button.getAttribute('aria-label');
  expect(await dialog.evaluate((n) => [...n.querySelectorAll('.overflow-y-auto')].every((b) => b.scrollLeft === 0 && b.scrollWidth <= b.clientWidth)), `${await button.getAttribute('aria-label')}: the dialog body does not scroll sideways`).toBe(true);
  expect(p.x, `${name}: left edge inside the dialog`).toBeGreaterThanOrEqual(d.x);
  expect(p.x + p.width, `${name}: right edge inside the dialog`).toBeLessThanOrEqual(d.x + d.width);
  expect(await pop.evaluate((n) => getComputedStyle(n).fontFamily), `${name}: body face, not the column header's mono`).not.toMatch(/mono/i);
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(dialog).toBeVisible();
  return 1;
}

test.describe('New connection: the (i) pop-overs', () => {
  test.use({ storageState: 'tests/e2e/.auth/conn-owner.json' });
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }])
    test(`open whole inside the dialog at ${size.width}px, and Escape closes only the pop-over  [red if: a pop-over runs past the dialog's edge, takes the mono face, or Escape closes the dialog]`, async ({ page }) => {
      await page.setViewportSize(size);
      await stampStepUp('conn-owner@e2e.test');
      await page.goto(`${base}/custodial-accounts/connections?entity=${ids().hand}`);
      await page.getByRole('button', { name: 'New connection' }).first().click();
      await page.getByRole('radio', { name: /Persona 1/ }).click();
      await page.getByRole('button', { name: 'Continue' }).click();
      const dialog = page.getByRole('dialog', { name: 'Choose where each account goes' });
      // Save shows, disabled, while the provider answers: wait for the cards themselves.
      await expect(dialog.getByRole('group').first()).toBeVisible();
      let checked = 0;
      if (size.width > 760) checked += await inside(page, dialog, dialog.getByRole('button', { name: 'About these choices' }));
      for (const g of await dialog.getByRole('group').all()) {
        const edit = g.getByRole('button', { name: 'Edit' });
        if (await edit.count()) await edit.click();
        for (const b of await g.getByRole('button', { name: /^About / }).all()) checked += await inside(page, dialog, b);
      }
      // Persona 1 shares four accounts: each card's Feed start (i), and the name and type (i) of each created account's box.
      expect(checked, 'pop-overs checked').toBeGreaterThanOrEqual(4);
    });
});
