// POLY-150 R8 and R10, in the `rate-limit` project: it depends on the main project, so it runs after every other spec.
//  - the real limit holds in e2e: six wrong /second-step/confirm-code calls inside a minute, the 6th is 429 with BetterAuth's standard body, and the
//    page shows its rate-limit message (S26). It waits for the bucket to empty first (support.quiet) and never raises the limit, forges an address or resets it.
//  - no log line of web or the service holds a code, a secret or a password from any spec of this run (R10, S3).
import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { totp } from '../../../../tests/db/helpers/totp.ts';
import { allEmailedCodes, base, flows, PASSWORD, quiet, readLog, seed, outboxMark, codeFor, signInUi, slot, openSetup } from './support.ts';

// Moved here from second-step-locked.spec.ts (POLY-88): BetterAuth's findVerificationValue deletes EVERY expired verification row after each
// lookup, so another spec's sign-in landing between the expiry below and the click removed the hold, and the page showed "Sign in again"
// instead (measured: one unrelated lookup in that gap reproduces it). This project runs after every other spec, one test at a time.
test.describe('an expired hold on a locked account', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('a locked account with an EXPIRED hold answers 429 with no band, and the page shows the no-band fallback (ruling 3dac70df)  [red if: an expired hold is told a band, or the page invents one]', async ({ page }) => {
    const u = seed<Record<string, { email: string; secret: string }>>('lock-users.json')['lockexp']!;
    const s = seed<{ testServer: unknown; db: string; password: string }>('seeds.json');
    process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
    const { must } = await import('../../../../tests/db/helpers/sql.ts');
    const answers: { status: number; body: string }[] = [];
    page.on('response', async (r) => { if (r.url().endsWith('/api/auth/two-factor/verify-totp')) answers.push({ status: r.status(), body: await r.text().catch(() => '') }); });
    await signInUi(page, u.email, s.password);
    await page.waitForURL('**/sign-in/second-step**');
    await slot('/two-factor/verify-totp'); // first: it can wait over a minute
    // Expire the hold's own verification row, found by the sha-256 (base64url) of the cookie's identifier.
    const hold = (await page.context().cookies()).find((c) => /two_factor/.test(c.name))!;
    const id = decodeURIComponent(hold.value).split('.')[0]!;
    const hit = must(`UPDATE public.verification SET expires_at = now() - interval '1 second' WHERE identifier = '${createHash('sha256').update(id).digest('base64url')}' RETURNING 1`, s.db).rows.length;
    expect(hit, 'the hold row was expired').toBe(1);
    await page.getByLabel('Code from an authenticator app', { exact: true }).fill(totp(u.secret));
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText(/codes are paused for this account/i)).toBeVisible();
    await expect(page.locator('body')).toContainText(/try again later/i);
    await expect(page.locator('body')).not.toContainText(/under an hour|in a few hours|within a day/i);
    expect(answers.at(-1)?.status, 'the refusal').toBe(429);
    expect(answers.at(-1)?.body).not.toContain('pausedFor');
  });
});

test('the 6th wrong confirm-code is 429, the page says so, and the limit is the real one  [red if: the limit is off, raised or per-user, or the page shows nothing for a 429]', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`${base}/settings/second-step`);
  const dlg = await openSetup(page);
  await dlg.getByLabel('Password', { exact: true }).fill(PASSWORD);
  const mark = outboxMark();
  await quiet('/second-step/confirm-code'); // every other spec is done; let their calls age out so all six fall in one window
  await slot('/second-step/send-code');
  await dlg.getByRole('button', { name: 'Continue' }).click();
  await codeFor('ada@e2e.test', mark); // the code exists; the spec never uses it
  const statuses: { status: number; body: string }[] = [];
  page.on('response', async (r) => { if (r.url().endsWith('/api/auth/second-step/confirm-code')) statuses.push({ status: r.status(), body: await r.text().catch(() => '') }); });
  for (let i = 1; i <= 6; i++) {
    await dlg.getByLabel('Code from the email').fill('000000');
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await expect.poll(() => statuses.length, { timeout: 10_000 }).toBe(i);
  }
  expect(statuses.slice(0, 5).map((s) => s.status), 'five counted calls').toEqual([403, 403, 403, 403, 403]);
  expect(statuses[5]!.status, 'the sixth').toBe(429);
  expect(statuses[5]!.body).toMatch(/too many requests/i);
  await expect(dlg.getByRole('alert')).toContainText(/too many|try again|wait/i);
});

test('no log line of web or the service holds a password, an emailed code, a TOTP key or a backup code from this run  [red if: a secret reaches a log (R10, S3)]', async () => {
  const needles = new Set<string>([PASSWORD, ...allEmailedCodes()]);
  const t = seed<{ secret: string; backupCodes: string[] }>('tess.json');
  const u = seed<{ secret: string; backupCodes: string[] }>('una-secrets.json');
  for (const x of [t, u]) { needles.add(x.secret); x.backupCodes.forEach((c) => needles.add(c)); }
  for (const f of flows('flows.jsonl')) { if (f.key) needles.add(f.key); if (f.secret) needles.add(f.secret); (f.codes ?? []).forEach((c: string) => needles.add(c)); }
  expect(needles.size, 'there is something to look for').toBeGreaterThan(20);
  const holds = (log: string, n: string) => (/^\d{6}$/.test(n) ? new RegExp(`(?<!\\d)${n}(?!\\d)`).test(log) : log.includes(n));
  // The scan finds what it looks for: a planted needle of each kind is seen, so a clean log below means clean, not blind.
  for (const n of [PASSWORD, ...allEmailedCodes().slice(0, 1), t.secret, t.backupCodes[0]!]) expect(holds(`2026-01-01 line ${n} end`, n), `control: ${n.length}-char needle`).toBe(true);
  for (const file of ['web.log', 'auth.log'] as const) {
    const log = readLog(file);
    expect(log.length, `${file} is captured`).toBeGreaterThan(0);
    for (const n of needles) expect(holds(log, n), `${file} holds a secret (${n.length} chars, starts ${n.slice(0, 2)}…)`).toBe(false);
  }
});
