// POLY-166 (ruling §2, Addendum 1; DESIGN flow 5.11, Locked entities): a manager with no multi-factor authentication and no pending reset
// is only locked. No page redirects, their own Person works, and the shared entity is a count and nothing else until they set it up.
// Lola only looks; Nils enrols. Both are seeded by serve.ts, signed in. Titles end [red if: <mutation>].
import { expect, type Page } from '@playwright/test';
import { base, enrolByAppToCodes, seed, test } from './support.ts';

const shared = () => seed<{ sharedEntityId: string; sharedEntityName: string }>('seeds.json');
const ROW = '1 locked entity. Set up multi-factor authentication to open it';
const trigger = (page: Page) => page.getByRole('button', { name: /^Entity: .*Switch entity$/ });
async function open(page: Page, path: string) {
  await page.goto(`${base}${path}`);
  await page.waitForLoadState('networkidle');
}

test.describe('a locked-only member (Lola)', () => {
  test.use({ storageState: 'tests/e2e/.auth/lola.json' });

  test('no page or API call redirects, their own Person works, and nothing names the shared entity  [red if: a locked user is held, or a page or its data carries the entity]', async ({ page }) => {
    for (const path of ['/dashboard', '/transactions', '/entities', '/settings/sessions']) {
      expect((await page.request.get(`${base}${path}`, { maxRedirects: 0 })).status(), path).toBe(200);
    }
    const listed = await page.request.get(`${base}/api/v1/entities`);
    expect(listed.status()).toBe(200);
    expect((await listed.json()).map((e: { id: string }) => e.id)).not.toContain(shared().sharedEntityId);
    expect((await page.request.get(`${base}/api/v1/entities/${shared().sharedEntityId}/members`)).status(), 'as an id never held').toBe(404);
    for (const path of ['/entities', '/entities/__data.json', `/dashboard?entity=${shared().sharedEntityId}`]) {
      const text = await (await page.request.get(`${base}${path}`)).text();
      expect(text, path).not.toContain(shared().sharedEntityName);
    }
    await open(page, '/entities');
    await expect(page.getByTestId('entity-card'), 'their Person alone').toHaveCount(1);
    await expect(page.getByTestId('entity-card')).toContainText('Lola Locked (Person)');
  });

  test('the count: the selector\'s one row, reached by the arrow keys and doing nothing; the Entities banner and locked card; Cancel returns focus  [red if: the row is missing, acts or is skipped, or focus is lost]', async ({ page }) => {
    await open(page, '/entities');
    await expect(page.getByRole('note')).toContainText('1 of your entities is locked.');
    await expect(page.getByTestId('locked-card')).toContainText('1 locked entity');
    await expect(page.getByTestId('locked-card')).toContainText('Locked');
    await trigger(page).click();
    const row = page.getByRole('menuitem', { name: ROW, exact: true });
    await expect(row).toHaveAttribute('aria-disabled', 'true');
    let reached = false;
    for (let i = 0; i < 6 && !reached; i++) {
      await page.keyboard.press('ArrowDown');
      reached = await row.evaluate((e) => e === document.activeElement);
    }
    expect(reached, 'the arrow keys reach the row').toBe(true);
    await page.keyboard.press('Enter');
    await expect(row, 'the list stays open').toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Set up multi-factor authentication', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(trigger(page)).toBeFocused();
    const card = page.getByRole('button', { name: 'Set up MFA to open 1 locked entity', exact: true });
    await card.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card).toBeFocused();
  });
});

test.describe('after set-up (Nils)', () => {
  test.use({ storageState: 'tests/e2e/.auth/nils.json' });

  test('Done redraws the page in place: the status line takes focus and the shared entity is there  [red if: it needs a reload, the entity stays hidden, or the line is missing]', async ({ page }) => {
    await open(page, '/entities');
    await page.evaluate(() => ((window as unknown as { __same?: boolean }).__same = true));
    await page.getByRole('note').getByRole('button', { name: 'Set up multi-factor authentication' }).click();
    await enrolByAppToCodes(page, 'nils@e2e.test');
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel(/I have saved these codes/i).check();
    await dlg.getByRole('button', { name: 'Finish' }).click();
    await dlg.getByRole('button', { name: 'Done' }).click();
    const line = page.getByRole('status').filter({ hasText: 'Your locked entity is open.' });
    await expect(line).toBeFocused();
    await expect(page.getByTestId('entity-card')).toHaveCount(2);
    await expect(page.getByTestId('entity-card').filter({ hasText: shared().sharedEntityName })).toHaveCount(1);
    await expect(page.getByTestId('locked-card')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __same?: boolean }).__same), 'the same document').toBe(true);
    await line.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByText('Your locked entity is open.')).toHaveCount(0);
  });
});
