// POLY-88 (ruling @ f353842c R3, R4, R11; DESIGN flow 5.15, 5.1): Sign in, Sign up and Settings with Google and GitHub, on a real-domain
// stack (providers.ts). The provider's consent page is answered by the browser (page.route), which sends the browser back to the callback
// with a code for the stand-in inside the sign-in service; nothing leaves this machine. The private-CA (.local) states are on the main stack.
// Texts are DESIGN's. Waits are on a response or a destination URL. Cookies are never read with document.cookie. [red if: <mutation>].
import { expect, type Page } from '@playwright/test';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { codeFor, accountIdFor, type Identity } from '../../../../tests/db/helpers/idp.ts';
import { base as localBase, seed, SHARED, slot, test } from './support.ts';

type Stack = { db: string; server: unknown; secret: string; origins: { on: string; none: string } };
const stack = (): Stack => {
  const s = seed<Stack & { error?: string }>('providers.json');
  if (s.error) throw new Error(s.error);
  return s;
};
test.use({ storageState: { cookies: [], origins: [] }, ignoreHTTPSErrors: true, launchOptions: { args: ['--host-resolver-rules=MAP app.polycarpic-e2e.dev 127.0.0.1'] } });

const sql = async (text: string) => {
  process.env.POLY_TEST_SERVER = JSON.stringify(stack().server);
  const { must } = await import('../../../../tests/db/helpers/pg.ts');
  return must(text, stack().db).rows;
};
const stamp = () => `${Date.now()}-${randomBytes(3).toString('hex')}`;
const COMMON_LINE = 'That password is too common, so it’s easy to guess. Choose a less common one; a few unrelated words together work well.';
const invite = async (email: string) => {
  const token = randomBytes(32).toString('base64url');
  await sql(`INSERT INTO public.invitation (email, role, token_hash, expires_at) VALUES ('${email}', 'viewer', decode('${createHash('sha256').update(Buffer.from(token, 'base64url')).digest('hex')}', 'hex'), now() + interval '1 day')`);
  return token;
};
const on = (path: string) => `${stack().origins.on}${path}`;
const button = (page: Page, name: 'Google' | 'GitHub') => page.getByRole('button', { name: `Continue with ${name}`, exact: true });
/** A page that is interactive: every test that clicks waits for this, so a click never lands before the page's own script. */
async function open(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'load' });
}
/** The provider's consent page: it records each authorize URL and sends the browser back with a code for `identity()`. */
async function consent(page: Page, identity: () => Identity) {
  const seen: URL[] = [];
  await page.route(/^https:\/\/(accounts\.google\.com|github\.com)\//, async (route) => {
    const u = new URL(route.request().url());
    seen.push(u);
    const back = `${u.searchParams.get('redirect_uri')}?${new URLSearchParams({ code: codeFor(identity()), state: u.searchParams.get('state')! })}`;
    await route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
  });
  return seen;
}
const socialBody = (page: Page) => page.waitForRequest((r) => r.url().endsWith('/api/auth/sign-in/social') && r.method() === 'POST');

