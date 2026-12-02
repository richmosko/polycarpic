// POLY-181 criterion 1 (design: design-system-spec.md § Access & account safety → Sign in, multi-factor authentication; DESIGN second-step page
// states #code, #wrong, #passkey-failed): the held sign-in page opens with the passkey button and the code field together, a passkey failure reads
// under the passkey button and never marks the code field invalid, and the page is the same for every caller (POLY-150 R7). The strings are the
// design's, final after seceng's review (process/cairn/reviews/POLY-181/design-security-review.md; B1–B6 are tested below). Tess has an authenticator app, Kay a passkey only.
// Wrong codes here: at most 1 per hold, and every test signs in afresh. Titles end [red if: <mutation>].
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { seed, signInUi, slot } from './support.ts';
import { totp } from '../../../../tests/db/helpers/totp.ts';

test.use({ storageState: { cookies: [], origins: [] } });

const tess = () => seed<{ email: string; password: string }>('tess.json');
const kay = () => seed<{ email: string; password: string }>('kay.json');

const SUBTITLE = 'One more check that it’s really you. Use a passkey, or a code from an authenticator app.';
const PASSKEY_HELP = 'Face ID, your fingerprint or a PIN.';
const PASSKEY_FAILED = 'That passkey didn’t work. Try again, or enter a code.';
const WRONG_CODE = "That code didn't work. Check it and try again.";
const LOST = 'Lost every method? The person who runs this instance can reset your multi-factor authentication.';

async function hold(page: Page, who: { email: string; password: string }): Promise<void> {
  await signInUi(page, who.email, who.password);
  await page.waitForURL('**/sign-in/second-step**');
  await page.waitForLoadState('networkidle');
}
const passkeyButton = (page: Page) => page.getByRole('button', { name: 'Use a passkey', exact: true });
const codeField = (page: Page) => page.getByLabel('Code from an authenticator app', { exact: true });
/** A virtual authenticator holding no credential: the browser's prompt then ends in a refusal, like a closed or timed-out prompt. */
async function emptyAuthenticator(page: Page): Promise<CDPSession> {
  const client = await page.context().newCDPSession(page);
  await client.send('WebAuthn.enable');
  await client.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return client;
}

