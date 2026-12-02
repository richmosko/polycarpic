// POLY-181 criterion 1 (design: design-system-spec.md § Access & account safety → Sign in, multi-factor authentication; DESIGN second-step page
// states #code, #wrong, #passkey-failed): the held sign-in page opens with the passkey button and the code field together, a passkey failure reads
// under the passkey button and never marks the code field invalid, and the page is the same for every caller (POLY-150 R7). The strings are the
// design's; seceng-181's review may change them (this file is the one place to follow). Tess has an authenticator app, Kay a passkey only.
// Wrong codes here: at most 1 per hold, and every test signs in afresh. Titles end [red if: <mutation>].
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { base, seed, signInUi } from './support.ts';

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
    const k = seed<{ email: string; password: string; credentialId: string; privateKey: string; userHandle: string; rpId: string }>('kay.json');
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

  test('Tess, Kay, and each of them with and without ?with=passkey render identically  [red if: the page reads the hint or the account and shows anything different]', async ({ browser }) => {
    const views: Record<string, Awaited<ReturnType<typeof render>>> = {};
    for (const [name, who] of [['tess', tess()], ['kay', kay()]] as const) {
      const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
      const page = await ctx.newPage();
      await hold(page, who);
      const url = new URL(page.url());
      views[`${name} as sent (${url.search || 'no query'})`] = await render(page);
      for (const withHint of [true, false]) {
        const u = new URL(url);
        if (withHint) u.searchParams.set('with', 'passkey');
        else u.searchParams.delete('with');
        await page.goto(u.toString(), { waitUntil: 'networkidle' });
        views[`${name} ${withHint ? 'with' : 'without'} ?with=passkey`] = await render(page);
      }
      await ctx.close();
    }
    const [[firstName, first], ...rest] = Object.entries(views) as [string, Awaited<ReturnType<typeof render>>][];
    expect(Object.keys(views).length, 'six renderings compared').toBe(6);
    expect(first.text, 'the page says something').toContain('Multi-factor authentication');
    for (const [name, v] of rest) expect(v, `${name} vs ${firstName}`).toEqual(first);
  });

  test('neither caller sees a method named as theirs  [red if: the page says "your passkey" or "your authenticator"]', async ({ page }) => {
    await hold(page, kay());
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/\byour (passkey|authenticator|code|app)\b/i);
    expect(text).not.toMatch(/\b(you have|registered|available|set up) (a )?(passkey|authenticator)/i);
    expect(new URL(page.url()).pathname).toBe('/sign-in/second-step');
    expect(base).toBeTruthy();
  });
});
