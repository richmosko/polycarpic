// POLY-194f: Custodial Accounts › Connections on the running server, with the seeded owner and viewer (connections-fixtures.ts). The owner sees the linked
// persona connection with Unlink and the stuck one as Unlinking; the viewer sees both with no control. The unlink dialog itself is the page tests'.
// Titles end [red if: <mutation>].
import { expect } from '@playwright/test';
import { base, seed, stampStepUp, test } from './support.ts';
import type { SeededConn } from './connections-fixtures.ts';
// POLY-253d: the Save tests of New connection and Change accounts…, declared here so they run in this file's worker before "switched off" below.
import './connect-save-cases.ts';
import './connect-popovers-cases.ts';
import './connections-failure-cases.ts'; // POLY-196f: a failed sync's reason, count and the administrator line by role
import './connections-sync-cases.ts'; // POLY-204: Sync now, Retry unlink and the schedule line, for Sync Co
import './connections-221-cases.ts'; // POLY-221: a failed card's last good sync (C2) and Sync now with nothing tracked (C3), for Good Co
import './connections-notices-cases.ts'; // POLY-193: the unread count and the link notices, for Off Co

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

// The map step of New connection (ruling b018af35, DESIGN #unmapped). The owner links persona 1 (four accounts) and either skips, or closes the dialog.
// The unmapped rows and the "Not tracked" rows are counted on the whole page before and after, since the seeded cards share it.
test.describe('the map step', () => {
  test.use(state('owner'));
  const ACCOUNTS = 4; // persona 1's accounts, from the profile
  const NO_CUSTODIAL = 'No custodial account yet';
  async function toMapStep(page: import('@playwright/test').Page) {
    const { entity } = ids();
    await stampStepUp('conn-owner@e2e.test');
    await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
    const before = { unmapped: await page.getByText(NO_CUSTODIAL, { exact: true }).count(), untracked: await page.getByText('Not tracked', { exact: true }).count() };
    const patches: { url: string; body: unknown }[] = [];
    page.on('request', (r) => { if (r.method() === 'PATCH') patches.push({ url: new URL(r.url()).pathname, body: r.postDataJSON() }); });
    await page.getByRole('button', { name: 'New connection' }).first().click();
    await page.getByRole('radio', { name: /Persona 1/ }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    // the step shows a disabled Skip while the accounts load; the map step is the one that says how many are tracked
    await expect(page.getByRole('dialog').getByText(new RegExp(`^${ACCOUNTS} of ${ACCOUNTS} tracked`))).toBeVisible();
    return { before, patches };
  }
  test('Skip for now sends one PATCH per account, each body exactly {custodialAccountId:null} (Addendum 5 section 6), and the new card tracks nothing  [red if: Skip sends nothing, a different body, or leaves accounts tracked and unmapped]', async ({ page }) => {
    const { before, patches } = await toMapStep(page);
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await expect(page.getByRole('button', { name: 'Skip for now' })).toHaveCount(0);
    await expect.poll(() => patches.length).toBe(ACCOUNTS);
    for (const p of patches) {
      expect(p.url).toMatch(/\/provider-accounts\/[0-9a-f-]{36}$/);
      expect(p.body).toEqual({ custodialAccountId: null });
    }
    expect(new Set(patches.map((p) => p.url)).size, 'one PATCH for each account').toBe(ACCOUNTS);
    await expect(page.getByText('Not tracked', { exact: true })).toHaveCount(before.untracked + ACCOUNTS);
    await expect(page.getByText(NO_CUSTODIAL, { exact: true })).toHaveCount(before.unmapped);
  });
  for (const how of ['X', 'Escape'] as const)
    // POLY-204 item 4: a provider account is not tracked until the user chooses (provider_account.tracked defaults to false), so a dialog closed
    // before the choice leaves every new account Not tracked, the row's drawn word, and none of them "${NO_CUSTODIAL}".
    test(`${how} sends no PATCH, and the new card shows every account Not tracked, none "${NO_CUSTODIAL}"  [red if: closing saves, or the link tracks an account the user never chose]`, async ({ page }) => {
      const { before, patches } = await toMapStep(page);
      if (how === 'X') await page.getByRole('button', { name: 'Close' }).click();
      else await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Skip for now' })).toHaveCount(0);
      await expect(page.getByText('Not tracked', { exact: true })).toHaveCount(before.untracked + ACCOUNTS);
      await page.waitForTimeout(500);
      expect(patches).toEqual([]);
      await expect(page.getByText(NO_CUSTODIAL, { exact: true })).toHaveCount(before.unmapped);
    });
});

// POLY-205 §6.5, DESIGN 5.19 "Switched off", KP21. The seam: serve.ts seeds the worker's published key k1 (no worker runs here), and the GET reads it on every request, so this spec
// retires that row as the superuser and puts it back in `finally`. The page's linkOn is then false with web's own key file unchanged. This file's tests run one after another in one
// worker, and every other test that uses New connection is declared in this file (connect-save-cases.ts, imported above), so the toggle reaches no other test.
test.describe('switched off (the key is not published)', () => {
  const sql = async (statement: string) => {
    const s = seed<{ db: string; testServer: unknown }>('seeds.json');
    process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
    const { must } = await import('../../../../tests/db/helpers/sql.ts');
    return must(statement, s.db);
  };
  const OFF = "UPDATE app.credential_public_key SET retired_at = now() WHERE key_id = 'k1'";
  const ON = "UPDATE app.credential_public_key SET retired_at = NULL WHERE key_id = 'k1'";
  // Review B1 (044face7): with the key off, Unlink must still reach Confirm it's you when the last check is stale, because the page read the second-step state for an
  // unlinkable connection. The page load itself asks for nothing; the step-up request starts only from the dialog.
  test.describe('owner, stale step-up', () => {
    test.use(state('owner'));
    test('B1: with the key off and the last check an hour old, Unlink opens Confirm it\'s you; loading the page made no step-up request  [red if: the page does not read the second-step state with linking off, so Unlink cannot ask]', async ({ page }) => {
      const { entity, linked } = ids();
      const requests: string[] = [];
      page.on('request', (r) => { if (/step-up|second-step|reauth/.test(new URL(r.url()).pathname) && r.method() !== 'GET') requests.push(`${r.method()} ${new URL(r.url()).pathname}`); });
      expect((await sql(OFF)).ok).toBe(true);
      try {
        await sql(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET recent_auth_at = now() - interval '1 hour' WHERE user_id = (SELECT id FROM public."user" WHERE email = 'conn-owner@e2e.test'); COMMIT;`);
        await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
        await expect(page.locator('.conn-linkoff').first(), 'the fault fired: linking is off').toBeVisible();
        await expect(page.getByRole('button', { name: /New connection/ })).toHaveCount(0);
        expect(requests, 'page load made no step-up request').toEqual([]);
        await card(page, linked).getByRole('button', { name: /Unlink/ }).click();
        await page.getByRole('dialog').getByRole('button', { name: /^Unlink/ }).click();
        await expect(page.getByRole('dialog', { name: /confirm it's you/i })).toBeVisible();
      } finally { await sql(ON); }
    });
  });
  for (const who of ['owner', 'viewer'] as const) {
    test.describe(who, () => {
      test.use(state(who));
      test(`${who}: #link-off shows and New connection is absent, before any dialog or step-up request; with the key back the button returns  [red if: the page draws New connection with the key off, or asks for a step-up]`, async ({ page }) => {
        const { entity } = ids();
        const stepUp: string[] = [];
        page.on('request', (r) => { if (/step-up|second-step/.test(new URL(r.url()).pathname) && r.method() !== 'GET') stepUp.push(r.url()); });
        expect((await sql(OFF)).ok).toBe(true);
        try {
          await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
          await expect(page.locator('.conn-linkoff').first()).toBeVisible();
          await expect(page.locator('.conn-linkoff').getByText(/Connecting is switched off on this server/)).toBeVisible();
          if (who === 'owner') await expect(page.locator('section#link-off')).toBeVisible(); // DESIGN 5.19: #link-off is the owner/manager-with-connections form
          await expect(page.getByRole('button', { name: /New connection/ })).toHaveCount(0);
          expect(await page.locator('body').innerText()).not.toMatch(/k1|credential_public_key|CREDENTIAL_|keyring/);
          expect(stepUp, 'no step-up request was made').toEqual([]);
        } finally { await sql(ON); }
        await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
        await expect(page.locator('.conn-linkoff')).toHaveCount(0);
        if (who === 'owner') await expect(page.getByRole('button', { name: 'New connection' }).first()).toBeVisible();
      });
    });
  }
});
