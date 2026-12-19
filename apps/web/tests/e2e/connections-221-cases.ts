// POLY-221 C2, C3 (process/cairn/reviews/POLY-221/design.md): a failed card's last good sync, and Sync now with no tracked account, for Good Co
// (connections-fixtures.ts feeds221). Test ids are frontend-221's (53060b238). Imported by connections.spec.ts so it runs in that file's worker.
// Titles end [red if: <mutation>].
import { expect, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import type { SeededConn } from './connections-fixtures.ts';

const ids = () => seed<SeededConn>('connections.json').feeds221;
const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/conn-${who}.json` });
const card = (page: Page, id: string) => page.locator(`section[aria-labelledby="conn-${id}"]`);
const open = async (page: Page) => {
  await page.goto(`${base}/custodial-accounts/connections?entity=${ids().entity}`);
  await expect(card(page, ids().untracked)).toBeVisible();
};
const LAST_GOOD = /^\s*Last successful sync (today|yesterday|[A-Z][a-z]{2} \d{1,2}), \d{1,2}:\d{2}\s?[AP]M\.\s*$/;
const NEVER_GOOD = 'No sync has finished yet, so nothing has been imported from this connection.';
const UNTRACKED_HEAD = 'Nothing to sync: none of these accounts is tracked (set to import). ';
/** One value the database holds, whatever the page shows. */
async function one(q: string): Promise<string> {
  const s = seed<{ db: string; testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  return must(q, s.db).rows[0]![0]!;
}
const syncRequests = async (conn: string) => Number(await one(`SELECT count(*) FROM app.connection_request WHERE connection_id = '${conn}' AND kind = 'sync'`));

for (const who of ['owner', 'viewer'] as const) {
  test.describe(`POLY-221 C2 a failed card's last good sync: the ${who}`, () => {
    test.use(state(who));
    test('a failed card with an older finished sync says when, under the failure box; one with none says nothing was imported  [red if: lastSyncedAt is not carried, or the line reads the failed batch]', async ({ page }) => {
      await open(page);
      const good = card(page, ids().lastGood);
      await expect(good.getByTestId('last-good')).toHaveText(LAST_GOOD);
      // the finished batch is 5 h old and the failed one 1 h: the line's time is the finished one's, read in the browser's zone
      const done = await one(`SELECT to_char(finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM public.import_batch WHERE connection_id = '${ids().lastGood}' AND status = 'done'`);
      const time = await page.evaluate((iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), done);
      await expect(good.getByTestId('last-good'), 'the finished batch\'s time, not the failed one\'s').toContainText(`, ${time}.`);
      await expect(card(page, ids().neverGood).getByTestId('last-good')).toHaveText(NEVER_GOOD);
      await expect(card(page, ids().untracked).getByTestId('last-good'), 'positive control: a card with no failure has none').toHaveCount(0);
    });
  });
}

test.describe('POLY-221 C3 no tracked accounts: the owner', () => {
  test.use(state('owner'));
  test('Sync now stays drawn, aria-disabled and described by the reason, which points at Change accounts; a press queues nothing  [red if: the button is offered, removed, or not described]', async ({ page }) => {
    await open(page);
    const c = card(page, ids().untracked);
    const button = c.getByTestId('sync-now');
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(button).not.toHaveAttribute('disabled', /.*/);
    await expect(button).toHaveAttribute('aria-describedby', `sync-untracked-${ids().untracked}`);
    const reason = c.getByTestId('sync-untracked');
    await expect(reason).toHaveText(`${UNTRACKED_HEAD}Choose the ones to import with Change accounts…`);
    await expect(reason).toHaveAttribute('id', `sync-untracked-${ids().untracked}`);
    await expect(reason).not.toHaveAttribute('role', /.*/);
    await expect(c.getByTestId('next-import')).toHaveCount(0);
    await expect(c.getByText(/^Not synced yet/)).toHaveCount(0);
    // a press as a user makes it: aria-disabled keeps the button in the tab order, so Enter and a click both reach it (Playwright's click waits for enabled, so it is forced)
    await button.focus();
    await page.keyboard.press('Enter');
    await button.click({ force: true });
    await expect(c.getByTestId('sync-running')).toHaveCount(0);
    await expect(c.getByTestId('sync-result')).toHaveCount(0);
    expect(await syncRequests(ids().untracked), 'no sync request was written').toBe(0);
    await expect(card(page, ids().lastGood).getByTestId('sync-untracked'), 'positive control: a card with a tracked account has none').toHaveCount(0);
  });
});

test.describe('POLY-221 C3 no tracked accounts: a viewer', () => {
  test.use(state('viewer'));
  test('the reason names who chooses, by the entity\'s name  [red if: a viewer is pointed at a control they do not have]', async ({ page }) => {
    await open(page);
    const c = card(page, ids().untracked);
    await expect(c.getByTestId('sync-untracked')).toHaveText(`${UNTRACKED_HEAD}An owner or manager of ${ids().entityName} chooses the ones to import.`);
  });
});
