// POLY-193: the unread count and the link notices on the running server, for the seeded connections owner and viewer
// (connections-fixtures.ts: Off Co's second connection is set to token_expired, which tells Off Co's owners and managers).
// One test for the owner, in order: the count is spent by opening the panel. Titles end [red if: <mutation>].
import { expect } from '@playwright/test';
import { base, seed, test } from './support.ts';
import type { SeededConn } from './connections-fixtures.ts';

const ids = () => seed<SeededConn>('connections.json');
const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/conn-${who}.json` });

test.describe('POLY-193: the owner, unread notices', () => {
  test.use(state('owner'));
  test('a dot on the phone\'s menu button and a count on the avatar; the panel reads the expired sign-in with Open Connections; opening it spends the count, and it stays spent after a reload  [red if: nothing shows unread, the line has no way to the page, or the count comes back]', async ({ page }) => {
    const { entity } = ids();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${base}/dashboard?entity=${entity}`);
    await expect(page.getByTestId('unread-dot')).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    const avatar = page.getByTestId('sidebar').getByTestId('unread-avatar');
    await expect(avatar).toBeVisible();
    await expect(avatar).toHaveAttribute('data-count', /^([1-9]|9\+)$/);
    await page.getByTestId('sidebar').getByRole('button', { name: /unread notifications/ }).click();
    await expect(page.getByRole('menuitem', { name: /Notifications/ }).getByTestId('unread-row')).toBeVisible();
    const marked = page.waitForResponse((r) => r.url().endsWith('/api/v1/me/notices/read') && r.request().method() === 'POST');
    await page.getByRole('menuitem', { name: /Notifications/ }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    const line = panel.getByRole('listitem').filter({ hasText: /sign-in expired\./ }).filter({ hasText: 'Off Co' }).first();
    await expect(line).toBeVisible();
    await expect(line.locator('strong')).toHaveText(/sign-in expired\.$/);
    await expect(line.getByRole('button', { name: 'Open Connections', exact: true })).toBeVisible();
    expect((await marked).status()).toBe(204);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('unread-avatar')).toHaveCount(0);
    // The count is of the twenty the list holds: this owner has more unread behind them, so each opening spends the next twenty.
    for (let i = 0; i < 6; i++) {
      await page.reload();
      await expect(page.getByTestId('sidebar')).toBeVisible();
      if ((await page.getByTestId('unread-avatar').count()) === 0) break;
      const again = page.waitForResponse((r) => r.url().endsWith('/api/v1/me/notices/read') && r.request().method() === 'POST');
      await page.getByTestId('sidebar').getByRole('button', { name: /unread notifications/ }).click();
      await page.getByRole('menuitem', { name: /Notifications/ }).click();
      expect((await again).status()).toBe(204);
      await page.keyboard.press('Escape');
    }
    await page.reload();
    await expect(page.getByTestId('sidebar')).toBeVisible();
    await expect(page.getByTestId('unread-avatar')).toHaveCount(0);
  });
});

test.describe('POLY-193: the viewer', () => {
  test.use(state('viewer'));
  test('reads no link notice  [red if: a broken link is told to every seated member]', async ({ page }) => {
    const { entity } = ids();
    await page.goto(`${base}/dashboard?entity=${entity}`);
    await page.getByTestId('sidebar').getByRole('button').last().click();
    await page.getByRole('menuitem', { name: /Notifications/ }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await expect(panel.getByText('No notifications.', { exact: true }).or(panel.getByRole('listitem').first())).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Open Connections', exact: true })).toHaveCount(0);
    await expect(panel).not.toContainText('sign-in expired');
  });
});