// ---------------------------------------------------------------- Login
test.describe('Sign in', () => {
  test('both providers, Google first, above the divider; the click sends exactly {provider}, shows the in-flight state and blocks the others  [red if: a button is missing or out of order, the body carries a target, or a second click is possible]', async ({ page }) => {
    await open(page, on('/sign-in'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /Continue with/ })).toHaveText([/Continue with Google/, /Continue with GitHub/]);
    await expect(page.getByText('or', { exact: true })).toBeVisible();
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/api/auth/sign-in/social', async (route) => { await held; await route.fulfill({ status: 500, json: { message: 'x' } }); });
    const sent = socialBody(page);
    await button(page, 'Google').click();
    expect((await sent).postDataJSON()).toEqual({ provider: 'google' });
    const busy = page.getByRole('button', { name: 'Opening Google…' });
    await expect(busy).toHaveAttribute('aria-busy', 'true');
    await expect(button(page, 'GitHub')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveAttribute('aria-disabled', 'true');
    release();
    await expect(page.getByRole('alert')).toContainText('sign-in didn’t finish.'); // the hand-off could not start
  });
  for (const [query, name, title, rest] of [
    ['error=provider&provider=google', 'Google', 'Google sign-in didn’t finish.', 'Nothing was changed. Try again, or sign in with your email and password.'],
    ['error=timeout&provider=github', 'GitHub', 'GitHub took too long to answer.', 'Nothing was changed. Try again in a minute, or sign in with your email and password.'],
  ] as const)
    test(`?${query} shows DESIGN's ${name} note, focused, as an alert  [red if: the text, the role or the focus is wrong]`, async ({ page }) => {
      await open(page, on(`/sign-in?${query}`));
      const note = page.getByRole('alert');
      await expect(note).toContainText(`${title} ${rest}`);
      await expect(note).toBeFocused();
      await expect(button(page, 'Google')).toBeVisible();
    });
  test('an unknown error or provider renders the plain page and echoes nothing  [red if: the query reaches the page]', async ({ page }) => {
    for (const q of ['error=qaecho1&provider=google', 'error=provider&provider=qaecho2', 'error=invite_only&provider=qaecho3', 'error=provider&provider=%3Cimg%20src%3Dx%3E']) {
      await open(page, on(`/sign-in?${q}`));
      await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
      await expect(page.getByRole('alert'), q).toHaveCount(0);
      expect(await page.content(), q).not.toMatch(/qaecho|<img src=x/);
    }
  });
});

