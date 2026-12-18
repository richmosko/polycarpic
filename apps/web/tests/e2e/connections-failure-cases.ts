// POLY-196f: a failed sync's reason on Connections (DESIGN 0.66.0 Connections, "A failed sync"), for Fail Co (connections-fixtures.ts): one
// connection whose last batch failed with row_field and 3 rows. Imported by connections.spec.ts so it runs in that file's worker.
// Titles end [red if: <mutation>].
import { expect, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import type { SeededConn } from './connections-fixtures.ts';

const fail = () => seed<SeededConn>('connections.json').fail;
const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/conn-${who}.json` });
const card = (page: Page) => page.locator(`section[aria-labelledby="conn-${fail().failed}"]`);
const REASON = '3 transactions from one of this connection’s accounts didn’t pass Polycarpic’s checks.';
const LOG = 'If it fails the same way again, your server administrator can find the details in the server log.';
const CODES = /\b(row_shape|row_field|row_range|row_account|row_duplicate|parse_failed|answer_invalid|input_too_large|answer_too_large|too_many_rows|parser_timeout|run_timeout|parser_unavailable|parser_crashed|internal|unrecorded)\b/;
const open = async (page: Page) => {
  await page.goto(`${base}/custodial-accounts/connections?entity=${fail().entity}`);
  await expect(card(page)).toBeVisible();
};

test.describe('POLY-196f a failed sync: the owner', () => {
  test.use(state('owner'));
  test('the box gives the reason with the count, the unchanged-data line, and the administrator line; no raw code on the page  [red if: the code or rows are not read, the log line is dropped for a manager, or a code leaks]', async ({ page }) => {
    await open(page);
    const box = card(page).getByRole('note');
    await expect(box).toContainText(/^The sync at \d{1,2}:\d{2}\s?[AP]M didn’t finish/);
    await expect(box).toContainText(REASON);
    await expect(box).toContainText('Nothing from that sync was imported, and what was already imported is unchanged.');
    await expect(box).toContainText(LOG);
    expect(await page.locator('body').innerText()).not.toMatch(CODES);
  });
});

test.describe('POLY-196f a failed sync: a viewer', () => {
  test.use(state('viewer'));
  test('a viewer sees the reason and count but never the administrator line, and no raw code  [red if: the log line ignores the role]', async ({ page }) => {
    await open(page);
    const box = card(page).getByRole('note');
    await expect(box).toContainText(REASON);
    await expect(box).not.toContainText('server administrator');
    expect(await page.locator('body').innerText()).not.toMatch(CODES);
  });
});
