// POLY-169 AC 6 (ruling R1.3; seceng O1): the offer after a sign-in that used no passkey, and "Not now", which is this device's choice.
// The passkey sign-in's side (never the offer) is in sign-in-passkey.spec.ts. Titles end [red if: ...].
import { expect, test, type Page } from '@playwright/test';
import { base, cookieNames, PASSWORD, seed, signInUi, stampStepUp } from './support.ts';
import { virtualAuthenticator } from './passkey-fixtures.ts';

test.use({ storageState: { cookies: [], origins: [] } });
const offered = (page: Page) => page.waitForURL((u) => u.pathname === '/passkey-offer');
const notNow = (page: Page) => page.getByRole('button', { name: 'Not now', exact: true }).or(page.getByRole('link', { name: 'Not now', exact: true }));
const signOut = (page: Page) => page.context().clearCookies();

test('[red] a password sign-in with no passkey lands on the offer; Not now goes to next, is not asked again on this device, and another device is asked  [red if: the offer is missing, Not now loses next, or it is kept by the server]', async ({ page, browser }) => {
  const writes: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (r.method() !== 'GET' && !u.pathname.startsWith('/api/auth/')) writes.push(`${r.method()} ${u.pathname}`); });
  await signInUi(page, 'olly@e2e.test', PASSWORD, '/entities');
  await offered(page);
  expect(await cookieNames(page)).toContain('__Host-poly_handle');
  await notNow(page).click();
  await page.waitForURL('**/entities');
  // Not now is the device's: no request to web carried it.
  expect(writes).toEqual([]);
  // The same device (its cookies cleared, as a sign-out would; storage kept) is not asked again.
  await signOut(page);
  await signInUi(page, 'olly@e2e.test', PASSWORD, '/entities');
  await page.waitForURL('**/entities');
  // Another device is asked.
  const other = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page2 = await other.newPage();
  await signInUi(page2, 'olly@e2e.test', PASSWORD, '/entities');
  await offered(page2);
  await other.close();
});

test('[red] an off-origin next never leaves this origin through the offer  [red if: Not now follows the raw next]', async ({ page }) => {
  await signInUi(page, 'odile@e2e.test', PASSWORD, 'https://evil.example/x');
  await offered(page);
  await notNow(page).click();
  await page.waitForURL((u) => u.pathname !== '/passkey-offer');
  expect(new URL(page.url()).origin).toBe(new URL(base).origin);
});

test.describe('O1: what the offer opens, for a user with no method', () => {
  test.use({ storageState: 'tests/e2e/.auth/dina.json' });
  test('the plain offer, word for word, opens the set-up dialog over the page at its password step; Cancel changes nothing  [red if: the offer has its own enrolment, or skips the password]', async ({ page }) => {
    await page.goto(`${base}/passkey-offer?next=%2Fentities`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in with one glance next time');
    await expect(page.getByText('It also turns on multi-factor authentication, the check that keeps someone who learns your password away from your books. It takes about two minutes: your password, a code we email you, then your device’s prompt.')).toBeVisible();
    await expect(page.getByText('Not now won’t ask again on this device. You can set up a passkey any time in Settings.')).toBeVisible();
    await page.getByRole('button', { name: 'Set up a passkey', exact: true }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('heading', { name: 'Set up multi-factor authentication', exact: true })).toBeVisible();
    await expect(dlg.getByLabel('Password', { exact: true })).toHaveValue('');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    await expect(dlg).toBeHidden();
    expect(new URL(page.url()).pathname).toBe('/passkey-offer');
  });
});

test.describe('a new invitee whose claim waits', () => {
  test.use({ storageState: 'tests/e2e/.auth/pend.json' });
  // POLY-174 R4: was "names nothing". The invitee accepted, so the waiting state names the inviter, the entity and the role.
  test('the offer names the accepted invitation: inviter, entity and role, with Set up and Decline it; Not now is not remembered  [red if: the waiting state names nothing, offers no Decline, or can be dismissed for good]', async ({ page }) => {
    for (let visit = 1; visit <= 2; visit++) {
      await page.goto(`${base}/passkey-offer?next=%2Fentities`, { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { level: 1 }), `visit ${visit}`).toHaveText('You accepted Grace Owner’s invitation to Shared Co');
      await expect(page.getByRole('button', { name: 'Set up multi-factor authentication', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Decline it', exact: true })).toBeVisible();
      await expect(page.locator('body')).toContainText('Set up multi-factor authentication to open it as a viewer.');
      await notNow(page).click();
      await page.waitForURL('**/entities');
    }
  });
});

test.describe('O3: a passkey added by a user who already has a method', () => {
  test.use({ storageState: 'tests/e2e/.auth/hilda.json' });
  test('Add a passkey, inside the 5-minute check, creates it and says it signs in from a day later; the database holds it  [red if: it works at once, or the page does not say so]', async ({ page }) => {
    await virtualAuthenticator(page);
    await stampStepUp('hilda@e2e.test');
    await page.goto(`${base}/passkey-offer?next=%2Fentities`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Use a passkey on this device?');
    await page.getByRole('button', { name: 'Add a passkey', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your passkey is added');
    await expect(page.getByRole('status')).toHaveText('It can sign you in from tomorrow: a new passkey works for sign-in a day after it was added. Until then, sign in as you did today.');
    const { db, server } = seed<{ db: string; server: unknown }>('db.json');
    process.env.POLY_TEST_SERVER = JSON.stringify(server);
    const { must } = await import('../../../../tests/db/helpers/pg.ts');
    expect(must(`SELECT count(*) FROM app.method_hold h JOIN public."user" u ON u.id = h.user_id WHERE u.email = 'hilda@e2e.test' AND h.method = 'passkey' AND h.usable_at > now() + interval '23 hours'`, db).rows).toEqual([['1']]);
    await page.getByRole('link', { name: 'Continue' }).click();
    await page.waitForURL('**/entities');
  });
});

test.describe('a user the set-up page holds', () => {
  test.use({ storageState: 'tests/e2e/.auth/vera.json' });
  test('[red] meets the set-up page instead of the offer: /passkey-offer is gated like every page  [red if: the offer is open to a gated user]', async ({ page }) => {
    const r = await page.request.get(`${base}/passkey-offer`, { maxRedirects: 0 });
    expect(r.status()).toBe(303);
    expect(new URL(r.headers()['location']!, base).pathname).toBe('/settings/second-step');
  });
});
