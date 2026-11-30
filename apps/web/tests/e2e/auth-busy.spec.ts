// POLY-170 (ruling R3, R4.5; ux-copy-handoff.md, DESIGN 5.15 #server-busy): what each surface shows for the busy answer, in a browser.
// Every /api/auth call a test makes is answered by page.route with the service's exact bytes, so nothing here reaches the sign-in
// service, takes a limiter slot or changes a user. That the service sends these bytes is tests/db/auth-hash-busy.test.ts.
// Titles end [red if: <mutation>].
import { expect, test, type Locator, type Page } from '@playwright/test';
import { base } from './support.ts';

const LINE = 'The server is busy right now. Wait a few seconds and try again.';
const PW = 'e2e correct horse battery staple';
const TOKEN = 'A'.repeat(43);
type Answer = { status: number; body?: unknown };
const BUSY: Answer = { status: 503, body: { code: 'AUTH_BUSY', message: 'AUTH_BUSY' } };
/** The client-address 503: no code. */
const NO_CODE: Answer = { status: 503, body: { message: 'Service unavailable' } };

/** Answers each listed /api/auth path with the given answer; `calls` records every /api/auth request the page makes. */
async function fake(page: Page, answers: Record<string, Answer>): Promise<string[]> {
  const calls: string[] = [];
  await page.route('**/api/auth/**', async (route) => {
    const path = new URL(route.request().url()).pathname.slice('/api/auth'.length);
    calls.push(path);
    const a = answers[path];
    if (!a) return route.abort();
    await route.fulfill({ status: a.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(a.status === 503 ? { 'retry-after': '2' } : {}) }, body: JSON.stringify(a.body ?? {}) });
  });
  return calls;
}
const go = async (page: Page, path: string) => {
  await page.goto(`${base}${path}`);
  await page.waitForLoadState('networkidle');
};
/** The line, once, announced politely and never as an alert. */
async function expectBusyLine(scope: Page | Locator): Promise<Locator> {
  const line = scope.getByRole('status').filter({ hasText: LINE });
  await expect(line).toHaveCount(1);
  await expect(scope.getByRole('alert').filter({ hasText: LINE })).toHaveCount(0);
  await expect(scope.getByText(/AUTH_BUSY/)).toHaveCount(0);
  return line;
}
/** DESIGN 5.15 #server-busy: in a dialog the line takes the message slot above the fields, never a place below them. */
async function expectAbove(line: Locator, field: Locator): Promise<void> {
  const [l, f] = [await line.boundingBox(), await field.boundingBox()];
  expect(l && f && l.y + l.height <= f.y, `the busy line ${JSON.stringify(l)} sits above the field ${JSON.stringify(f)}`).toBe(true);
}
/** Held for about 3 s, then released; the line stays. No second request goes out by itself. */
async function expectHeldThenReleased(button: Locator, held: () => Promise<void>, released: () => Promise<void>, calls: string[], path: string): Promise<void> {
  const t0 = Date.now();
  await held();
  await button.click({ force: true }); // a click during the hold sends nothing
  await released();
  expect(Date.now() - t0, 'held about 3 s').toBeGreaterThan(2200);
  expect(calls.filter((c) => c === path), 'one request: the page never retries on its own').toHaveLength(1);
}
const ariaHeld = (b: Locator) => () => expect(b).toHaveAttribute('aria-disabled', 'true');
const ariaFree = (b: Locator) => () => expect(b).not.toHaveAttribute('aria-disabled', 'true', { timeout: 6000 });

