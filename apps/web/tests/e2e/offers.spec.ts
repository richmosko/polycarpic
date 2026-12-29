// POLY-174 (ruling process/cairn/reviews/POLY-174/ruling.md §R4, A2; strings: wording.md): offers on the running server, walked as the
// people who use them. An owner invites; a new person follows the link, signs up, sees the offer, accepts, sets up multi-factor
// authentication and is in. A seated member accepts a higher role. Then the returns after "Sign in again", and the signed-out page.
// No page signs in: the owner and the member start from the seed's sessions, and the one account the browser makes is the sign-up.
// The worker does not run here: arm() does at send time what it does (a token's hash on the row); the worker is pinned in tests/db.
// Titles end [red if: <mutation>].
import { createHash, randomBytes } from 'node:crypto';
import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { totp } from '../../../../tests/db/helpers/totp.ts';
import { base, enrolByAppToCodes, iconIn, PASSWORD, seed, slot, stampStepUp, watchUrls, test } from './support.ts';
import type { SeededOffers } from './offers-fixtures.ts';

test.describe.configure({ mode: 'serial' });

const OWNER = 'off-owner@e2e.test';
const MEMBER = 'off-member@e2e.test';
const NEWCOMER = 'off-newcomer@e2e.test';
const stateOf = (who: 'owner' | 'member') => `tests/e2e/.auth/off-${who}.json`;

async function su(sql: string): Promise<string[][]> {
  const { db, server } = seed<{ db: string; server: unknown }>('db.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(server);
  const { must } = await import('../../../../tests/db/helpers/pg.ts');
  return must(sql, db).rows as string[][];
}
const expireStepUp = (email: string) => su(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET recent_auth_at = now() - interval '1 hour' WHERE user_id = (SELECT id FROM public."user" WHERE email = '${email}'); COMMIT;`);
/** What the worker does at send time: the newest open invitation to `email` gets a token's hash. Returns the token. */
async function arm(email: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const hex = createHash('sha256').update(Buffer.from(token, 'base64url')).digest('hex');
  const rows = await su(`UPDATE public.invitation SET token_hash = decode('${hex}', 'hex') WHERE id = (SELECT id FROM public.invitation WHERE email = '${email}' AND revoked_at IS NULL AND accepted_at IS NULL ORDER BY created_at DESC LIMIT 1) RETURNING id`);
  expect(rows, `an open invitation to ${email}`).toHaveLength(1);
  return token;
}
const roleOf = async (email: string): Promise<string> => (await su(`SELECT m.role FROM public.membership m JOIN public."user" u ON u.id = m.user_id WHERE u.email = '${email}' AND m.entity_id = '${seed<SeededOffers>('offers.json').entity}'`))[0]?.[0] ?? '';

async function as(browser: Browser, who: 'owner' | 'member' | null): Promise<Page> {
  const context = await browser.newContext({ storageState: who ? stateOf(who) : { cookies: [], origins: [] } });
  return context.newPage();
}
const card = (page: Page, name: string): Locator => page.getByTestId('entity-card').filter({ has: page.getByText(name, { exact: true }) });
const memberRow = (c: Locator, name: string): Locator => c.getByTestId('member-row').filter({ has: c.page().getByText(name, { exact: true }) });
const inviteRow = (c: Locator, email: string): Locator => c.getByTestId('invitation-row').filter({ has: c.page().getByText(email, { exact: true }) });
const confirmDialog = (page: Page): Locator => page.getByRole('dialog', { name: /confirm it's you/i });
async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${base}${path}`);
  await page.waitForLoadState('networkidle');
}
/** Confirm it's you with the password and the app's next code (the seed's enrolment spent the current step). */
async function passCheck(dlg: Locator, who: 'owner' | 'member', button: string): Promise<void> {
  await dlg.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await dlg.getByLabel(/code from your authenticator app/i).fill(totp(seed<{ secret: string }>(`off-${who}-secrets.json`).secret, Date.now() + 30_000));
  await slot('/second-step/reauth');
  await dlg.getByRole('button', { name: button, exact: true }).click();
}