// ---------------------------------------------------------------- Sign up
test.describe('Sign up', () => {
  test('from the link: the code is held and stripped before a provider button can be used; the Google round trip creates the account and lands on set-up; the code is in no URL  [red if: the buttons are live before the strip, the code is sent in a URL, or the flow loses it]', async ({ page }) => {
    const email = `e2e-g-${stamp()}@qa.test`;
    const token = await invite(email);
    // the server's own HTML, read from a navigation (page.request does not use the browser's host mapping)
    const ssr = await (await page.goto(on(`/sign-up?invitation=${token}`)))!.text();
    await page.goto('about:blank');
    for (const name of ['Google', 'GitHub']) expect(ssr, `server HTML: ${name} is blocked`).toMatch(new RegExp(`<button[^>]*aria-disabled="true"[^>]*>(?:(?!</button>).)*Continue with ${name}`, 's'));
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));
    const seen = await consent(page, () => ({ email, name: 'Provider Person' }));
    await open(page, on(`/sign-up?invitation=${token}`));
    await expect(page.getByRole('note')).toHaveText('Your invitation is ready. We took the code from your invitation email, so there’s nothing to type. It’s checked when your account is created.');
    // POLY-174 (sign-up.html): one sentence with or without providers; accepting now comes before set-up
    await expect(page.getByText('Next you’ll see what you were invited to and choose whether to accept. Anything shared with you opens once you’ve set up multi-factor authentication: a quick check that it’s really you, usually Face ID or your fingerprint.')).toBeVisible();
    await expect(page.getByLabel('Invitation code', { exact: true }), 'nothing to type').toHaveCount(0);
    await expect(button(page, 'Google')).not.toHaveAttribute('aria-disabled', 'true');
    expect(page.url()).toBe(on('/sign-up'));
    await slot('B/sign-in/social', 5, SHARED);
    const sent = socialBody(page);
    await button(page, 'Google').click();
    expect((await sent).postDataJSON()).toEqual({ provider: 'google', invitationToken: token });
    // POLY-169 ruling A5: a new account lands on the offer; this invitation is the operator's, so it is the plain offer.
    await page.waitForURL(on('/passkey-offer'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in with one glance next time');
    expect(seen).toHaveLength(1);
    expect(seen[0]!.href).not.toContain(token);
    expect(urls.slice(1).filter((u) => u.includes(token)), 'only the first navigation carries it').toEqual([]);
    expect(await sql(`SELECT count(*) FROM public."user" WHERE email = '${email}'`)).toEqual([['1']]);
  });
  test('with no link: one code field takes a pasted link and sends only the code; the buttons and Create account are blocked with the reason until it holds a well-formed code  [red if: the whole link is sent, or a button works without a code]', async ({ page }) => {
    await open(page, on('/sign-up'));
    const field = page.getByLabel('Invitation code', { exact: true });
    await expect(field).toHaveAttribute('autocomplete', 'off');
    await expect(page.getByText('It’s in your invitation email. Opening the link in that email fills this in for you.')).toBeVisible();
    for (const b of [button(page, 'Google'), button(page, 'GitHub'), page.getByRole('button', { name: 'Create account' })]) await expect(b).toHaveAttribute('aria-disabled', 'true');
    await expect(button(page, 'Google')).toHaveAccessibleDescription('Enter your invitation code first.');
    let posts = 0;
    page.on('request', (r) => { if (r.method() === 'POST') posts++; });
    await field.fill('too-short');
    await button(page, 'Google').click({ force: true });
    await expect(button(page, 'Google')).toHaveAttribute('aria-disabled', 'true');
    expect(posts, 'a blocked button sends nothing').toBe(0);
    const code = randomBytes(32).toString('base64url');
    await page.route('https://accounts.google.com/**', (route) => route.fulfill({ status: 204 })); // a 204 keeps the page, so the field can be read after the hand-off
    await field.fill(`  ${on(`/sign-up?invitation=${code}`)}  `);
    await expect(button(page, 'Google')).not.toHaveAttribute('aria-disabled', 'true');
    await slot('B/sign-in/social', 5, SHARED);
    const sent = socialBody(page);
    await button(page, 'Google').click();
    expect((await sent).postDataJSON()).toEqual({ provider: 'google', invitationToken: code });
    expect((await sent).url()).not.toContain(code);
    await expect(field, 'the field is cleared after the submit').toHaveValue('');
  });
  test('a code the server refuses gives one inline alert tied to the field  [red if: the message differs, echoes the server, or the field is not marked]', async ({ page }) => {
    await open(page, on('/sign-up'));
    const field = page.getByLabel('Invitation code', { exact: true });
    await field.fill(randomBytes(32).toString('base64url'));
    await page.getByLabel('Name', { exact: true }).fill('Nobody');
    await page.getByLabel('Email', { exact: true }).fill('nobody@qa.test');
    await page.getByLabel('Password', { exact: true }).fill('e2e correct horse battery staple');
    const answered = page.waitForResponse((r) => r.url().endsWith('/api/auth/sign-up/email'));
    await page.getByRole('button', { name: 'Create account' }).click();
    expect((await answered).status()).toBe(403);
    await expect(page.getByRole('alert')).toHaveText('That code isn’t valid. Check it against your invitation email, or ask the person who invited you for a new invitation.');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveAccessibleDescription(/That code isn’t valid/);
  });
  test('the password path asks for Name, Email and a 10 to 128 character Password, with the help line tied to it  [red if: the page keeps minlength 12 or drops Name or the help line]', async ({ page }) => {
    await open(page, on('/sign-up'));
    await expect(page.getByLabel('Name', { exact: true })).toHaveAttribute('autocomplete', 'name');
    const pw = page.getByLabel('Password', { exact: true });
    for (const [k, v] of [['minlength', '10'], ['maxlength', '128'], ['placeholder', 'At least 10 characters']]) await expect(pw).toHaveAttribute(k!, v!);
    await expect(pw).toHaveAccessibleDescription('Very common passwords aren’t accepted.');
  });
  test('POLY-168: a listed password gets the common line on the field, which is cleared and focused with name and email kept; a short one gets its line and stays as typed  [red if: a code is unmapped, the generic line shows, or the field keeps a listed password]', async ({ page }) => {
    const email = `e2e-pw-${stamp()}@qa.test`;
    const token = await invite(email);
    await open(page, on(`/sign-up?invitation=${token}`));
    const name = page.getByLabel('Name', { exact: true });
    const mailField = page.getByLabel('Email', { exact: true });
    const pw = page.getByLabel('Password', { exact: true });
    await name.fill('Pat');
    await mailField.fill(email);
    const submit = async (value: string) => {
      await pw.fill(value);
      await slot('B/sign-up/email', 5, SHARED);
      const answered = page.waitForResponse((r) => r.url().endsWith('/api/auth/sign-up/email'));
      await page.getByRole('button', { name: 'Create account' }).click();
      return (await answered).status();
    };
    expect(await submit('qwertyuiop')).toBe(400);
    await expect(page.getByRole('alert')).toHaveText(COMMON_LINE);
    await expect(pw).toHaveAccessibleDescription(COMMON_LINE);
    await expect(pw).toHaveAttribute('aria-invalid', 'true');
    await expect(pw).toHaveValue('');
    await expect(pw).toBeFocused();
    await expect(name).toHaveValue('Pat');
    await expect(mailField).toHaveValue(email);
    await expect(page.getByText('Very common passwords aren’t accepted.')).toHaveCount(0);
    expect(await submit('🦊🐙🦉🐝🦔'), '10 UTF-16 units pass the field; the server counts 5').toBe(400);
    await expect(page.getByRole('alert')).toHaveText('Use at least 10 characters.');
    await expect(pw).toHaveAttribute('aria-invalid', 'true');
    await expect(pw).toHaveValue('🦊🐙🦉🐝🦔');
    expect(await sql(`SELECT count(*) FROM public."user" WHERE email = '${email}'`)).toEqual([['0']]);
  });
  test('POLY-168: sign-up picks the too-long line by body.code, never by the server text  [red if: the page renders body.message or the generic line]', async ({ page }) => {
    await page.route('**/api/auth/sign-up/email', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'PASSWORD_TOO_LONG', message: 'server words' }) }));
    await open(page, on(`/sign-up?invitation=${randomBytes(32).toString('base64url')}`));
    await page.getByLabel('Name', { exact: true }).fill('Pat');
    await page.getByLabel('Email', { exact: true }).fill('pat@qa.test');
    const pw = page.getByLabel('Password', { exact: true });
    await pw.fill('a long enough value');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('alert')).toHaveText('Use at most 128 characters.');
    await expect(pw).toHaveValue('a long enough value');
    await expect(page.getByText('server words')).toHaveCount(0);
  });
  test('POLY-168: the reset page clears both fields and focuses the first on the common line, and keeps them on a length line  [red if: the list code falls to the generic line, a field keeps the listed password, or a length refusal clears them]', async ({ page }) => {
    let code = 'PASSWORD_TOO_COMMON';
    await page.route('**/api/auth/reset-password', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code, message: 'server words' }) }));
    await open(page, on('/sign-in/reset#a-token'));
    const first = page.getByLabel('New password', { exact: true });
    const again = page.getByLabel('New password again', { exact: true });
    for (const f of [first, again]) {
      await expect(f).toHaveAttribute('autocomplete', 'new-password');
    }
    await expect(first).toHaveAttribute('minlength', '10');
    await expect(first).toHaveAttribute('maxlength', '128');
    await expect(first).toHaveAccessibleDescription('Very common passwords aren’t accepted.');
    const submit = async () => {
      await first.fill('a long enough value');
      await again.fill('a long enough value');
      await page.getByRole('button', { name: 'Change password' }).click();
    };
    await submit();
    await expect(page.getByRole('alert')).toHaveText(COMMON_LINE);
    await expect(first).toHaveAccessibleDescription(COMMON_LINE);
    await expect(first).toHaveAttribute('aria-invalid', 'true');
    await expect(first).toHaveValue('');
    await expect(again).toHaveValue('');
    await expect(first).toBeFocused();
    for (const [c, line] of [['PASSWORD_TOO_SHORT', 'Use at least 10 characters.'], ['PASSWORD_TOO_LONG', 'Use at most 128 characters.']]) {
      code = c!;
      await submit();
      await expect(page.getByRole('alert')).toHaveText(line!);
      await expect(first).toHaveValue('a long enough value');
      await expect(again).toHaveValue('a long enough value');
    }
    await expect(page.getByText('server words')).toHaveCount(0);
  });
  test('a Google sign-in nobody invited lands on "Invitation needed", with the code field and Google alone; nothing was created  [red if: the page differs from DESIGN, offers the other provider, or an account appears]', async ({ page }) => {
    const email = `e2e-none-${stamp()}@qa.test`;
    await consent(page, () => ({ email }));
    await open(page, on('/sign-in'));
    await slot('B/sign-in/social', 5, SHARED);
    await button(page, 'Google').click();
    await page.waitForURL(on('/sign-up?error=invite_only&provider=google'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Invitation needed');
    await expect(page.getByText('Google signed you in, but there’s no account here for that sign-in.')).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Open the link in your invitation email, or paste its code below and continue with Google again.');
    await expect(page.getByLabel('Invitation code', { exact: true })).toBeVisible();
    await expect(button(page, 'Google')).toBeVisible();
    await expect(button(page, 'GitHub')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /create your account with email and password/i })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in with your email and password' })).toHaveAttribute('href', /\/sign-in$/);
    expect(await page.content()).not.toContain(email);
    expect(await sql(`SELECT count(*) FROM public."user" WHERE email = '${email}'`)).toEqual([['0']]);
  });
  test('a live code with another Google address lands on the address page, showing neither address [red if: it reads as invite-only, or names an address]', async ({ page }) => {
    const invited = `e2e-inv-${stamp()}@qa.test`;
    const other = `e2e-other-${stamp()}@qa.test`;
    const token = await invite(invited);
    await consent(page, () => ({ email: other }));
    await open(page, on(`/sign-up?invitation=${token}`));
    await slot('B/sign-in/social', 5, SHARED);
    await button(page, 'Google').click();
    await page.waitForURL(on('/sign-up?error=address&provider=google'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('That sign-in didn’t match'); // DESIGN @ e5b264db: true of every case that lands here
    const note = page.getByRole('alert');
    await expect(note).toContainText('Google sign-in didn’t match this invitation. Nothing was created. Continue with the Google account whose confirmed email is the invited address, or create your account with email and password.');
    await expect(page.getByText('This invitation works only with the address it was sent to.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in with your email and password' })).toHaveAttribute('href', /\/sign-in$/);
    await expect(note).toBeFocused();
    await expect(page.getByLabel('Invitation code', { exact: true })).toHaveValue('');
    const html = await page.content();
    for (const s of [invited, other, token]) expect(html).not.toContain(s);
  });
  test('a provider failure on a sign-up returns to Sign up with its own text  [red if: it lands on Sign in or shows the Login text]', async ({ page }) => {
    for (const q of ['error=provider&provider=google', 'error=timeout&provider=google']) {
      await open(page, on(`/sign-up?${q}`));
      await expect(page.getByRole('alert')).toContainText('Google sign-in didn’t finish. Nothing was created. Open the link in your invitation email again, or paste its code below and retry.');
      await expect(page.getByLabel('Invitation code', { exact: true })).toBeVisible();
    }
  });
});