test.describe('signed out', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('Sign in: the busy note under the button, which it describes; email and password kept; the password field is neither invalid nor described by it  [red if: the busy answer reads as a wrong password, clears a field, or the page retries]', async ({ page }) => {
    const calls = await fake(page, { '/sign-in/email': BUSY });
    await go(page, '/sign-in');
    await page.getByLabel('Email', { exact: true }).fill('busy@e2e.test');
    await page.getByLabel('Password', { exact: true }).fill(PW);
    const button = page.getByRole('button', { name: 'Sign in', exact: true });
    await button.click();
    await expect(await expectBusyLine(page)).toHaveAttribute('id', 'sign-in-busy');
    await expect(button).toHaveAttribute('aria-describedby', 'sign-in-busy');
    await expect(page.locator('#sign-in-error')).toHaveCount(0);
    const pw = page.getByLabel('Password', { exact: true });
    await expect(pw).toHaveValue(PW);
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue('busy@e2e.test');
    await expect(pw).not.toHaveAttribute('aria-invalid', 'true');
    await expect(pw).not.toHaveAttribute('aria-describedby', /./);
    await expectHeldThenReleased(button, ariaHeld(button), ariaFree(button), calls, '/sign-in/email');
    await expectBusyLine(page);
  });

  test('Sign in: a 503 with no code shows no busy line  [red if: the page reads the status alone]', async ({ page }) => {
    await fake(page, { '/sign-in/email': NO_CODE });
    await go(page, '/sign-in');
    await page.getByLabel('Email', { exact: true }).fill('busy@e2e.test');
    await page.getByLabel('Password', { exact: true }).fill(PW);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.locator('#sign-in-error')).toBeVisible();
    await expect(page.getByText(LINE)).toHaveCount(0);
  });

  test('Sign up: the busy note under Create account; name, email, password and the typed invitation code are all kept  [red if: the code is cleared, so the retry has no invitation, or the line takes the password error\'s place]', async ({ page }) => {
    const calls = await fake(page, { '/sign-up/email': BUSY });
    await go(page, '/sign-up');
    const code = page.getByLabel(/invitation code/i);
    await code.fill(TOKEN);
    await page.getByLabel('Name', { exact: true }).fill('Busy Person');
    await page.getByLabel('Email', { exact: true }).fill('busy@e2e.test');
    await page.getByLabel('Password', { exact: true }).fill(PW);
    const button = page.getByRole('button', { name: /create account/i });
    await button.click();
    await expect(await expectBusyLine(page)).toHaveAttribute('id', 'sign-up-busy');
    await expect(button).toHaveAttribute('aria-describedby', 'sign-up-busy');
    await expect(code).toHaveValue(TOKEN);
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Busy Person');
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue('busy@e2e.test');
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue(PW);
    await expect(page.getByLabel('Password', { exact: true })).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#sign-up-error, #sign-up-password-error')).toHaveCount(0);
    await expectHeldThenReleased(button, ariaHeld(button), ariaFree(button), calls, '/sign-up/email');
  });

  test('Choose a new password: the busy line is a status, both fields are kept, the form stays, the button is disabled about 3 s  [red if: the busy answer reads as a dead link or a failed change]', async ({ page }) => {
    const calls = await fake(page, { '/reset-password': BUSY });
    await go(page, `/sign-in/reset#${TOKEN}`);
    const first = page.getByLabel('New password', { exact: true });
    const again = page.getByLabel('New password again', { exact: true });
    await first.fill(PW);
    await again.fill(PW);
    const button = page.getByRole('button', { name: 'Change password' });
    await button.click();
    await expectBusyLine(page);
    await expect(first).toHaveValue(PW);
    await expect(again).toHaveValue(PW);
    await expect(page.getByText(/This link no longer works|Could not change the password/)).toHaveCount(0);
    await expectHeldThenReleased(button, () => expect(button).toBeDisabled(), () => expect(button).toBeEnabled({ timeout: 6000 }), calls, '/reset-password');
  });
});