let ownerPage: Page;
test.beforeAll(async ({ browser }) => { ownerPage = await as(browser, 'owner'); });
test.afterAll(async () => { await ownerPage?.context().close(); });

test('the owner invites an address: Confirm it\'s you, the same sent line, and the row says Sent with Resend and Withdraw (criterion 1)  [red if: the send skips the check, or the row or the line is missing]', async () => {
  await expireStepUp(OWNER);
  await open(ownerPage, '/entities');
  const trust = card(ownerPage, 'Offer Trust');
  await trust.getByRole('button', { name: 'Invite member', exact: true }).click();
  const dlg = ownerPage.getByRole('dialog', { name: 'Invite a member to Offer Trust' });
  await dlg.getByLabel('Email', { exact: true }).fill(NEWCOMER);
  await dlg.getByRole('radio', { name: /^\s*Viewer/ }).check({ force: true });
  await slot('/second-step/reauth/begin');
  await dlg.getByRole('button', { name: 'Send invite', exact: true }).click();
  const check = confirmDialog(ownerPage);
  await expect(check).toContainText('Inviting a member to Offer Trust needs a fresh check.');
  expect(await su(`SELECT count(*) FROM public.invitation WHERE email = '${NEWCOMER}'`), 'nothing before the check').toEqual([['0']]);
  await passCheck(check, 'owner', 'Confirm and send');
  await expect(ownerPage.getByRole('dialog')).toHaveCount(0);
  await expect(ownerPage.getByRole('status').filter({ hasText: `Invitation sent to ${NEWCOMER}. It expires after 7 days.` })).toBeVisible();
  const row = inviteRow(trust, NEWCOMER);
  await expect(row).toContainText(/Sent .+ · expires .+/);
  for (const name of [/Resend/, /Withdraw/]) await expect(row.getByRole('button', { name })).toBeVisible();
});

test('a member\'s address answers Already a member, in the dialog, and sends nothing (criterion 1)  [red if: a member is sent an invitation, or the dialog closes]', async () => {
  await stampStepUp(OWNER);
  await open(ownerPage, '/entities');
  await card(ownerPage, 'Offer Trust').getByRole('button', { name: 'Invite member', exact: true }).click();
  const dlg = ownerPage.getByRole('dialog', { name: 'Invite a member to Offer Trust' });
  await dlg.getByLabel('Email', { exact: true }).fill(MEMBER);
  await dlg.getByRole('button', { name: 'Send invite', exact: true }).click();
  await expect(dlg.getByRole('alert')).toHaveText('Already a member. To offer another role, use Offer a role on their row.');
  expect(await su(`SELECT count(*) FROM public.invitation WHERE email = '${MEMBER}'`)).toEqual([['0']]);
  await dlg.getByRole('button', { name: 'Cancel' }).click();
});