// ---------------------------------------------------------------- no provider
test.describe('no provider configured', () => {
  test('a real domain: no provider button, a divider only on Sign in (under the passkey button), and DESIGN\'s note on both pages [red if: a button shows for a `none` provider, or the .local line is used]', async ({ page }) => {
    for (const [path, text] of [
      ['/sign-in', 'Google and GitHub sign-in aren’t turned on for this instance. Sign in with a passkey, or with your email, password and multi-factor authentication.'],
      ['/sign-up', 'Google and GitHub sign-in aren’t turned on for this instance.'],
    ] as const) {
      await open(page, `${stack().origins.none}${path}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText(text, { exact: true })).toBeVisible();
      if (path === '/sign-up') await expect(page.getByText('Create your account with your email and a password', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: /Google|GitHub/ })).toHaveCount(0);
      await expect(page.getByText('or', { exact: true }), path).toHaveCount(path === '/sign-in' ? 1 : 0);
    }
  });
  // the home box is the main stack, so this one stands without the provider stacks
  test('a home box in private-CA mode: no button, and its own line on both pages  [red if: the home box offers a provider]', async ({ page }) => {
    for (const path of ['/sign-in', '/sign-up']) {
      await open(page, `${localBase}${path}`);
      await expect(page.getByText(/Google and GitHub sign-in are not available on this home box/)).toBeVisible();
      await expect(page.getByRole('button', { name: /Google|GitHub/ })).toHaveCount(0);
    }
  });
});

// ---------------------------------------------------------------- Settings
test.describe('Settings: linking and unlinking', () => {
  /** A user with a second step and one linked Google account, signed in with a fresh step-up (superuser fixtures). */
  async function linkedUser(page: Page, o: { fresh: boolean; secondStep?: boolean; signedInAgo?: string }) {
    const email = `e2e-set-${stamp()}@qa.test`;
    const [[uid]] = (await sql(`INSERT INTO public."user" (name, email, email_verified) VALUES ('Sam Settings', '${email}', true) RETURNING id`)) as [[string]];
    if (o.secondStep !== false) await sql(`BEGIN; INSERT INTO public.two_factor (secret, backup_codes, user_id, verified) VALUES ('s', 'b', '${uid}', true); UPDATE public."user" SET two_factor_enabled = true, second_step_at = now() WHERE id = '${uid}'; COMMIT;`);
    await sql(`INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('${accountIdFor('google', { email })}', 'google', '${uid}', now())`);
    const { sessionWithHandle } = await import('../../../../tests/db/helpers/handle.ts');
    process.env.POLY_TEST_SERVER = JSON.stringify(stack().server);
    const s = sessionWithHandle(stack().db, uid, o.fresh ? { fresh: true } : { recentSecondsAgo: 3600 });
    if (o.signedInAgo) await sql(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET created_at = now() - interval '${o.signedInAgo}', updated_at = now() - interval '${o.signedInAgo}' WHERE id = '${s.id}'; COMMIT;`);
    const signedCookie = encodeURIComponent(`${s.token}.${createHmac('sha256', stack().secret).update(s.token).digest('base64')}`);
    const domain = new URL(stack().origins.on).hostname;
    await page.context().addCookies([
      { name: '__Secure-better-auth.session_token', value: signedCookie, domain, path: '/api/auth', secure: true, httpOnly: true, sameSite: 'Lax' },
      { name: '__Host-poly_handle', value: s.handle, domain, path: '/', secure: true, httpOnly: true, sameSite: 'Lax' },
    ]);
    return { email, uid, sessionId: s.id };
  }
  /** The innermost element that holds both the provider's name and its Link or Unlink button: its row. */
  const row = (page: Page, p: 'google' | 'github') => {
    const name = p === 'google' ? 'Google' : 'GitHub';
    return page.locator('div').filter({ has: page.getByRole('button', { name: new RegExp(`^(Link|Unlink) ${name}$`) }) }).filter({ has: page.getByText(name, { exact: true }) }).last();
  };

  test('the only way in cannot be unlinked; Link GitHub goes through the provider and comes back linked; then Unlink asks in a dialog and unlinks  [red if: the last way can be unlinked, a link does not return to Settings, or unlink has no dialog]', async ({ page }) => {
    const u = await linkedUser(page, { fresh: true });
    await consent(page, () => ({ email: u.email }));
    await open(page, on('/settings'));
    await page.waitForURL(on('/settings/second-step'));
    await expect(row(page, 'google')).toContainText('Linked');
    const only = row(page, 'google').getByRole('button', { name: 'Unlink Google' });
    await expect(only).toHaveAttribute('aria-disabled', 'true');
    await expect(only).toHaveAccessibleDescription('Your only way to sign in. Link GitHub first, so you keep a way in.');
    await expect(page.getByText('None. You sign in with Google.')).toBeVisible();
    await expect(row(page, 'github')).toContainText(`Not linked. Linking needs a GitHub account whose confirmed email is ${u.email}.`);
    await row(page, 'github').getByRole('button', { name: 'Link GitHub' }).click();
    await page.waitForURL(on('/settings/second-step?link=ok'));
    await expect(page.getByRole('status').filter({ hasText: 'Sign-in linked.' })).toContainText(`It shows as Linked below. We sent a note about it to ${u.email}.`);
    await expect(row(page, 'github').getByRole('button', { name: 'Unlink GitHub' })).not.toHaveAttribute('aria-disabled', 'true');
    await row(page, 'github').getByRole('button', { name: 'Unlink GitHub' }).click();
    const dialog = page.getByRole('dialog', { name: 'Unlink GitHub?' });
    await expect(dialog).toContainText(`You won’t be able to sign in with GitHub. Your data and your other ways to sign in stay as they are. We’ll send a note about it to ${u.email}.`); // DESIGN @ 1e16351a: true with or without a password
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await sql(`SELECT count(*) FROM public.account WHERE user_id = '${u.uid}'`), 'Cancel unlinked nothing').toEqual([['2']]);
    await row(page, 'github').getByRole('button', { name: 'Unlink GitHub' }).click();
    const done = page.waitForResponse((r) => r.url().endsWith('/api/auth/unlink-account'));
    await page.getByRole('dialog').getByRole('button', { name: 'Unlink GitHub' }).click();
    expect((await done).status()).toBe(200);
    await expect(page.getByRole('status').filter({ hasText: 'GitHub is unlinked.' })).toBeVisible();
    await expect(row(page, 'github').getByRole('button', { name: 'Link GitHub' })).toBeVisible();
  });
  test('W1: a provider-only user whose sign-in is six minutes old is asked to sign in again; the button ends that session, the provider signs in fresh, and the link then works  [red if: "Sign in again" leaves the session live, so the provider sign-in is refused and no link is ever possible]', async ({ page }) => {
    const u = await linkedUser(page, { fresh: false, secondStep: false, signedInAgo: '6 minutes' });
    let asserted: Identity = { email: u.email }; // what the provider says next
    const seen = await consent(page, () => asserted);
    await open(page, on('/settings/second-step'));
    await row(page, 'github').getByRole('button', { name: 'Link GitHub' }).click();
    // DESIGN @ 3cfa96b0: an information note (role="status", not an error), not an alert.
    await expect(page.getByRole('status').filter({ hasText: 'Linking or unlinking needs a recent sign-in.' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(seen, 'no provider URL was followed').toEqual([]);
    const signedOut = page.waitForResponse((r) => r.url().endsWith('/api/auth/sign-out') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Sign in again' }).click();
    expect((await signedOut).status()).toBe(200);
    // POLY-174 R4 (SC C5): Sign in again goes to plain /sign-in; the tab carries where to come back to (was ?next=%2Fsettings%2Fsecond-step).
    await page.waitForURL(on('/sign-in'));
    expect(await sql(`SELECT count(*) FROM public.session WHERE id = '${u.sessionId}'`), 'the old session is gone').toEqual([['0']]);
    await slot('B/sign-in/social', 5, SHARED);
    await button(page, 'Google').click();
    // The provider callback lands on / (ruling R3; keeping `next` is a follow-up, accepted by seceng), signed in with a new session.
    await page.waitForURL((url) => url.origin === stack().origins.on && !url.pathname.startsWith('/sign-'));
    expect(new URL(page.url()).searchParams.get('link'), 'the sign-in was not refused as a link').toBeNull();
    expect(await sql(`SELECT count(*) FROM public.session WHERE user_id = '${u.uid}'`)).toEqual([['1']]);
    await open(page, on('/settings/second-step'));
    asserted = { email: u.email };
    await row(page, 'github').getByRole('button', { name: 'Link GitHub' }).click();
    await page.waitForURL(on('/settings/second-step?link=ok'));
    expect(await sql(`SELECT string_agg(provider_id, ',' ORDER BY provider_id) FROM public.account WHERE user_id = '${u.uid}'`)).toEqual([['github,google']]);
  });
  test('the account\'s email is in the second-step page\'s data and in no other page\'s  [red if: the layout or another page carries the email]', async ({ page }) => {
    const u = await linkedUser(page, { fresh: true });
    await open(page, on('/settings/second-step'));
    const data = async (path: string) => {
      const r = await page.evaluate(async (url) => { const res = await fetch(url, { redirect: 'manual' }); return { status: res.status, text: await res.text() }; }, `${path}/__data.json`);
      expect(r.status, path).toBe(200);
      return r.text;
    };
    expect(await data('/settings/second-step'), 'control').toContain(u.email);
    for (const path of ['/dashboard', '/settings/sessions', '/entities', '/transactions', '/reports'])
      expect(await data(path), path).not.toContain(u.email);
  });
  test('with a stale step-up, Link asks to confirm it is you before any provider URL is requested  [red if: a link starts without step-up, or fails silently]', async ({ page }) => {
    await linkedUser(page, { fresh: false });
    const seen = await consent(page, () => ({ email: 'unused@qa.test' }));
    await open(page, on('/settings/second-step'));
    await row(page, 'github').getByRole('button', { name: 'Link GitHub' }).click();
    await expect(page.getByRole('dialog', { name: /Confirm it.s you/ })).toBeVisible();
    expect(seen).toEqual([]);
  });
  // POLY-177 (row 177-5): "Use a passkey instead" on the provider sign-in-again dialog follows the account's passkeys: absent with none, shown with one.
  test('the provider sign-in-again dialog offers "Use a passkey instead" when the account has a passkey and not when it has none  [red if: the link is always shown, never shown, or keyed on something else]', async ({ page }) => {
    const u = await linkedUser(page, { fresh: false, signedInAgo: '6 minutes' });
    await consent(page, () => ({ email: u.email }));
    const dialog = page.getByRole('dialog', { name: /Confirm it.s you/ });
    const ask = async () => {
      await open(page, on('/settings/second-step'));
      await row(page, 'github').getByRole('button', { name: 'Link GitHub' }).click();
      await expect(dialog).toBeVisible();
      // the server answers a provider-only account whose sign-in is older than 5 minutes with recent_sign_in_required, before any factor is checked
      await dialog.getByLabel('Code from your authenticator app').fill('123456');
      await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    };
    await ask();
    await expect(dialog).toContainText('Sign in with Google again to confirm.');
    await expect(dialog.getByRole('button', { name: 'Use a passkey instead' }), 'no passkey, no link').toHaveCount(0);
    await sql(`INSERT INTO public.passkey (name, public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('Key', 'pk-${stamp()}', '${u.uid}', 'cred-${stamp()}', 0, 'singleDevice', false, 'internal')`);
    await ask();
    await expect(dialog).toContainText('Sign in with Google again to confirm.');
    await expect(dialog.getByRole('button', { name: 'Use a passkey instead' }), 'one passkey, the link').toHaveCount(1);
  });
  test('each ?link value shows DESIGN\'s note through /settings, and anything else shows none and is not echoed  [red if: a text or role is wrong, or the query is echoed]', async ({ page }) => {
    const u = await linkedUser(page, { fresh: true });
    for (const [value, role, text] of [
      ['refused', 'alert', `Nothing was linked. Linking needs a Google or GitHub account whose confirmed email is ${u.email} and that isn’t linked to another account here. If that’s the account you used, try again.`],
      ['provider', 'alert', 'That sign-in didn’t finish. Nothing was linked. Try linking again.'],
      ['timeout', 'alert', 'The provider took too long to answer. Nothing was linked. Try again in a minute.'],
    ] as const) {
      await open(page, on(`/settings?link=${value}`));
      await page.waitForURL(on(`/settings/second-step?link=${value}`));
      await expect(page.getByRole(role).filter({ hasText: text }), value).toBeVisible();
    }
    for (const url of ['/settings?link=qaecho', '/settings/second-step?link=qaecho']) {
      await open(page, on(url));
      await expect(row(page, 'google')).toBeVisible();
      await expect(page.getByText(/Nothing was linked|Sign-in linked/)).toHaveCount(0);
      expect(await page.content()).not.toContain('qaecho');
    }
  });
});
