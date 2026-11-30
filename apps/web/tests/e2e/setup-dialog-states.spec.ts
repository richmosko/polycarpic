// POLY-169: the set-up dialog's states (seceng A5.4, O4; DESIGN 5.15). A5.4's answers are planted at the browser, so they cost no limiter
// slot and change nothing; the operator-reset flow is the real service's. Titles end [red if: ...].
import { expect, test, type Page } from '@playwright/test';
import { READ_OUT, virtualAuthenticator } from './passkey-fixtures.ts';
import { base, codeFor, outboxMark, PASSWORD, slot } from './support.ts';

const NOT_SENT = 'The email with your code couldn’t be sent just now.';
const BUSY = 'The server is busy right now. Wait a few seconds and try again.';
const FAILED = 'That didn’t work, and nothing was changed. Try again in a minute.';

async function openDialog(page: Page) {
  await page.goto(`${base}/passkey-offer`, { waitUntil: 'networkidle' });
  const dlg = page.getByRole('dialog');
  // A user the gate holds (a reset left them one) is sent to the set-up page, which opens the dialog itself; anyone else opens it here.
  if (new URL(page.url()).pathname === '/passkey-offer') await page.getByRole('button', { name: 'Set up a passkey', exact: true }).click();
  await expect(dlg).toBeVisible();
  return dlg;
}

test.describe('A5.4: what each answer to the send shows', () => {
  test.use({ storageState: 'tests/e2e/.auth/dina.json' });
  type Shows = 'email' | 'not-sent' | 'no-mail' | 'busy' | 'password-error';
  const cases: [string, number, string, Shows, string?][] = [
    ['a 200', 200, '', 'email'],
    ['the per-address cap (429 mail_capped) reads as sent', 429, 'mail_capped', 'email'],
    ['502 mail_send_failed', 502, 'mail_send_failed', 'not-sent'],
    ['503 mailer_unavailable', 503, 'mailer_unavailable', 'no-mail'],
    ['503 AUTH_BUSY', 503, 'AUTH_BUSY', 'busy'],
    ['another 429', 429, 'x', 'password-error', 'Too many attempts. Wait a minute and try again.'],
    ['403 invalid_password', 403, 'invalid_password', 'password-error', "That password isn't right."],
    ['500', 500, 'x', 'password-error', FAILED],
    ['a 502 with another code', 502, 'bad_gateway', 'password-error', FAILED],
  ];
  for (const [label, status, code, shows, line] of cases)
    test(`${label}  [red if: it reaches another state, shows the not-sent line when the send did not fail, or keeps the password]`, async ({ page }) => {
      await page.route('**/api/auth/second-step/send-code', (route) => route.fulfill({ status, json: status === 200 ? { status: true, sentTo: 'd•••@e2e.test' } : { code, message: code } }));
      const dlg = await openDialog(page);
      await dlg.getByLabel('Password', { exact: true }).fill(PASSWORD);
      await dlg.getByRole('button', { name: 'Continue' }).click();
      if (shows === 'email') await expect(dlg.getByLabel('Code from the email')).toBeVisible();
      if (shows === 'not-sent') {
        await expect(dlg.getByRole('alert')).toHaveText(`${NOT_SENT} Nothing was changed. Wait a minute, enter your password and try again.`);
        await expect(dlg.getByRole('button', { name: 'Send the code' })).toBeVisible();
      }
      if (shows === 'no-mail') await expect(dlg.getByRole('status')).toHaveText('Codes can\'t be sent from this server yet, so multi-factor authentication can\'t be set up. Ask the person who runs Polycarpic.');
      if (shows === 'busy') {
        await expect(dlg.getByRole('status')).toHaveText(BUSY);
        await expect(dlg.getByRole('button', { name: 'Continue' }), 'held').toHaveAttribute('aria-disabled', 'true');
        await expect(dlg.getByRole('button', { name: 'Continue' }), 'and released').not.toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 });
      }
      if (line) await expect(dlg.getByRole('alert')).toHaveText(line);
      if (shows !== 'email' && shows !== 'no-mail') await expect(dlg.getByLabel('Password', { exact: true }), 'the password is cleared').toHaveValue('');
      if (shows !== 'not-sent') await expect(dlg).not.toContainText(NOT_SENT);
    });
});

test.describe('O4 / R1: after an operator reset, set-up asks for the code read out on the call', () => {
  test.use({ storageState: 'tests/e2e/.auth/rita.json' });
  test('both codes are asked; a wrong read-out code is refused on its own field and the right one goes on to a passkey  [red if: the field is missing, a wrong code passes, or the mailed code is spent by the refusal]', async ({ page }) => {
    await virtualAuthenticator(page);
    const dlg = await openDialog(page);
    await dlg.getByLabel('Password', { exact: true }).fill(PASSWORD);
    const mark = outboxMark();
    await slot('/second-step/send-code');
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await expect(dlg.getByText('Step 2 of 3 · Two codes')).toBeVisible();
    const emailed = await codeFor('rita@e2e.test', mark);
    await dlg.getByLabel('Code from the email').fill(emailed);
    await dlg.getByLabel('8-digit code from the call').fill(READ_OUT === '00000000' ? '11111111' : '00000000');
    await slot('/second-step/confirm-reset-code');
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await expect(dlg.getByRole('alert')).toContainText('That code didn’t work.');
    await expect(dlg.getByLabel('Code from the email'), 'the mailed code is kept').toHaveValue(emailed);
    await dlg.getByLabel('8-digit code from the call').fill(READ_OUT);
    await slot('/second-step/confirm-reset-code');
    await slot('/second-step/confirm-code');
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await expect(dlg.getByRole('radio', { name: /^Passkey/ }), 'Passkey leads').toHaveAttribute('aria-checked', 'true');
    await dlg.getByRole('button', { name: 'Create passkey' }).click();
    await expect(dlg).toContainText('Your passkey is set up.');
    await expect(dlg.getByTestId('backup-code'), 'a passkey has no backup codes').toHaveCount(0);
  });
});
