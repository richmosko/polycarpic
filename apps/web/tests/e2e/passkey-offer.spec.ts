// POLY-169 AC 6 (ruling R1.3; seceng O1): the offer after a sign-in that used no passkey, and "Not now", which is this device's choice.
// The passkey sign-in's side (never the offer) is in sign-in-passkey.spec.ts. Titles end [red if: ...].
import { expect, test, type Page } from '@playwright/test';
import { base, cookieNames, PASSWORD, signInUi } from './support.ts';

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

test.describe('a user the set-up page holds', () => {
  test.use({ storageState: 'tests/e2e/.auth/vera.json' });
  test('[red] meets the set-up page instead of the offer: /passkey-offer is gated like every page  [red if: the offer is open to a gated user]', async ({ page }) => {
    const r = await page.request.get(`${base}/passkey-offer`, { maxRedirects: 0 });
    expect(r.status()).toBe(303);
    expect(new URL(r.headers()['location']!, base).pathname).toBe('/settings/second-step');
  });
});
