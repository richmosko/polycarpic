// POLY-192 (thin slice): an owner creates a custodial account from the Custodial Accounts page, sees it listed, then finds it as a target in the
// connection's Change accounts. Runs on Conn Co (connections-fixtures.ts): a linked connection and no custodial account. Selectors live in SEL,
// the one place to adjust once DESIGN's mock is final; the drawn texts and field labels are the contract (DESIGN draws no test ids unless frontend adds them).
// Titles end [red if: <mutation>]. Red today: the page has no create control.
import { expect, type Locator, type Page } from '@playwright/test';
import { base, seed, stampStepUp, test } from './support.ts';
import type { SeededConn } from './connections-fixtures.ts';

const ids = () => seed<SeededConn>('connections.json');
const SEL = {
  open: (p: Page) => p.getByRole('main').getByRole('button', { name: /^(new|add) (custodial )?account/i }).first(),
  dialog: (p: Page) => p.getByRole('dialog'),
  name: (d: Locator) => d.getByLabel(/^name/i),
  institution: (d: Locator) => d.getByLabel(/^institution/i),
  kind: (d: Locator) => d.getByLabel(/^(account )?(type|kind)/i),
  submit: (d: Locator) => d.getByRole('button', { name: /^(create|add)( account)?$/i }),
};

test.describe('create then map', () => {
  test.use({ storageState: 'tests/e2e/.auth/conn-owner.json' });
  test('an owner creates an account, sees it listed, and finds it in the connection\'s Change accounts  [red if: no control exists, the POST is not made, the list is not refreshed, or the map options are not the new list]', async ({ page }) => {
    const { entity } = ids();
    const NAME = `Created ${Date.now()}`;
    await stampStepUp('conn-owner@e2e.test');
    await page.goto(`${base}/custodial-accounts?entity=${entity}`);
    await page.waitForLoadState('networkidle');
    const posts: number[] = [];
    page.on('response', (r) => { if (r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/v1/entities/${entity}/custodial-accounts`) posts.push(r.status()); });
    await SEL.open(page).click();
    const d = SEL.dialog(page);
    await SEL.name(d).fill(NAME);
    await SEL.institution(d).fill('Test Bank');
    await SEL.kind(d).selectOption({ index: 1 });
    await SEL.submit(d).click();
    await expect.poll(() => posts).toEqual([201]);
    await expect(page.getByRole('main').getByText(NAME)).toBeVisible();
    await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
    await page.getByRole('button', { name: /Change accounts/ }).first().click();
    const option = page.getByRole('dialog').locator('select').first().getByRole('option', { name: new RegExp(NAME) });
    await expect(option).toHaveCount(1);
  });
});