test.describe('the second-step dialogs: the set-up (the seeded user with no second step)', () => {
  const openDialog = async (page: Page) => {
    await go(page, '/settings/second-step');
    const dlg = page.getByRole('dialog');
    if (!(await dlg.isVisible())) await page.getByRole('button', { name: 'Set up multi-factor authentication' }).click();
    await expect(dlg).toBeVisible();
    return dlg;
  };

  test('send-code busy: the busy line on the password step, never "codes can\'t be sent"; the password is cleared and Continue is held about 3 s  [red if: any 503 is read as no mail]', async ({ page }) => {
    const calls = await fake(page, { '/second-step/send-code': BUSY });
    const dlg = await openDialog(page);
    await dlg.getByLabel('Password', { exact: true }).fill(PW);
    const button = dlg.getByRole('button', { name: 'Continue' });
    await button.click();
    await expectAbove(await expectBusyLine(dlg), dlg.getByLabel('Password', { exact: true }));
    await expect(dlg).not.toContainText('Codes can\'t be sent');
    await expect(dlg.getByLabel('Password', { exact: true })).toHaveValue('');
    await expect(dlg.getByLabel('Password', { exact: true }), 'focus returns to the cleared password').toBeFocused();
    await dlg.getByLabel('Password', { exact: true }).fill(PW); // so only the hold can keep the next click from sending
    const held = async () => expect((await button.isDisabled()) || (await button.getAttribute('aria-disabled')) === 'true').toBe(true);
    await expectHeldThenReleased(button, held, async () => { await expect(button).toBeEnabled({ timeout: 6000 }); await ariaFree(button)(); }, calls, '/second-step/send-code');
  });

  test('send-code mailer_unavailable still shows no-mail, with no busy line  [red if: the busy branch takes every 503]', async ({ page }) => {
    await fake(page, { '/second-step/send-code': { status: 503, body: { code: 'mailer_unavailable' } } });
    const dlg = await openDialog(page);
    await dlg.getByLabel('Password', { exact: true }).fill(PW);
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await expect(dlg).toContainText('Codes can\'t be sent');
    await expect(dlg.getByText(LINE)).toHaveCount(0);
  });

  test('send-code 503 with no code shows no busy line  [red if: the page reads the status alone]', async ({ page }) => {
    const calls = await fake(page, { '/second-step/send-code': NO_CODE });
    const dlg = await openDialog(page);
    await dlg.getByLabel('Password', { exact: true }).fill(PW);
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await expect.poll(() => calls.filter((c) => c === '/second-step/send-code').length).toBe(1);
    await expect(dlg.getByLabel('Password', { exact: true }).or(dlg.getByText('Codes can\'t be sent'))).toBeVisible();
    await expect(dlg.getByText(LINE)).toHaveCount(0);
  });

  test('enable busy: the busy line on the choose step, the password cleared  [red if: enable shows "That did not work"]', async ({ page }) => {
    await fake(page, { '/second-step/send-code': { status: 200, body: { status: true, sentTo: 'e***@e***.test' } }, '/second-step/confirm-code': { status: 200, body: { status: true } }, '/two-factor/enable': BUSY });
    const dlg = await openDialog(page);
    await dlg.getByLabel('Password', { exact: true }).fill(PW);
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await dlg.getByLabel('Code from the email').fill('123456');
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await dlg.getByRole('radio', { name: /authenticator app/i }).click();
    await dlg.getByLabel('Your password, again').fill(PW);
    await dlg.getByRole('button', { name: 'Show the QR code' }).click();
    await expectAbove(await expectBusyLine(dlg), dlg.getByLabel('Your password, again'));
    await expect(dlg.getByLabel('Your password, again')).toHaveValue('');
    await expect(dlg.getByLabel('Your password, again'), 'focus returns to the cleared password').toBeFocused();
    await expect(dlg).not.toContainText('That did not work');
  });
});

