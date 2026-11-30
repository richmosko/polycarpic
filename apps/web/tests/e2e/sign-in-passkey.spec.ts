// POLY-169 AC 3, 4, 5 (ruling R1.2; seceng B1 to B4, K6): the "Sign in with a passkey" button, in Chromium with a virtual authenticator.
// The messages' words are DESIGN's and are asserted from its inventory; here they are compared with each other. Titles end [red if: ...].
import { expect, test, type Page } from '@playwright/test';
import { virtualAuthenticator, type PasskeyUser } from './passkey-fixtures.ts';
import { base, cookieNames, seed, slot } from './support.ts';

test.use({ storageState: { cookies: [], origins: [] } });
const user = (key: 'pkint' | 'pkusb' | 'pkuv' | 'pkheld' | 'pkgone'): PasskeyUser => seed<Record<string, PasskeyUser>>('passkey-users.json')[key]!;
const button = (page: Page) => page.getByRole('button', { name: 'Sign in with a passkey', exact: true });

/** The sign-in page, and every /api/auth request and page path it goes through. */
async function open(page: Page, next = '/entities') {
  const seen = { auth: [] as { method: string; path: string; query: string; body: string }[], pages: [] as string[] };
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/auth/')) seen.auth.push({ method: r.method(), path: u.pathname.slice('/api/auth'.length), query: u.search, body: r.postData() ?? '' }); });
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) seen.pages.push(new URL(f.url()).pathname); });
  await page.goto(`${base}/sign-in?next=${encodeURIComponent(next)}`);
  await page.waitForLoadState('networkidle');
  return seen;
}
/** One press: a place under each of the two limits, then the click. */
async function press(page: Page) {
  await slot('/passkey/generate-authenticate-options');
  await slot('/passkey/verify-authentication');
  await button(page).click();
}
/** DESIGN 5.16's notes, word for word (mfa-inventory and login.html). */
const NOTE = {
  none: 'No passkey was used, so you’re not signed in. Try again, or sign in with your email and password.',
  refused: 'That passkey wasn’t accepted. Try again, or sign in with your email and password. A passkey that was removed or replaced no longer works.',
  held: 'That passkey is too new to sign in with. A new passkey works for sign-in a day after it was added. Until then, sign in with your email and password.',
  fault: 'Sign-in isn’t working right now. The problem is on our side, not with your passkey. Nothing was changed. Try again in a few minutes.',
} as const;
/** The one note a failed press shows (a status or an alert); the person stays on Sign in with no session. */
async function noted(page: Page, note: keyof typeof NOTE): Promise<void> {
  const shown = page.getByRole('alert').or(page.getByRole('status'));
  await expect(shown).toHaveText(NOTE[note]);
  await expect(shown, 'one note').toHaveCount(1);
  expect(new URL(page.url()).pathname).toBe('/sign-in');
  expect(await cookieNames(page)).not.toContain('__Host-poly_handle');
}

for (const [transport, key] of [['internal', 'pkint'], ['usb', 'pkusb']] as const)
  test(`[red] a ${transport} ctap2 resident-key authenticator signs in with no address typed and reaches next, never the offer; the options request carries no identifier  [red if: the button is missing, asks for an address, or sends the person to the offer]`, async ({ page }) => {
    await virtualAuthenticator(page, { transport, credential: user(key) });
    const seen = await open(page);
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue('');
    await press(page);
    await page.waitForURL('**/entities');
    expect(await cookieNames(page)).toContain('__Host-poly_handle');
    const options = seen.auth.filter((r) => r.path === '/passkey/generate-authenticate-options');
    expect(options.map((r) => [r.method, r.query, r.body])).toEqual([['GET', '', '']]);
    expect(seen.pages, 'straight to next').not.toContain('/passkey-offer');
    expect((await page.request.get(`${base}/dashboard`, { maxRedirects: 0 })).status(), 'no further step').toBe(200);
  });

test('[red] K6: an authenticator that cannot verify the user signs nobody in  [red if: user presence alone is accepted]', async ({ page }) => {
  await virtualAuthenticator(page, { userVerified: false, credential: user('pkuv') });
  await open(page);
  await press(page);
  await noted(page, 'none'); // the browser's own refusal: with user verification required it offers no credential
});

test('[red] B2: no passkey on the device, a cancelled prompt and an aborted one show one message, send no assertion, and say nothing of an account  [red if: the three read differently, or one claims no account exists]', async ({ page, context }) => {
  const run = async (p: Page, prepare: () => Promise<unknown>) => {
    await prepare();
    const seen = await open(p);
    await press(p);
    await noted(p, 'none');
    expect(seen.auth.filter((r) => r.path === '/passkey/verify-authentication')).toEqual([]);
  };
  await run(page, () => virtualAuthenticator(page));
  for (const name of ['NotAllowedError', 'AbortError']) {
    const p = await context.newPage();
    await run(p, () => p.addInitScript((n) => { navigator.credentials.get = () => Promise.reject(new DOMException('qa', n)); }, name));
  }
});

test('[red] B3, B4 as the page shows them: a key the server does not know reads "not accepted", a held one reads "too new", and neither is the fault note  [red if: held reads as unknown, either says more, or a refusal reads as our fault (A5.6)]', async ({ browser }) => {
  for (const [key, note] of [['pkgone', 'refused'], ['pkheld', 'held']] as const) {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await virtualAuthenticator(page, { credential: user(key) });
    await open(page);
    await press(page);
    await noted(page, note);
    await expect(page.locator('body')).not.toContainText(NOTE.fault);
    await context.close();
  }
});

// seceng A5.6: the fault note is for a 5xx on either passkey request, and for no answer. Planted at the browser: nothing reaches the service.
for (const [label, path, plant] of [
  ['a 500 on the options', 'generate-authenticate-options', { status: 500, json: { code: 'x', message: 'x' } }],
  ['a 500 on the verification', 'verify-authentication', { status: 500, json: { code: 'sign_in_failed', message: 'sign_in_failed' } }],
  ['a network failure on the options', 'generate-authenticate-options', 'abort'],
  ['a network failure on the verification', 'verify-authentication', 'abort'],
] as const)
  test(`A5.6: ${label} shows the "not working right now" note  [red if: our fault reads as the passkey's, or as nothing]`, async ({ page }) => {
    await virtualAuthenticator(page, { credential: user('pkint') });
    await page.route(`**/api/auth/passkey/${path}`, (route) => (plant === 'abort' ? route.abort('connectionrefused') : route.fulfill(plant)));
    await open(page);
    await button(page).click(); // no limiter slot: the planted request never reaches the service
    await noted(page, 'fault');
  });
