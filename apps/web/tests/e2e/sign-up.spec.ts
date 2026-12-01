// POLY-87 C29 (S9): the /sign-up page and the invitation token in the URL. Titles end with [red if: <mutation>].
// ASSUMED markup (the ruling names the route, not the labels): fields labelled Name, Email, Password and a submit button
// whose accessible name matches /sign up|create account/i; the page posts { invitationToken } to /api/auth/sign-up/email.
import { expect, test } from '@playwright/test';
import { base, PASSWORD, seed, slot } from './support.ts';

const TOKEN = 'A'.repeat(43);

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('/sign-up with an invitation link', () => {
  test('answers Referrer-Policy: no-referrer and Cache-Control: no-store  [red if: the page leaks the token through Referer or a cache]', async ({ request }) => {
    const res = await request.get(`${base}/sign-up?invitation=${TOKEN}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['referrer-policy']).toBe('no-referrer');
    expect(res.headers()['cache-control']).toMatch(/no-store/);
  });

  test('the address bar no longer shows the invitation once the page has read it  [red if: history.replaceState is not called]', async ({ page }) => {
    await page.goto(`${base}/sign-up?invitation=${TOKEN}`);
    await page.waitForLoadState('networkidle');
    expect(page.url()).not.toContain('invitation');
    expect(page.url()).not.toContain(TOKEN);
  });

  test('the form still posts the token it read, as invitationToken  [red if: replaceState happens before the token is read]', async ({ page }) => {
    await page.goto(`${base}/sign-up?invitation=${TOKEN}`);
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Name', { exact: true }).fill('Invited Person');
    await page.getByLabel('Email', { exact: true }).fill('invited@e2e.test');
    await page.getByLabel('Password', { exact: true }).fill('e2e correct horse battery staple');
    const sent = page.waitForRequest((r) => r.url().endsWith('/api/auth/sign-up/email') && r.method() === 'POST');
    await page.getByRole('button', { name: /sign up|create account/i }).click();
    expect((await sent).postDataJSON().invitationToken).toBe(TOKEN);
  });

  // POLY-88: this server runs in private-CA mode, which offers no provider. The buttons are pinned on the real-domain stack in providers.spec.ts.
});

// POLY-169 ruling A5: every new account lands on /passkey-offer. serve.ts seeds one invitation to a shared entity and one from the operator.
for (const [key, heading] of [['entity', 'Grace Owner invited you to Shared Co'],['operator', 'Sign in with one glance next time']] as const)
  test(`A5: a password sign-up with ${key === 'entity' ? 'an entity invitation lands on that invitation' :'an operator invitation lands on the plain offer'}, after saying what follows  [red if: a new account lands elsewhere, or the sentence is missing]`, async ({ page }) => {
    const token = seed<Record<string, string>>('signup-invitations.json')[key]!;
    await page.goto(`${base}/sign-up?invitation=${token}`);
    await page.waitForLoadState('networkidle');
    // POLY-174 (sign-up.html, ux 3e051d21): accepting now comes before set-up
    await expect(page.getByText('Next you’ll see what you were invited to and choose whether to accept. Anything shared with you opens once you’ve set up multi-factor authentication: a quick check that it’s really you, usually Face ID or your fingerprint.')).toBeVisible();
    await page.getByLabel('Name', { exact: true }).fill('New Invitee');
    await page.getByLabel('Email', { exact: true }).fill(`signup-${key}@e2e.test`);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await slot('/sign-up/email');
    await page.getByRole('button', { name: 'Create account' }).click();
    // POLY-174 R4 (flow B4, D1): was "lands on the waiting state". With an entity invitation nothing is accepted yet, so the offer page
    // sends the new account to the invitation itself.
    await page.waitForURL((u) => (key === 'entity' ? /^\/invitation\/[0-9a-f-]{36}$/.test(u.pathname) : u.pathname === '/passkey-offer'));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
  });