test.describe('the first view', () => {
  test('shows the title, the subtitle, the passkey button and the code field together, with the design\'s words  [red if: the passkey is a small ghost link under the code form, or the subtitle names only the authenticator app]', async ({ page }) => {
    await hold(page, tess());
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

  test('the passkey button is above the code field, and the code field is not autofocused; Tab goes passkey, code, Continue, backup code  [red if: the code field is first or focused on load]', async ({ page }) => {
    await hold(page, tess());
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

  test('the backup view returns by "Use a passkey or an authenticator app"  [red if: the return link keeps naming only the authenticator app]', async ({ page }) => {
    await hold(page, tess());
    await page.getByRole('button', { name: 'Use a backup code', exact: true }).click();
    await page.getByRole('button', { name: 'Use a passkey or an authenticator app', exact: true }).click();
    await expect(passkeyButton(page)).toBeVisible();
    await expect(codeField(page)).toBeVisible();
  });
});

test.describe('the messages', () => {
  test('a passkey failure reads under the passkey button, is described by it, and does not mark the code field invalid  [red if: the message sits on the code field, or the field turns invalid]', async ({ page }) => {
    await hold(page, tess());
    await emptyAuthenticator(page);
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

  test('a server refusal of the passkey options reads the same message under the passkey button  [red if: a refusal shows another text or lands on the code field]', async ({ page }) => {
    await hold(page, tess());
    await page.route('**/api/auth/passkey/generate-authenticate-options', (r) => r.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"NOPE","message":"no"}' }));
    await passkeyButton(page).click();
    await expect(page.getByRole('alert')).toHaveText(PASSKEY_FAILED);
    await expect(codeField(page)).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('a wrong code still reads under the code field and marks it invalid, and the passkey button is not described by it  [red if: the code message moves, or no field is marked]', async ({ page }) => {
    await hold(page, tess());
    await codeField(page).fill('000000');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText(WRONG_CODE);
    await expect(codeField(page)).toHaveAttribute('aria-invalid', 'true');
    const id = await page.getByRole('alert').getAttribute('id');
    expect(await codeField(page).getAttribute('aria-describedby')).toContain(id!);
    expect((await passkeyButton(page).getAttribute('aria-describedby')) ?? '', 'the passkey button does not carry the code message').not.toContain(id!);
  });

  test('the passkey that works still reaches next from the first view  [red if: the redesign breaks the passkey path]', async ({ page }) => {
    const k = seed<{ email: string; password: string; credentialId: string; privateKey: string; userHandle: string; rpId: string }>('pk2.json');
    await signInUi(page, k.email, k.password);
    await page.waitForURL('**/sign-in/second-step**');
    const client = await page.context().newCDPSession(page);
    await client.send('WebAuthn.enable');
    const { authenticatorId } = await client.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await client.send('WebAuthn.addCredential', { authenticatorId, credential: { credentialId: Buffer.from(k.credentialId, 'base64url').toString('base64'), isResidentCredential: true, rpId: k.rpId, privateKey: k.privateKey, userHandle: k.userHandle, signCount: 0 } });
    await passkeyButton(page).click();
    await page.waitForURL('**/dashboard');
  });
});

// R7: the page is the same for every caller. Tess holds an authenticator app, Kay only a passkey (the sign-in sends her to ?with=passkey); the
// page may not tell them apart, by its text, its markup or its accessibility tree, with or without the URL hint.
test.describe('one page for every caller (POLY-150 R7)', () => {
  const render = async (page: Page) => ({
    text: await page.locator('body').innerText(),
    form: await page.locator('form').first().evaluate((e) => e.outerHTML),
    tree: await page.locator('body').ariaSnapshot(),
    title: await page.title(),
  });

  // B1 (seceng review): identical DOM for ?with=passkey, ?with=code and none, for both callers, and for what each sign-in sent them to.
  test('Tess and Kay, as sent and with ?with=passkey, ?with=code and no hint, render identically  [red if: the page reads the hint or the account and shows anything different]', async ({ browser }) => {
    const views: Record<string, Awaited<ReturnType<typeof render>>> = {};
    for (const [name, who] of [['tess', tess()], ['kay', kay()]] as const) {
      const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
      const page = await ctx.newPage();
      await hold(page, who);
      const url = new URL(page.url());
      views[`${name} as sent (${url.search || 'no query'})`] = await render(page);
      for (const hint of ['passkey', 'code', null]) {
        const u = new URL(url);
        u.searchParams.delete('with');
        if (hint) u.searchParams.set('with', hint);
        await page.goto(u.toString(), { waitUntil: 'networkidle' });
        views[`${name} with=${hint ?? 'none'}`] = await render(page);
      }
      await ctx.close();
    }
    const [[firstName, first], ...rest] = Object.entries(views) as [string, Awaited<ReturnType<typeof render>>][];
    expect(Object.keys(views).length, 'eight renderings compared').toBe(8);
    expect(first.text, 'the page says something').toContain('Multi-factor authentication');
    for (const [name, v] of rest) expect(v, `${name} vs ${firstName}`).toEqual(first);
  });

  test('neither caller sees a method named as theirs  [red if: the page says "your passkey" or "your authenticator"]', async ({ page }) => {
    await hold(page, kay());
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/\byour (passkey|authenticator|code|app)\b/i);
    expect(text).not.toMatch(/\b(you have|registered|available|set up) (a )?(passkey|authenticator)/i);
    expect(new URL(page.url()).pathname).toBe('/sign-in/second-step');
  });
});

// B2, B3 (seceng review): the page starts nothing on its own and focuses nothing.
test.describe('nothing starts on its own (B2, B3)', () => {
  test('on mount: no options request, no navigator.credentials.get, no conditional mediation, no autocomplete=webauthn, no autofocus, nothing focused  [red if: the passkey prompt or a focus starts without a click]', async ({ page }) => {
    await hold(page, tess());
    const options: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/passkey/')) options.push(r.url()); });
    await page.addInitScript(() => {
      (window as any).__gets = 0;
      const get = navigator.credentials.get.bind(navigator.credentials);
      navigator.credentials.get = (o?: CredentialRequestOptions) => { (window as any).__gets++; return get(o); };
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    expect(options, 'no passkey request on mount').toEqual([]);
    expect(await page.evaluate(() => (window as any).__gets), 'no credentials.get on mount').toBe(0);
    expect(await page.locator('[autofocus], [autocomplete*="webauthn"]').count()).toBe(0);
    expect(await page.evaluate(() => document.activeElement?.tagName), 'nothing has focus').toBe('BODY');
  });
});

// B5, B6 (seceng review): one text for every passkey non-success; 401 on options is the expired view; passkey and code errors are separate.
test.describe('passkey outcomes and separate error states (B5, B6)', () => {
  const failures: [string, number][] = [['options 400', 400], ['options 403', 403], ['options 429', 429], ['options 500', 500]];

  test('a refusal, and options answered 400, 403, 429 or 500, each read the one passkey text  [red if: any outcome reads another text or lands on the code field]', async ({ page }) => {
    await hold(page, tess());
    await emptyAuthenticator(page);
    const hits = { n: 0 };
    await page.route('**/api/auth/passkey/generate-authenticate-options', (r) => { hits.n++; return r.continue(); });
    await passkeyButton(page).click();
    await expect(page.getByRole('alert'), 'the browser refuses').toHaveText(PASSKEY_FAILED);
    await page.unroute('**/api/auth/passkey/generate-authenticate-options');
    for (const [label, status] of failures) {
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

  test('options answered 401 goes to the expired view, as today  [red if: the exception is lost]', async ({ page }) => {
    await hold(page, tess());
    await page.route('**/api/auth/passkey/generate-authenticate-options', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"code":"INVALID_TWO_FACTOR_COOKIE"}' }));
    await passkeyButton(page).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in again');
  });

  test('a verify answered 403 or 429 reads the same passkey text  [red if: a server refusal of the assertion reads another text]', async ({ page }) => {
    const k = seed<{ email: string; password: string; credentialId: string; privateKey: string; userHandle: string; rpId: string }>('pk2.json');
    await signInUi(page, k.email, k.password);
    await page.waitForURL('**/sign-in/second-step**');
    await page.waitForLoadState('networkidle');
    const client = await page.context().newCDPSession(page);
    await client.send('WebAuthn.enable');
    const { authenticatorId } = await client.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await client.send('WebAuthn.addCredential', { authenticatorId, credential: { credentialId: Buffer.from(k.credentialId, 'base64url').toString('base64'), isResidentCredential: true, rpId: k.rpId, privateKey: k.privateKey, userHandle: k.userHandle, signCount: 0 } });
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

  test('the two error states are separate: a code failure clears the passkey message, a passkey failure clears the code message, switching method clears both  [red if: one message fills the other\'s place, or a stale message survives]', async ({ page }) => {
    await hold(page, tess());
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

  test('on the locked view a passkey failure reads the same text under its own button  [red if: the locked view has another text or none]', async ({ page }) => {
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
});