test('a new person follows the link, creates an account, sees who invited them to what, accepts, sets up multi-factor authentication and is in; the owner is told (criteria 4, 5)  [red if: a step is missing, they are seated before set-up ends, or the token travels in a URL after the first load]', async ({ browser }) => {
  const token = await arm(NEWCOMER);
  const page = await as(browser, null);
  const urls = watchUrls(page);
  const dataBodies: string[] = [];
  page.on('response', async (r) => { if (r.url().includes('__data.json')) dataBodies.push(await r.text().catch(() => '')); });
  await open(page, `/invitation?token=${token}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('You’ve been invited to Polycarpic');
  await expect(page.getByText('Offer Trust'), 'signed out nothing is named').toHaveCount(0);
  await expect(page.getByText('Olga Owner')).toHaveCount(0);
  expect(page.url(), 'the token leaves the address bar').not.toContain(token);
  await page.getByRole('link', { name: 'Create an account', exact: true }).click();
  await page.waitForURL((u) => u.pathname === '/sign-up');
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('Your invitation is ready.')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Nia Newcomer');
  await page.getByLabel('Email', { exact: true }).fill(NEWCOMER);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await slot('/sign-up/email');
  await page.getByRole('button', { name: 'Create account' }).click();

  await page.waitForURL((u) => /^\/invitation\/[0-9a-f-]{36}$/.test(u.pathname));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Olga Owner invited you to Offer Trust');
  await expect(page.getByText('Joining asks you to set up multi-factor authentication next', { exact: false })).toBeVisible();
  expect(await roleOf(NEWCOMER), 'signing up seats nothing').toBe('');

  await page.getByRole('button', { name: 'Accept', exact: true }).click();
  const setUp = page.getByRole('dialog', { name: 'Set up multi-factor authentication' });
  await expect(setUp).toContainText('You accepted Olga Owner’s invitation.');
  expect(await roleOf(NEWCOMER), 'Accept without multi-factor authentication seats nothing yet').toBe('');
  await enrolByAppToCodes(page, NEWCOMER);
  await page.getByRole('dialog').getByLabel(/I have saved these codes/i).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Finish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click().catch(() => {});

  await page.waitForURL((u) => u.pathname === '/dashboard' && u.searchParams.get('joined') === '1');
  await expect(page.getByText('You’ve joined Offer Trust as a viewer.')).toBeVisible();
  expect(await roleOf(NEWCOMER)).toBe('viewer');
  const carried = urls.filter((u) => u.includes(token)).map((u) => new URL(u).pathname);
  expect(carried, 'the token is in the two page loads the person made, the link and Sign up\'s hold, and in no other request URL').toEqual(['/invitation', '/sign-up']);
  expect(dataBodies.join('\n')).not.toContain(token);
  await page.context().close();

  await open(ownerPage, '/entities');
  const trust = card(ownerPage, 'Offer Trust');
  await expect(memberRow(trust, 'Nia Newcomer')).toContainText('Viewer');
  await expect(inviteRow(trust, NEWCOMER)).toHaveCount(0);
  await ownerPage.getByTestId('sidebar').getByRole('button', { name: 'Olga Owner' }).click();
  await ownerPage.getByRole('menuitem', { name: 'Notifications' }).click();
  await expect(ownerPage.getByRole('dialog', { name: 'Notifications' })).toContainText('Nia Newcomer joined Offer Trust as a viewer.');
  // POLY-303: the inviting owner reads one line for the join, not the invitation's and the seat's both.
  await expect(ownerPage.getByRole('dialog', { name: 'Notifications' }).getByRole('listitem').filter({ hasText: 'Nia Newcomer joined Offer Trust as a viewer.' })).toHaveCount(1);
  await ownerPage.keyboard.press('Escape');
});

test('the owner offers a viewer the manager role; the viewer accepts from their own row, passes Confirm it\'s you, and is a manager (criteria 2, 5)  [red if: the role changes before the check, or the offer cannot be accepted from the row]', async ({ browser }) => {
  await stampStepUp(OWNER);
  await open(ownerPage, '/entities');
  const trust = card(ownerPage, 'Offer Trust');
  await ownerPage.getByRole('button', { name: 'Actions for Max Member', exact: true }).click();
  await ownerPage.getByRole('menuitem', { name: 'Offer a role' }).click();
  const dlg = ownerPage.getByRole('dialog', { name: 'Offer Max Member a role on Offer Trust' });
  await expect(dlg).toContainText('Max Member is a viewer now. Only roles above that are listed.');
  await expect(dlg.getByRole('radio')).toHaveCount(2);
  await dlg.getByRole('radio', { name: /^\s*Manager/ }).check({ force: true });
  await dlg.getByRole('button', { name: 'Send offer', exact: true }).click();
  await expect(ownerPage.getByRole('dialog')).toHaveCount(0);
  await expect(memberRow(trust, 'Max Member')).toContainText(/Offered manager · expires /);
  expect(await roleOf(MEMBER)).toBe('viewer');
  await arm(MEMBER);

  const page = await as(browser, 'member');
  await expireStepUp(MEMBER);
  await open(page, '/entities');
  const own = memberRow(card(page, 'Offer Trust'), 'You');
  await expect(own).toContainText('Offered manager by Olga Owner');
  // POLY-177 (row 177-3): at 390 the offer line sits under the name at the row's width, two lines at most (the narrow column was five).
  await page.setViewportSize({ width: 390, height: 844 });
  const line = own.locator('span.text-muted-foreground', { hasText: 'Offered manager by' });
  const [lb, nb, rb, lh] = await Promise.all([line.boundingBox(), own.getByText('You', { exact: true }).boundingBox(), own.boundingBox(), line.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight))]);
  expect(Math.abs(lb!.x - nb!.x), 'the line starts where the name starts').toBeLessThanOrEqual(1);
  expect(lb!.height, `at most two lines of ${lh}px`).toBeLessThanOrEqual(2 * lh + 1);
  expect(lb!.width, 'the line takes the row, not the name column beside the badge').toBeGreaterThanOrEqual(rb!.width * 0.6);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(own.getByRole('link', { name: 'View offer', exact: true })).toBeVisible();
  await slot('/second-step/reauth/begin');
  await own.getByRole('link', { name: 'Accept', exact: true }).click();
  const check = confirmDialog(page);
  await expect(check).toContainText('Accepting the manager role on Offer Trust needs a fresh check.');
  expect(await roleOf(MEMBER), 'nothing applies before the check').toBe('viewer');
  await passCheck(check, 'member', 'Confirm and accept');
  await page.waitForURL((u) => u.pathname === '/dashboard' && u.searchParams.get('joined') === '1');
  await expect(page.getByText('You’re now a manager of Offer Trust.', { exact: false })).toBeVisible();
  expect(await roleOf(MEMBER)).toBe('manager');

  // a dead link, signed in: the one text, and the token goes to the server in a request body only (O3)
  const urls = watchUrls(page);
  const dead = randomBytes(32).toString('base64url');
  // the page strips the token with replaceState; Playwright's networkidle did not come back after it, so the heading is what is waited for
  await page.goto(`${base}/invitation?token=${dead}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This invitation link doesn’t work');
  await expect(page.getByText(`You’re signed in as ${MEMBER}.`, { exact: false })).toBeVisible();
  expect(urls.filter((u) => u.includes(dead)).map((u) => new URL(u).pathname)).toEqual(['/invitation']);
  await page.context().close();
});

// ---- the held press (seceng's condition on item 3): asserted on the network ----------------------------------------------------------
/** Every Accept or Decline request this page sends from now on, as "accept" or "decline". */
function watchPresses(page: Page): string[] {
  const out: string[] = [];
  page.on('request', (r) => { const m = /\/api\/v1\/me\/offers\/[^/]+\/(accept|decline)$/.exec(new URL(r.url()).pathname); if (m && r.method() === 'POST') out.push(m[1]!); });
  return out;
}
const settle = async (page: Page) => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(500); };

