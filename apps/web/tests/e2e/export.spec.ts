// POLY-110 (arch-ruling.md R6-R8, R11; DESIGN styled-screens/export.html): Settings › Export on the running server, with the seeded owner, manager and viewer
// (export-fixtures.ts). Reached from General Ledger's More menu; Confirm it's you once the 5 minutes have passed; the download's name and first line;
// the done state's fingerprint equal to the file's; the receipt after a reload; the re-check of the downloaded file; Page not found for anyone else.
// DESIGN draws no test ids: everything is found by role and the drawn text. Titles end [red if: <mutation>].
import { readFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { totp } from '../../../../tests/db/helpers/totp.ts';
import { base, PASSWORD, seed, slot, stampStepUp, test } from './support.ts';
import type { SeededExport } from './export-fixtures.ts';

const ids = () => seed<SeededExport>('export.json');
const state = (who: 'owner' | 'coowner' | 'manager' | 'viewer') => ({ storageState: `tests/e2e/.auth/exp-${who}.json` });
const FILE = /^polycarpic-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-\d{8}T\d{6}Z\.jsonl$/;

/** The owner's last check is put an hour back, so Export must pass Confirm it's you (S5). */
async function expireStepUp(email: string): Promise<void> {
  const { db, server } = seed<{ db: string; server: unknown }>('db.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(server);
  const { must } = await import('../../../../tests/db/helpers/pg.ts');
  must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET recent_auth_at = now() - interval '1 hour' WHERE user_id = (SELECT id FROM public."user" WHERE email = '${email}'); COMMIT;`, db);
}

test.describe('an owner', () => {
  test.describe.configure({ mode: 'serial' });
  test.use(state('owner'));
  test('reaches the page from General Ledger, exports after Confirm it\'s you, and the file, the fingerprint, the receipt and the re-check agree  [red if: the item or step-up is missing, the name or fingerprint differs from the file, no receipt, or an untouched ledger does not read Unchanged]', async ({ page }) => {
    const { co } = ids();
    await page.goto(`${base}/general-ledger?entity=${co}`);
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Export this entity…' }).click();
    await expect(page).toHaveURL(new RegExp(`/settings/export\\?entity=${co}`));
    await expect(page.getByRole('heading', { name: 'Export Harbor Co' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Export', exact: true }), 'the section row offers Export to an owner').toHaveAttribute('aria-current', 'page');

    // outside the 5 minutes the server asks, and Confirm it's you opens
    await expireStepUp('exp-owner@e2e.test');
    await slot('/second-step/reauth/begin');
    await page.getByRole('button', { name: 'Export Harbor Co…' }).click();
    const check = page.getByRole('dialog', { name: /confirm it's you/i });
    await expect(check).toContainText('Exporting Harbor Co needs a fresh check.');
    await check.getByLabel('Password', { exact: true }).fill(PASSWORD);
    // the seed's enrolment spent the current step, so the check uses the next one
    await check.getByLabel(/code from your authenticator app/i).fill(totp(seed<{ secret: string }>('exp-owner-secrets.json').secret, Date.now() + 30_000));
    await slot('/second-step/reauth');
    const download = page.waitForEvent('download');
    await check.getByRole('button', { name: 'Confirm', exact: true }).click();
    const file = await download;

    // the file: its name carries the entity's id, its first line the head
    const m = FILE.exec(file.suggestedFilename());
    expect(m?.[1], 'the name holds the entity id and a UTC time').toBe(co);
    const header = JSON.parse(readFileSync((await file.path())!, 'utf8').split('\n')[0]!) as { entity: { id: string }; head: { journal_number: string; entry_hash: string; alg_version: number } };
    expect(header.entity.id).toBe(co);
    expect(header.head.journal_number).toBe('3');

    // #done: the fingerprint on the page is the file's
    await expect(page.getByRole('heading', { name: 'Export saved' })).toBeVisible();
    const panel = page.getByRole('group', { name: /ledger fingerprint/i });
    await expect(panel).toContainText('JE-000003');
    expect((await panel.getByLabel(/^Fingerprint /).getAttribute('aria-label'))!.replace(/^Fingerprint /, '').replace(/ /g, ''), 'the eight groups are the header\'s hash').toBe(header.head.entry_hash);
    await expect(page.getByText('We’ve emailed this fingerprint and the file checksum to every owner of Harbor Co')).toBeVisible();

    // the receipt survives a reload
    await page.reload();
    const receipt = page.getByRole('region', { name: 'Last export' });
    await expect(receipt).toContainText('by you');
    await expect(receipt).toContainText(file.suggestedFilename());
    await expect(receipt).toContainText(`${header.head.entry_hash.slice(0, 8)}…${header.head.entry_hash.slice(-8)}`);

    // the re-check of the downloaded file: only its first line is read
    await page.locator('input[type=file]').setInputFiles((await file.path())!);
    const ok = page.getByRole('status').filter({ hasText: 'Unchanged through JE-000003' });
    await expect(ok).toBeVisible();
    await expect(ok).toContainText('Match');
  });

  test('a changed answer reads Doesn’t match, never Unchanged  [red if: the page words a changed answer as unchanged]', async ({ page }) => {
    const { co } = ids();
    await page.goto(`${base}/settings/export?entity=${co}`);
    const hash = 'a'.repeat(64);
    const first = JSON.stringify({ format: 'polycarpic.export', format_version: 1, entity: { id: co }, exported_at: '2026-01-01T00:00:00.000000Z', head: { journal_number: '3', entry_hash: hash, alg_version: 1 }, rows: 0 });
    for (const [answer, text] of [
      [{ result: 'changed', journal_number: '2', code: 'hash_mismatch' }, /first breaks at\s+JE-000002/],
      [{ result: 'changed', journal_number: null, code: 'head_differs' }, /Either the ledger was rewritten up to there/],
    ] as const) {
      await page.route('**/export/recheck', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) }));
      await page.locator('input[type=file]').setInputFiles({ name: 'changed.jsonl', mimeType: 'application/x-ndjson', buffer: Buffer.from(`${first}\n`) });
      const bad = page.getByRole('alert').filter({ hasText: 'Doesn’t match the ledger' });
      await expect(bad).toBeVisible();
      await expect(bad).toContainText(text);
      await expect(bad).toContainText('Differs');
      await expect(page.getByText('Unchanged through')).toHaveCount(0);
      await page.unroute('**/export/recheck');
    }
  });

  test('another owner\'s export shows on this owner\'s page as "by another owner", with the emailed line  [red if: the receipt says "by you" or drops the line]', async ({ page, browser }) => {
    const { co } = ids();
    const ctx = await browser.newContext({ storageState: 'tests/e2e/.auth/exp-coowner.json', acceptDownloads: true });
    const other = await ctx.newPage();
    await stampStepUp('exp-coowner@e2e.test'); // a check in the last 5 minutes: no Confirm it's you
    await other.goto(`${base}/settings/export?entity=${co}`);
    await other.getByRole('button', { name: 'Export Harbor Co…' }).click();
    await expect(other.getByRole('heading', { name: 'Export saved' })).toBeVisible({ timeout: 30_000 });
    await ctx.close();
    await page.goto(`${base}/settings/export?entity=${co}`);
    const receipt = page.getByRole('region', { name: 'Last export' });
    await expect(receipt).toContainText('by another owner');
    await expect(receipt).toContainText('Every owner was emailed this fingerprint.');
  });
});

for (const who of ['manager', 'viewer'] as const) {
  test.describe(`a ${who}`, () => {
    test.use(state(who));
    test(`gets Page not found at the export address, with no Export link or More item  [red if: a ${who} reaches the page or is offered it]`, async ({ page }) => {
      const { co } = ids();
      const res = await page.goto(`${base}/settings/export?entity=${co}`);
      expect(res?.status()).toBe(404);
      await expect(page.getByRole('heading', { name: 'There’s nothing at this address' })).toBeVisible();
      await page.goto(`${base}/general-ledger?entity=${co}`);
      await expect(page.getByRole('button', { name: 'More actions' })).toHaveCount(0);
      await page.goto(`${base}/settings/second-step?entity=${co}`);
      await expect(page.getByRole('link', { name: 'Export', exact: true })).toHaveCount(0);
    });
  });
}
