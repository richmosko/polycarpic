// POLY-221 C5, C7 (process/cairn/reviews/POLY-221/design.md): the custodial card's chevron on the left, and For review's held line for a mapped
// account with no feed range. Read-only on linked-fixtures.ts's books: Linked Trust (C5) and its own Nofeed Trust (C7). Titles end [red if: <mutation>].
import { expect, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import type { SeededLinked } from './linked-fixtures.ts';

const ids = () => seed<SeededLinked>('linked.json');
const box = async (page: Page, l: ReturnType<Page['locator']>) => (await l.boundingBox())!;

test.describe('POLY-221 C5 the custodial card chevron', () => {
  test.use({ storageState: 'tests/e2e/.auth/rev-owner.json' });
  for (const [label, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
    test(`${label}: left of the name, pointing right when closed, "Show/Hide <name> details" with aria-expanded and aria-controls; the menu keeps the right  [red if: the chevron sits right, or beside the menu]`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`${base}/custodial-accounts?entity=${ids().entity}`);
      const show = page.getByRole('button', { name: 'Show Primary Checking details', exact: true });
      await expect(show).toHaveAttribute('aria-expanded', 'false');
      const panel = await show.getAttribute('aria-controls');
      expect(panel, 'aria-controls names the details').toBeTruthy();
      const name = page.getByText('Primary Checking', { exact: true }).first();
      const menu = page.getByRole('button', { name: /^Actions for Primary Checking/ });
      const [c, n, m] = [await box(page, show), await box(page, name), await box(page, menu)];
      expect(c.x + c.width, 'the chevron ends before the name starts').toBeLessThanOrEqual(n.x + 1);
      expect(m.x, 'the menu is right of the name').toBeGreaterThan(n.x + n.width);
      expect(m.x - (c.x + c.width), 'chevron and menu are not side by side').toBeGreaterThan(n.width);
      if (label === 'phone') expect(Math.min(c.width, c.height), 'a 44 px target on a phone').toBeGreaterThanOrEqual(44);
      await show.click();
      const hide = page.getByRole('button', { name: 'Hide Primary Checking details', exact: true });
      await expect(hide).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator(`[id="${panel}"]`)).toBeVisible();
      await hide.click();
      await expect(show).toHaveAttribute('aria-expanded', 'false');
    });
  }
});

test.describe('POLY-221 C7 a mapped account with no feed range', () => {
  test.use({ storageState: 'tests/e2e/.auth/rev-owner.json' });
  test('For review holds its row with neither date, in the designer\'s words, with no Review, no Post and no selection  [red if: the row is offered, or reads as a dated hold]', async ({ page }) => {
    const nf = ids().noFeed;
    await page.goto(`${base}/transactions?entity=${nf.entity}`);
    const held = page.locator(`[id="held-${nf.raw}"]`);
    await expect(held).toHaveText(/^\s*Rainy Day Savings has no feed start \(the bank feed’s start date\)\. Its entries are kept by hand, so this isn’t offered for posting\.\s*Where its entries come from\s*$/);
    await expect(held.getByRole('link', { name: 'Where its entries come from' })).toHaveAttribute('href', /\/custodial-accounts/);
    await expect(held).not.toContainText('Dated');
    await expect(page.getByRole('button', { name: /^Review .*Nofeed Interest/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Post', exact: true })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /Nofeed Interest/ })).toBeDisabled();
  });
});