test('held press: opening /invitation/<id> directly, reloading it and coming back to it send nothing until a button is pressed; a carried Decline sends nothing until confirmed; an owner offer is never accepted on arrival  [red if: a link, a reload or back and forward presses a button, or a row\'s Accept fires on an owner offer]', async ({ browser }) => {
  // Max is a manager since the case above: the owner role is the one left to offer
  await stampStepUp(OWNER);
  await open(ownerPage, '/entities');
  await ownerPage.getByRole('button', { name: 'Actions for Max Member', exact: true }).click();
  await ownerPage.getByRole('menuitem', { name: 'Offer owner role' }).click();
  const send = ownerPage.getByRole('dialog', { name: 'Offer Max Member the owner role on Offer Trust' });
  await expect(send).toContainText('If they accept, you’ll share ownership.');
  await send.getByRole('button', { name: 'Send offer', exact: true }).click();
  await expect(ownerPage.getByRole('dialog')).toHaveCount(0);
  await arm(MEMBER);

  const page = await as(browser, 'member');
  await stampStepUp(MEMBER); // a fresh check, so an Accept that did fire would apply and not stop at Confirm it's you
  const presses = watchPresses(page);
  await open(page, '/entities');
  const own = () => memberRow(card(page, 'Offer Trust'), 'You');
  // the row's Accept on an owner offer only opens the page
  await own().getByRole('link', { name: 'Accept', exact: true }).click();
  await page.waitForURL((u) => /^\/invitation\/[0-9a-f-]{36}$/.test(u.pathname));
  await settle(page);
  const at = page.url();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Olga Owner offered you the owner role on Offer Trust');
  expect(presses, 'a carried Accept on an owner offer').toEqual([]);
  await page.reload();
  await settle(page);
  await page.goto(`${base}/dashboard`);
  await settle(page);
  await page.goBack();
  await settle(page);
  await page.goto(at);
  await settle(page);
  expect(presses, 'a direct open, a reload and back').toEqual([]);

  // the row's Decline opens the confirmation and sends nothing until it is pressed
  await open(page, '/entities');
  await own().getByRole('link', { name: 'Decline', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Decline the owner role on Offer Trust?' });
  await expect(confirm).toBeVisible();
  await settle(page);
  expect(presses, 'a carried Decline').toEqual([]);
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await page.reload();
  await settle(page);
  await expect(page.getByRole('dialog'), 'a reload carries nothing').toHaveCount(0);
  expect(presses).toEqual([]);
  await page.getByRole('button', { name: 'Decline', exact: true }).click();
  await confirm.getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('You declined');
  expect(presses).toEqual(['decline']);
  expect(await roleOf(MEMBER)).toBe('manager');
  await page.context().close();
});

test('signed out, a live link and a garbled one draw the same page, never stored, with no referrer (criterion 4, SC C6.1)  [red if: the signed-out page differs by token, or a header is missing]', async ({ browser }) => {
  const live = await (async () => {
    await stampStepUp(OWNER);
    await open(ownerPage, '/entities');
    const made = await ownerPage.request.post(`${base}/api/v1/entities/${seed<SeededOffers>('offers.json').entity}/invitations`, { data: { email: 'off-nobody@e2e.test', role: 'viewer' }, headers: { origin: new URL(base).origin } });
    expect(made.status(), await made.text()).toBe(201);
    return arm('off-nobody@e2e.test');
  })();
  const seen: string[] = [];
  for (const token of [live, 'garbled', 'A'.repeat(43)]) {
    const page = await as(browser, null);
    const res = await page.goto(`${base}/invitation?token=${token}`);
    await page.waitForLoadState('networkidle');
    expect([res!.status(), res!.headers()['referrer-policy'], res!.headers()['cache-control']]).toEqual([200, 'no-referrer', 'no-store']);
    expect(await res!.text(), 'the token is not in the HTML').not.toContain(token);
    seen.push((await page.locator('body').innerText()).trim());
    await page.context().close();
  }
  expect(new Set(seen).size, seen.join('\n---\n')).toBe(1);
});

test('on a two-owner entity Invite member and Offer a role are unavailable with their reasons (criterion 9)  [red if: either is a live control]', async ({ browser }) => {
  const context = await browser.newContext({ storageState: 'tests/e2e/.auth/ent-mona.json' });
  const page = await context.newPage();
  await open(page, '/entities');
  const button = card(page, 'The Moskos').getByRole('button', { name: 'Invite member', exact: true });
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await expect(button).toHaveAccessibleDescription('With two owners, invitations need co-owner approval, which isn’t available yet.');
  await button.click({ force: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Actions for Kai Mosko', exact: true }).first().click(); // .first(): Zulu Crowd repeats Kai
  const offer = page.getByRole('menuitem', { name: /Offer a role|Offer the .* role/ });
  await expect(offer).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menu')).toContainText('With two owners, offers need co-owner approval, which isn’t available yet.');
  await context.close();
});

// ---- the return after "Sign in again" (SC C5, ruling A2): the tab's item is planted, as the provider sign-in would leave it --------
/** Plants the item in this tab, then lands on the dashboard as a sign-in does. */
async function comeBack(page: Page, item: Record<string, unknown>): Promise<string[]> {
  await open(page, '/dashboard');
  const writes: string[] = [];
  page.on('response', (r) => { const q = r.request(); if (q.method() !== 'GET' && new URL(r.url()).pathname.startsWith('/api/v1/') && !r.url().endsWith('/me/notices/read')) writes.push(`${q.method()} ${r.status()}`); });
  await page.evaluate((v) => sessionStorage.setItem('poly-reauth-return', JSON.stringify(v)), item);
  await open(page, '/dashboard');
  return writes;
}
const keptItem = (page: Page) => page.evaluate(() => sessionStorage.getItem('poly-reauth-return'));

test('A2: back from a send, the owner lands on Entities with one line, no dialog and nothing sent; the line names nobody (criterion 10)  [red if: a dialog reopens, something is re-sent, or the line carries an address, role or name]', async () => {
  const { users } = seed<SeededOffers>('offers.json');
  const writes = await comeBack(ownerPage, { key: 'entities', user: users.owner, at: Date.now() });
  await ownerPage.waitForURL((u) => u.pathname === '/entities');
  await expect(ownerPage.getByRole('status').filter({ hasText: 'signed in again' })).toHaveText('You’re signed in again. Nothing has been sent yet.');
  expect(await iconIn(ownerPage.getByRole('status').filter({ hasText: 'signed in again' })), 'a line that says nothing was done carries info, not the success check').toBe('info');
  await expect(ownerPage.getByRole('dialog')).toHaveCount(0);
  expect(writes).toEqual([]);
  expect(await keptItem(ownerPage), 'used once').toBeNull();
});

test('SC C5.3, R8.14: back from a Lower, the confirmation reopens with its note and applies nothing; the press asks Confirm it\'s you (criterion 10)  [red if: the return applies the change, or the press skips the check]', async () => {
  const { entity, users } = seed<SeededOffers>('offers.json');
  await expireStepUp(OWNER);
  const writes = await comeBack(ownerPage, { key: 'entities', action: 'lower', entity, member: users.keep, role: 'viewer', user: users.owner, at: Date.now() });
  await ownerPage.waitForURL((u) => u.pathname === '/entities');
  const dlg = ownerPage.getByRole('dialog', { name: 'Lower Kim Keep to viewer?' });
  // The writes come first: a return that applies the change sends it as the page mounts, and that is what this line names.
  await ownerPage.waitForLoadState('networkidle');
  expect(writes, 'nothing is sent on arrival').toEqual([]);
  await expect(dlg).toContainText('signed in again');
  await slot('/second-step/reauth/begin');
  await dlg.getByRole('button', { name: 'Lower to viewer', exact: true }).click();
  await expect(confirmDialog(ownerPage)).toBeVisible();
  expect(writes).toEqual(['PATCH 403']);
  await confirmDialog(ownerPage).getByRole('button', { name: 'Cancel' }).click();
  expect(await roleOf('off-keep@e2e.test')).toBe('manager');
});

test('R8.14: an unknown key, a path, a non-uuid, an item over 10 minutes old and another account\'s item go nowhere, and are cleared (criterion 10)  [red if: one of them navigates, or the item stays]', async () => {
  const { users } = seed<SeededOffers>('offers.json');
  const mine = { user: users.owner, at: Date.now() };
  for (const [what, item] of [
    ['unknown key', { key: 'settings', ...mine }],
    ['a path', { key: '/entities', ...mine }],
    ['a non-uuid', { key: 'invitation', action: 'accept', invitation: '../entities', ...mine }],
    ['too old', { key: 'entities', user: users.owner, at: Date.now() - 11 * 60_000 }],
    ['another account', { key: 'entities', user: users.member, at: Date.now() }],
  ] as const) {
    await comeBack(ownerPage, item);
    await ownerPage.waitForTimeout(500);
    expect(new URL(ownerPage.url()).pathname, what).toBe('/dashboard');
    expect(await keptItem(ownerPage), `${what}: cleared`).toBeNull();
  }
});
