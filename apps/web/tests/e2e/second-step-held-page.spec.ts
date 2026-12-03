// POLY-181 criterion 1 (design: design-system-spec.md § Access & account safety → Sign in, multi-factor authentication; DESIGN second-step page
// states #code, #wrong, #passkey-failed): the held sign-in page opens with the passkey button and the code field together, a passkey failure reads
// under the passkey button and never marks the code field invalid, and the page is the same for every caller (POLY-150 R7). The strings are the
// design's, final after seceng's review (process/cairn/reviews/POLY-181/design-security-review.md; B1–B6 are tested below).
// Tess has an authenticator app, Kay and Pk2 a passkey only, Lock30 is a locked account.
// Sign-ins are the cost here (the sign-in limiter allows 5 a minute for every worker): four in all, one hold per user shared by the tests of that
// user, which run in order and each start from a reload of the same held page. Wrong codes on Tess's hold: 2 of the 5 a hold allows.
// Titles end [red if: <mutation>].
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { E2E_ADDRESS_HEADER } from './client-address.ts';
import { seed, signInUi, slot, test } from './support.ts';
import { totp } from '../../../../tests/db/helpers/totp.ts';

test.use({ storageState: { cookies: [], origins: [] } });

type Who = { email: string; password: string };
const tess = () => seed<Who>('tess.json');
const kay = () => seed<Who>('kay.json');

const SUBTITLE = 'One more check that it’s really you. Use a passkey, or a code from an authenticator app.';
const PASSKEY_HELP = 'Face ID, your fingerprint or a PIN.';
const PASSKEY_FAILED = 'That passkey didn’t work. Try again, or enter a code.';
const WRONG_CODE = "That code didn't work. Check it and try again.";
const LOST = 'Lost every method? The person who runs this instance can reset your multi-factor authentication.';

async function hold(page: Page, who: Who, address?: string): Promise<void> {
  await signInUi(page, who.email, who.password, '/dashboard', address);
  await page.waitForURL('**/sign-in/second-step**');
  await page.waitForLoadState('networkidle');
}
const passkeyButton = (page: Page) => page.getByRole('button', { name: 'Use a passkey', exact: true });
const codeField = (page: Page) => page.getByLabel('Code from an authenticator app', { exact: true });
const AUTHENTICATOR = { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } as const;
/** A virtual authenticator holding no credential: the browser's prompt then ends in a refusal, like a closed or timed-out prompt. */
async function emptyAuthenticator(page: Page): Promise<void> {
  const client = await page.context().newCDPSession(page);
  await client.send('WebAuthn.enable');
  await client.send('WebAuthn.addVirtualAuthenticator', { options: AUTHENTICATOR });
}
async function credentialAuthenticator(page: Page, k: { credentialId: string; privateKey: string; userHandle: string; rpId: string }): Promise<void> {
  const client = await page.context().newCDPSession(page);
  await client.send('WebAuthn.enable');
  const { authenticatorId } = await client.send('WebAuthn.addVirtualAuthenticator', { options: AUTHENTICATOR });
  await client.send('WebAuthn.addCredential', { authenticatorId, credential: { credentialId: Buffer.from(k.credentialId, 'base64url').toString('base64'), isResidentCredential: true, rpId: k.rpId, privateKey: k.privateKey, userHandle: k.userHandle, signCount: 0 } });
}
// A beforeAll hook runs outside the per-test address (the fixture patches browser.newContext only around tests), so a hook passes its own
// `e2eAddress`: the same allocator as every test's, and the context and the slot both use it. In a test body `address` is left out.
async function freshHold(browser: Browser, who: Who, address?: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, ...(address ? { extraHTTPHeaders: { [E2E_ADDRESS_HEADER]: address } } : {}) });
  ctx.setDefaultTimeout(15_000);
  const page = await ctx.newPage();
  // Counts credentials.get from the page's own load (B2); render() reads it back, so a prompt started under one URL only is a difference.
  await page.addInitScript(() => {
    (window as any).__gets = 0;
    const get = navigator.credentials.get.bind(navigator.credentials);
    navigator.credentials.get = (o?: CredentialRequestOptions) => { (window as any).__gets++; return get(o); };
  });
  await hold(page, who, address);
  return { ctx, page };
}
/** Each test starts from the same held first view: routes cleared, page reloaded (the hold cookie stays). */
async function restart(page: Page): Promise<void> {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.reload({ waitUntil: 'networkidle' });
}
const render = async (page: Page) => ({
  text: await page.locator('body').innerText(),
  form: await page.locator('form').first().evaluate((e) => e.outerHTML),
  tree: await page.locator('body').ariaSnapshot(),
  title: await page.title(),
  // B1 also covers what the page does, not only what it shows: which element holds the focus and whether a passkey prompt was started.
  focus: await page.evaluate(() => { const a = document.activeElement; return a ? [a.tagName, a.id, a.getAttribute('name') ?? ''].join('|') : ''; }),
  prompts: await page.evaluate(() => (window as any).__gets as number),
});

