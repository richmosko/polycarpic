// POLY-194f: Custodial Accounts › Connections on the running server, with the seeded owner and viewer (connections-fixtures.ts). The owner sees the linked
// persona connection with Unlink and the stuck one as Unlinking; the viewer sees both with no control. The unlink dialog itself is the page tests'.
// Titles end [red if: <mutation>].
import { expect } from '@playwright/test';
import { base, seed, test } from './support.ts';
import type { SeededConn } from './connections-fixtures.ts';

const ids = () => seed<SeededConn>('connections.json');
const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/conn-${who}.json` });
const card = (page: import('@playwright/test').Page, id: string) => page.locator(`section[aria-labelledby="conn-${id}"]`);

test.describe('the owner', () => {
  test.use(state('owner'));
  test('sees the linked connection with Unlink and the stuck one as Unlinking, with no Unlink  [red if: the badge or the control follows the wrong state]', async ({ page }) => {
    const { entity, linked, stuck } = ids();
    await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
    await expect(card(page, linked).getByRole('button', { name: /Unlink/ })).toBeVisible();
    await expect(card(page, linked).getByText('Connected')).toBeVisible();
    await expect(card(page, stuck).getByText('Unlinking').first()).toBeVisible();
    await expect(card(page, stuck).getByRole('button', { name: /Unlink/ })).toHaveCount(0);
  });
});

test.describe('the viewer', () => {
  test.use(state('viewer'));
  test('sees the list with no Unlink and no New connection  [red if: a control is drawn for a viewer]', async ({ page }) => {
    const { entity, linked } = ids();
    await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
    await expect(card(page, linked)).toBeVisible();
    await expect(page.getByRole('button', { name: /Unlink/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /New connection|Connect/ })).toHaveCount(0);
  });
});
