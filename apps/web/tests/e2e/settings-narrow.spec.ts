// POLY-169 (DESIGN screen.css, the phone row rule): Settings at 390 wide, and the last required method's row (its reason, and the two ways
// to add another). Titles end [red if: ...].
import { expect, test, type Page } from '@playwright/test';
import { base, PASSWORD, seed, stampStepUp } from './support.ts';

test.use({ viewport: { width: 390, height: 844 }, storageState: { cookies: [], origins: [] } });

/** The page does not scroll sideways, every button of the panel lies inside its card, and no button label wraps. */
async function fits(page: Page, where: string) {
  const card = page.locator('#second-step');
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${where}: page width`).toBeLessThanOrEqual(390);
  const box = (await card.boundingBox())!;
  const buttons = await card.getByRole('button').all();
  expect(buttons.length, `${where}: the panel has buttons`).toBeGreaterThan(0);
  for (const b of buttons) {
    const r = (await b.boundingBox())!;
    const label = `${where}: ${(await b.textContent())?.trim()}`;
    expect(r.x, label).toBeGreaterThanOrEqual(box.x);
    expect(r.x + r.width, label).toBeLessThanOrEqual(box.x + box.width);
    expect(r.height, `${label}, on one line`).toBeLessThan(44);
  }
}

for (const [label, state] of [['the set-up page', 'vilma'], ['the set-up page after a reset', 'rita']] as const)
  test.describe(label, () => {
    test.use({ storageState: `tests/e2e/.auth/${state}.json` });
    test(`at 390 wide, ${label} fits  [red if: it scrolls sideways or a button leaves the card]`, async ({ page }) => {
      await page.goto(`${base}/settings/second-step`, { waitUntil: 'networkidle' });
      await fits(page, label);
    });
  });

test('at 390 wide, the last required method shows its reason full width with both ways to add another under it and no Remove; Add authenticator app ends "Add the app"  [red if: the row scrolls sideways, squeezes the reason, offers Remove, or the dialog says it turns authentication on]', async ({ page }) => {
  const { db, server } = seed<{ db: string; server: unknown }>('db.json');
  const { sharedEntityId } = seed<{ sharedEntityId: string }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(server);
  const { must } = await import('../../../../tests/db/helpers/pg.ts');
  const { sessionWithHandle } = await import('../../../../tests/db/helpers/handle.ts');
  const email = `last-${Date.now()}@e2e.test`;
  const uid = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('Lena Lastmethod', '${email}', true) RETURNING id`, db).rows[0]![0]!;
  must(`INSERT INTO public.account (account_id, provider_id, user_id, password) VALUES ('${uid}', 'credential', '${uid}', 'x')`, db);
  must(`INSERT INTO public.passkey (name, public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('Passkey', 'k', '${uid}', '${email}', 0, 'singleDevice', false, 'internal')`, db);
  must(`UPDATE public."user" SET second_step_at = now() WHERE id = '${uid}'`, db);
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${sharedEntityId}', '${uid}', 'viewer')`, db);
  const s = sessionWithHandle(db, uid, { fresh: true });
  await page.context().addCookies([{ name: '__Host-poly_handle', value: s.handle, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }]);
  await page.route('**/api/auth/list-accounts', (r) => r.fulfill({ status: 200, json: [{ providerId: 'credential' }] }));
  await stampStepUp(email);
  await page.goto(`${base}/settings/second-step`, { waitUntil: 'networkidle' });
  const reason = page.getByText('Your only multi-factor authentication method, so it can’t be removed while you share an entity with others. Add another method first.');
  await expect(reason).toBeVisible();
  await expect(page.getByRole('button', { name: /remove/i })).toHaveCount(0);
  await fits(page, 'the last required method');
  const text = (await reason.boundingBox())!;
  expect(text.width, 'the reason is not squeezed').toBeGreaterThan(220);
  for (const name of ['Add passkey', 'Add authenticator app']) expect((await page.getByRole('button', { name, exact: true }).boundingBox())!.y, `${name} is under the reason`).toBeGreaterThanOrEqual(text.y + text.height);
  // The authenticator app for a user who already has a method (the service's two answers planted): its own title and last button.
  await page.route('**/api/auth/two-factor/enable', (r) => r.fulfill({ status: 200, json: { totpURI: 'otpauth://totp/Polycarpic:lena?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Polycarpic', backupCodes: [] } }));
  await page.getByRole('button', { name: 'Add authenticator app', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'Add an authenticator app' });
  await expect(dlg.getByText('A 6-digit code from an app on your phone, for when your passkey isn’t at hand.')).toBeVisible();
  await dlg.getByLabel('Your password, again').fill(PASSWORD);
  await dlg.getByRole('button', { name: 'Show the QR code' }).click();
  await expect(dlg.getByRole('button', { name: 'Add the app', exact: true })).toBeVisible();
  await expect(dlg.getByRole('button', { name: /Turn on/ })).toHaveCount(0);
});