// One hold for Tess: the first view, the messages, the order of things, B1 (her half), B2, B3, B5, B6.
test.describe.serial('the held page, Tess (an authenticator app)', () => {
  let ctx: BrowserContext;
  let page: Page;
  let sentUrl: URL;
  const tessViews: Record<string, Awaited<ReturnType<typeof render>>> = {};

  test.beforeAll(async ({ browser, e2eAddress }) => {
    ({ ctx, page } = await freshHold(browser, tess(), e2eAddress));
    sentUrl = new URL(page.url());
    await emptyAuthenticator(page);
    await page.reload({ waitUntil: 'networkidle' });
  });
  test.afterAll(async () => { await ctx.close(); });
  test.beforeEach(async () => { await restart(page); });

  test('the first view shows the title, the subtitle, the passkey button and the code field together, with the design\'s words  [red if: the passkey is a small ghost link under the code form, or the subtitle names only the authenticator app]', async () => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Multi-factor authentication');
    await expect(page.getByText(SUBTITLE, { exact: true })).toBeVisible();
    await expect(passkeyButton(page)).toBeVisible();
    await expect(page.getByText(PASSKEY_HELP, { exact: true })).toBeVisible();
    await expect(codeField(page)).toBeVisible();
    await expect(codeField(page)).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(codeField(page)).toHaveAttribute('placeholder', '000000');
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Use a backup code', exact: true })).toBeVisible();
    await expect(page.getByText(LOST, { exact: true })).toBeVisible();
    await expect(page.getByText('Enter the code from your authenticator app.'), 'the old one-method sentence is gone').toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Use a passkey instead' }), 'the old ghost link is gone').toHaveCount(0);
  });

  test('the passkey button is above the code field, and the code field is not autofocused; Tab goes passkey, code, Continue, backup code  [red if: the code field is first or focused on load]', async () => {
    const pk = (await passkeyButton(page).boundingBox())!;
    const field = (await codeField(page).boundingBox())!;
    expect(pk.y + pk.height, 'the passkey button is above the field').toBeLessThanOrEqual(field.y);
    await expect(codeField(page), 'no autofocus').not.toBeFocused();
    await passkeyButton(page).focus();
    await page.keyboard.press('Tab');
    await expect(codeField(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Use a backup code', exact: true })).toBeFocused();
  });

  test('the backup view returns by "Use a passkey or an authenticator app"  [red if: the return link keeps naming only the authenticator app]', async () => {
    await page.getByRole('button', { name: 'Use a backup code', exact: true }).click();
    await page.getByRole('button', { name: 'Use a passkey or an authenticator app', exact: true }).click();
    await expect(passkeyButton(page)).toBeVisible();
    await expect(codeField(page)).toBeVisible();
  });

  // B2, B3 (seceng review): the page starts nothing on its own and focuses nothing. The init script counts credentials.get from the page's load.
  test('on mount: no passkey request, no navigator.credentials.get, no conditional mediation, no autocomplete=webauthn, no autofocus, nothing focused (B2, B3)  [red if: the passkey prompt or a focus starts without a click]', async () => {
    const requests: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/passkey/')) requests.push(r.url()); });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    expect(requests, 'no passkey request on mount').toEqual([]);
    expect(await page.evaluate(() => (window as any).__gets), 'no credentials.get on mount').toBe(0);
    expect(await page.locator('[autofocus], [autocomplete*="webauthn"]').count()).toBe(0);
    expect(await page.evaluate(() => document.activeElement?.tagName), 'nothing has focus').toBe('BODY');
    page.removeAllListeners('request');
  });

  test('a passkey failure reads under the passkey button, is described by it, and does not mark the code field invalid  [red if: the message sits on the code field, or the field turns invalid]', async () => {
    await passkeyButton(page).click();
    const alert = page.getByRole('alert');
    await expect(alert).toHaveText(PASSKEY_FAILED);
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(codeField(page)).not.toHaveAttribute('aria-invalid', 'true');
    await expect(codeField(page)).not.toHaveAttribute('aria-describedby', /.+/);
    const pk = (await passkeyButton(page).boundingBox())!;
    const a = (await alert.boundingBox())!;
    const field = (await codeField(page).boundingBox())!;
    expect(a.y, 'under the passkey button').toBeGreaterThanOrEqual(pk.y + pk.height);
    expect(a.y + a.height, 'and above the code field').toBeLessThanOrEqual(field.y);
    const id = await alert.getAttribute('id');
    expect(id).toBeTruthy();
    expect(await passkeyButton(page).getAttribute('aria-describedby'), 'the button names the message').toContain(id!);
    await expect(page).toHaveURL(/\/sign-in\/second-step/);
  });

  test('a server refusal of the passkey options reads the same message under the passkey button  [red if: a refusal shows another text or lands on the code field]', async () => {
    await page.route('**/api/auth/passkey/generate-authenticate-options', (r) => r.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"NOPE","message":"no"}' }));
    await passkeyButton(page).click();
    await expect(page.getByRole('alert')).toHaveText(PASSKEY_FAILED);
    await expect(codeField(page)).not.toHaveAttribute('aria-invalid', 'true');
  });

  // B5 (seceng review): one text for every passkey non-success; 401 on options is the expired view.
  test('a refusal, and options answered 400, 403, 429 or 500, each read the one passkey text (B5)  [red if: any outcome reads another text or lands on the code field]', async () => {
    await passkeyButton(page).click();
    await expect(page.getByRole('alert'), 'the browser refuses').toHaveText(PASSKEY_FAILED);
    for (const [label, status] of [['options 400', 400], ['options 403', 403], ['options 429', 429], ['options 500', 500]] as const) {
      let seen = 0;
      await page.route('**/api/auth/passkey/generate-authenticate-options', (r) => { seen++; return r.fulfill({ status, contentType: 'application/json', body: '{"code":"X"}' }); });
      await passkeyButton(page).click();
      await expect.poll(() => seen, label).toBeGreaterThan(0);
      await expect(page.getByRole('alert'), label).toHaveText(PASSKEY_FAILED);
      await expect(page.getByRole('alert'), label).toHaveCount(1);
      await expect(codeField(page), label).not.toHaveAttribute('aria-invalid', 'true');
      await page.unroute('**/api/auth/passkey/generate-authenticate-options');
    }
  });

  test('a wrong code still reads under the code field and marks it invalid, and the passkey button is not described by it  [red if: the code message moves, or no field is marked]', async () => {
    await codeField(page).fill('000000');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText(WRONG_CODE);
    await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');
    const id = await page.getByRole('alert').getAttribute('id');
    expect(await codeField(page).getAttribute('aria-describedby')).toContain(id!);
    expect((await passkeyButton(page).getAttribute('aria-describedby')) ?? '', 'the passkey button does not carry the code message').not.toContain(id!);
  });

  // B6 (seceng review): two separate error states.
  test('the two error states are separate: a code failure clears the passkey message, a passkey failure clears the code message, switching method clears both (B6)  [red if: one message fills the other\'s place, or a stale message survives]', async () => {
    await page.route('**/api/auth/passkey/generate-authenticate-options', (r) => r.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"X"}' }));
    await passkeyButton(page).click();
    await expect(page.getByRole('alert')).toHaveText(PASSKEY_FAILED);
    await codeField(page).fill('000000');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText(WRONG_CODE);
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');
    await passkeyButton(page).click();
    await expect(page.getByRole('alert')).toHaveText(PASSKEY_FAILED);
    await expect(codeField(page), 'a passkey failure leaves the code field valid').not.toHaveAttribute('aria-invalid', 'true');
    await page.getByRole('button', { name: 'Use a backup code', exact: true }).click();
    await expect(page.getByRole('alert'), 'switching method clears the message').toHaveCount(0);
    await page.getByRole('button', { name: 'Use a passkey or an authenticator app', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(codeField(page)).not.toHaveAttribute('aria-invalid', 'true');
  });

  // B1, Tess's half: as sent and with each hint, on her one hold. Kay's half is in the next block, and the two are compared there.
  test('B1, Tess: as sent and with ?with=passkey, ?with=code and no hint render identically  [red if: the page reads the hint and shows anything different]', async () => {
    tessViews['as sent'] = await render(page);
    for (const hint of ['passkey', 'code', null]) {
      const u = new URL(sentUrl);
      u.searchParams.delete('with');
      if (hint) u.searchParams.set('with', hint);
      await page.goto(u.toString(), { waitUntil: 'networkidle' });
      tessViews[`with=${hint ?? 'none'}`] = await render(page);
    }
    for (const [name, v] of Object.entries(tessViews)) expect(v, `tess ${name} vs as sent`).toEqual(tessViews['as sent']);
    expect(tessViews['as sent']!.text, 'the page says something').toContain('Multi-factor authentication');
    expect([tessViews['as sent']!.focus, tessViews['as sent']!.prompts], 'nothing focused, no prompt started').toEqual(['BODY||', 0]);
  });

  // The 401 sends the page to the expired view and ends its usefulness for the next test, so it runs last on this hold (the 401 is a stand-in: the hold stays valid).
  test('options answered 401 goes to the expired view, as today (B5)  [red if: the exception is lost]', async () => {
    await page.route('**/api/auth/passkey/generate-authenticate-options', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"INVALID_TWO_FACTOR_COOKIE"}' }));
    await passkeyButton(page).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in again');
  });

  test.describe.serial('Kay (a passkey only), compared with Tess (R7)', () => {
    test('Kay as sent and with ?with=passkey, ?with=code and no hint renders exactly as Tess does, and names no method as hers  [red if: the page reads the hint or the account, or says "your passkey"]', async ({ browser }) => {
      const k = await freshHold(browser, kay());
      try {
        const url = new URL(k.page.url());
        const views: Record<string, Awaited<ReturnType<typeof render>>> = { [`kay as sent (${url.search || 'no query'})`]: await render(k.page) };
        for (const hint of ['passkey', 'code', null]) {
          const u = new URL(url);
          u.searchParams.delete('with');
          if (hint) u.searchParams.set('with', hint);
          await k.page.goto(u.toString(), { waitUntil: 'networkidle' });
          views[`kay with=${hint ?? 'none'}`] = await render(k.page);
        }
        expect(Object.keys(tessViews).length, 'Tess\'s four renderings were taken').toBe(4);
        for (const [name, v] of Object.entries(views)) expect(v, `${name} vs tess as sent`).toEqual(tessViews['as sent']);
        const text = views[`kay with=none`]!.text;
        expect(text).not.toMatch(/\byour (passkey|authenticator|code|app)\b/i);
        expect(text).not.toMatch(/\b(you have|registered|available|set up) (a )?(passkey|authenticator)/i);
        expect(new URL(k.page.url()).pathname).toBe('/sign-in/second-step');
      } finally {
        await k.ctx.close();
      }
    });
  });
});

// One hold for Pk2 (a passkey only, with a credential of its own): server refusals of the assertion, then the passkey that works. The success ends the hold, so it is last.
test.describe.serial('the held page, a passkey only (Pk2)', () => {
  let ctx: BrowserContext;
  let page: Page;
  test.beforeAll(async ({ browser, e2eAddress }) => {
    ({ ctx, page } = await freshHold(browser, seed<Who>('pk2.json'), e2eAddress));
    await credentialAuthenticator(page, seed('pk2.json'));
  });
  test.afterAll(async () => { await ctx.close(); });

  test('a verify answered 403 or 429 reads the same passkey text (B5)  [red if: a server refusal of the assertion reads another text]', async () => {
    for (const status of [403, 429]) {
      let seen = 0;
      await page.route('**/api/auth/passkey/verify-authentication', (r) => { seen++; return r.fulfill({ status, contentType: 'application/json', body: '{"code":"X"}' }); });
      await passkeyButton(page).click();
      await expect.poll(() => seen, `verify ${status}`).toBeGreaterThan(0);
      await expect(page.getByRole('alert'), `verify ${status}`).toHaveText(PASSKEY_FAILED);
      await expect(codeField(page)).not.toHaveAttribute('aria-invalid', 'true');
      await page.unroute('**/api/auth/passkey/verify-authentication');
    }
  });

  test('the passkey that works still reaches next from the first view  [red if: the redesign breaks the passkey path]', async () => {
    await passkeyButton(page).click();
    await page.waitForURL('**/dashboard');
  });
});

// The locked view: one locked account.
test('on the locked view a passkey failure reads the same text under its own button (B6)  [red if: the locked view has another text or none]', async ({ page }) => {
  const u = seed<Record<string, { email: string; secret: string }>>('lock-users.json')['lock30']!;
  await signInUi(page, u.email, seed<{ password: string }>('seeds.json').password);
  await page.waitForURL('**/sign-in/second-step**');
  await codeField(page).fill(totp(u.secret));
  await slot('/two-factor/verify-totp');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText(/codes are paused for this account/i)).toBeVisible();
  await page.route('**/api/auth/passkey/generate-authenticate-options', (r) => r.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"X"}' }));
  await passkeyButton(page).click();
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText(PASSKEY_FAILED);
  const pk = (await passkeyButton(page).boundingBox())!;
  expect((await alert.boundingBox())!.y, 'under its own button').toBeGreaterThanOrEqual(pk.y + pk.height);
});
