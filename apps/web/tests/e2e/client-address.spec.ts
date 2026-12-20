// POLY-143 ruling §2 (form A), F2, F3, F7: the per-test client address through the real preview proxy and the real sign-in service.
// Contract on support.ts: it exports `test` (Playwright's, with an automatic fixture that sets x-e2e-client-address on the page's context via
// setExtraHTTPHeaders and a fixture `e2eAddress` holding that test's address, 198.18.0.0 + workerIndex*STRIDE (1024) + the worker's test counter), and
// `slot()` keys its ledger by that address and the path. The release never loads any of this (see tests/ci/e2e-address.test.ts).
import { expect, request as pwRequest } from '@playwright/test';
import { virtualAuthenticator, type PasskeyUser } from './passkey-fixtures.ts';
import { base, PASSWORD, seed, slot, test } from './support.ts';

test.use({ storageState: { cookies: [], origins: [] } });

const HEADER = 'x-e2e-client-address';
const ipOfLatestSignIn = async (email: string): Promise<string> => {
  const s = seed<{ db: string; testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  return must(`SELECT r.ip_address FROM app.sign_in_record r JOIN public."user" u ON u.id = r.user_id WHERE u.email = '${email}' ORDER BY r.id DESC LIMIT 1`, s.db).rows[0]![0]!;
};
const signIn = (api: Awaited<ReturnType<typeof pwRequest.newContext>>, headers: Record<string, string>, password = PASSWORD, email = 'ada@e2e.test') =>
  api.post('/api/auth/sign-in/email', { headers: { origin: base, ...headers }, data: { email, password } });

test('F2 a sign-in carrying a forged x-forwarded-for and an e2e address is recorded under the e2e address, never the forged one  [red if: the proxy passes the browser\'s value through or appends to it, or ignores the e2e header]', async ({ e2eAddress }) => {
  const api = await pwRequest.newContext({ baseURL: base });
  const r = await signIn(api, { 'x-forwarded-for': '9.9.9.9', [HEADER]: e2eAddress });
  expect(r.status(), await r.text()).toBe(200);
  expect(await ipOfLatestSignIn('ada@e2e.test')).toBe(e2eAddress);
  expect(e2eAddress).toMatch(/^198\.1[89]\./);
});

// F1's out-of-range values are proved against the handler in tests/unit/client-address.test.ts; the socket-address record is second-step-misc 7b's.

test('F3 six limited calls from one e2e address in a minute: the sixth answers 429; a second e2e address answers normally  [red if: the limiter was changed instead of the address, or the address does not separate buckets]', async ({ e2eAddress }) => {
  const api = await pwRequest.newContext({ baseURL: base });
  const other = e2eAddress.replace(/\.(\d+)$/, (_m, d) => `.${(Number(d) + 1) % 256}`); // another address of the range (one call, so a neighbour's bucket is not reached)
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) statuses.push((await signIn(api, { [HEADER]: e2eAddress }, 'not the password', 'nobody@e2e.test')).status());
  expect(statuses.slice(0, 5), 'the first five are answered by the handler, not the limiter').not.toContain(429);
  expect(statuses[5], 'the sixth is the limiter').toBe(429);
  const second = await signIn(api, { [HEADER]: other }, 'not the password', 'nobody@e2e.test');
  expect(second.status(), 'another address in the same minute is not limited').not.toBe(429);
});

test('F7 a passkey sign-in sends the header on the fetches the page makes, WebAuthn ones included, and is recorded under it  [red if: Chromium drops the extra header on those fetches]', async ({ page, e2eAddress }) => {
  const u = seed<Record<string, PasskeyUser>>('passkey-users.json')['pkaddr']!;
  await virtualAuthenticator(page, { transport: 'internal', credential: u });
  const seen: Record<string, string | undefined> = {};
  page.on('request', async (r) => { const p = new URL(r.url()).pathname; if (p.startsWith('/api/auth/passkey/')) seen[p] = (await r.allHeaders())[HEADER]; });
  await page.goto(`${base}/sign-in?next=%2Fentities`);
  await page.waitForLoadState('networkidle');
  await slot('/passkey/generate-authenticate-options');
  await slot('/passkey/verify-authentication');
  await page.getByRole('button', { name: 'Sign in with a passkey', exact: true }).click();
  await page.waitForURL('**/entities');
  expect(Object.keys(seen).sort(), 'both passkey fetches were made').toEqual(['/api/auth/passkey/generate-authenticate-options', '/api/auth/passkey/verify-authentication']);
  for (const [p, v] of Object.entries(seen)) expect(v, p).toBe(e2eAddress);
  expect(await ipOfLatestSignIn(u.email)).toBe(e2eAddress);
});

test.describe('F7 an emailed-code request', () => {
  test.use({ storageState: 'tests/e2e/.auth/fay.json' });
  test('the set-up dialog\'s send-code fetch carries the header  [red if: Chromium drops the extra header on the dialog\'s fetch]', async ({ page, e2eAddress }) => {
    const sent: (string | undefined)[] = [];
    page.on('request', async (r) => { if (new URL(r.url()).pathname === '/api/auth/second-step/send-code') sent.push((await r.allHeaders())[HEADER]); });
    await page.goto(`${base}/entities`);
    await page.getByRole('button', { name: 'Set up multi-factor authentication' }).first().click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await slot('/second-step/send-code');
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await expect.poll(() => sent.length, { timeout: 15_000 }).toBeGreaterThan(0);
    expect(sent).toEqual(sent.map(() => e2eAddress));
  });
});
