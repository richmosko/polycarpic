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
/** The one alert a failed press shows; the person stays on Sign in with no session. */
async function refusalText(page: Page): Promise<string> {
  const alert = page.getByRole('alert');
  await expect(alert).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/sign-in');
  expect(await cookieNames(page)).not.toContain('__Host-poly_handle');
  return ((await alert.textContent()) ?? '').replace(/\s+/g, ' ').trim();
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
  await refusalText(page);
});

test('[red] B2: no passkey on the device, a cancelled prompt and an aborted one show one message, send no assertion, and say nothing of an account  [red if: the three read differently, or one claims no account exists]', async ({ page, context }) => {
  const texts: string[] = [];
  const run = async (p: Page, prepare: () => Promise<unknown>) => {
    await prepare();
    const seen = await open(p);
    await press(p);
    texts.push(await refusalText(p));
    expect(seen.auth.filter((r) => r.path === '/passkey/verify-authentication')).toEqual([]);
  };
  await run(page, () => virtualAuthenticator(page));
  for (const name of ['NotAllowedError', 'AbortError']) {
    const p = await context.newPage();
    await run(p, () => p.addInitScript((n) => { navigator.credentials.get = () => Promise.reject(new DOMException('qa', n)); }, name));
  }
  expect(new Set(texts).size, JSON.stringify(texts)).toBe(1);
  expect(texts[0]).not.toMatch(/no account|account (does not|doesn’t|doesn't) exist|not registered|none of your/i);
});

test('[red] B3, B4 as the page shows them: a key the server does not know and a held one read differently; only the held one speaks of a day; neither names an account or a time  [red if: held reads as unknown, or either says more]', async ({ browser }) => {
  const texts: Record<string, string> = {};
  for (const key of ['pkgone', 'pkheld'] as const) {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await virtualAuthenticator(page, { credential: user(key) });
    await open(page);
    await press(page);
    texts[key] = await refusalText(page);
    expect(texts[key]).not.toContain(user(key).email);
    expect(texts[key]).not.toMatch(/\b\d{1,2}:\d{2}\b|\bUTC\b|no account/i);
    await context.close();
  }
  expect(texts.pkheld).not.toBe(texts.pkgone);
  expect(texts.pkheld).toMatch(/\bday\b/i);
  expect(texts.pkgone).not.toMatch(/\bday\b|\bhold\b|\bheld\b/i);
});