// Una's step-up stamp is an hour old, so each action opens Confirm it's you first; its two calls are faked, so her session stays stale.
test.describe('the second-step dialogs: Confirm it\'s you and the actions behind it (Una)', () => {
  test.use({ storageState: 'tests/e2e/.auth/una.json' });
  const begun: Answer = { status: 200, body: { challengeId: '00000000-0000-4000-8000-000000000170' } };
  const confirmWith = async (page: Page) => {
    const dlg = page.getByRole('dialog', { name: /confirm it's you/i });
    await expect(dlg).toBeVisible();
    await dlg.getByLabel('Password', { exact: true }).fill(PW);
    await dlg.getByLabel(/code from your authenticator app/i).fill('123456');
    await dlg.getByRole('button', { name: 'Confirm' }).click();
    return dlg;
  };

  test('Confirm it\'s you busy: a status line above the fields, both cleared, focus on the password, the challenge kept (no new begin), Confirm held about 3 s  [red if: busy reads as a wrong code, or the challenge is renewed or lost]', async ({ page }) => {
    const calls = await fake(page, { '/second-step/reauth/begin': begun, '/second-step/reauth': BUSY });
    await go(page, '/settings/second-step');
    await page.getByRole('button', { name: /make new codes/i }).click();
    const dlg = await confirmWith(page);
    await expectAbove(await expectBusyLine(dlg), dlg.getByLabel('Password', { exact: true }));
    await expect(dlg.getByRole('alert')).toHaveCount(0);
    await expect(dlg.getByLabel('Password', { exact: true })).toHaveValue('');
    await expect(dlg.getByLabel(/code from your authenticator app/i)).toHaveValue('');
    await expect(dlg.getByLabel('Password', { exact: true })).toBeFocused();
    expect(calls.filter((c) => c === '/second-step/reauth/begin')).toHaveLength(1);
    await dlg.getByLabel('Password', { exact: true }).fill(PW);
    await dlg.getByLabel(/code from your authenticator app/i).fill('123456');
    const button = dlg.getByRole('button', { name: 'Confirm' });
    const held = async () => expect((await button.getAttribute('aria-disabled')) === 'true' || (await button.isDisabled())).toBe(true);
    await expectHeldThenReleased(button, held, async () => { await expect(button).toBeEnabled({ timeout: 6000 }); await ariaFree(button)(); }, calls, '/second-step/reauth');
  });

  test('Make new codes busy (generate-backup-codes): the busy line, the password cleared  [red if: busy shows "That did not work"]', async ({ page }) => {
    await fake(page, { '/second-step/reauth/begin': begun, '/second-step/reauth': { status: 200, body: { status: true } }, '/two-factor/generate-backup-codes': BUSY });
    await go(page, '/settings/second-step');
    await page.getByRole('button', { name: /make new codes/i }).click();
    await confirmWith(page);
    const dlg = page.getByRole('dialog', { name: /make new backup codes/i });
    await dlg.getByLabel('Password', { exact: true }).fill(PW);
    await dlg.getByRole('button', { name: 'Make new codes' }).click();
    await expectAbove(await expectBusyLine(dlg), dlg.getByLabel('Password', { exact: true }));
    await expect(dlg.getByLabel('Password', { exact: true })).toHaveValue('');
    await expect(dlg.getByLabel('Password', { exact: true }), 'focus returns to the cleared password').toBeFocused();
    await expect(dlg).not.toContainText('That did not work');
  });

  test('Remove the authenticator app busy (two-factor/disable): the busy line, not the last-method message; the password cleared  [red if: busy reads as the database refusing the removal]', async ({ page }) => {
    await fake(page, { '/second-step/reauth/begin': begun, '/second-step/reauth': { status: 200, body: { status: true } }, '/two-factor/disable': BUSY });
    await go(page, '/settings/second-step');
    await page.locator('div').filter({ hasText: /^Authenticator app/ }).filter({ has: page.getByRole('button', { name: 'Remove' }) }).last().getByRole('button', { name: 'Remove' }).click();
    await confirmWith(page);
    const dlg = page.getByRole('dialog', { name: /remove the authenticator app/i });
    await dlg.getByLabel('Password', { exact: true }).fill(PW);
    await dlg.getByRole('button', { name: 'Remove', exact: true }).click();
    await expectAbove(await expectBusyLine(dlg), dlg.getByLabel('Password', { exact: true }));
    await expect(dlg.getByLabel('Password', { exact: true })).toHaveValue('');
    await expect(dlg.getByLabel('Password', { exact: true }), 'focus returns to the cleared password').toBeFocused();
    await expect(dlg).not.toContainText(/did not work|may refuse/);
  });
});
