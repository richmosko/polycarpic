// POLY-129 Part 1 (ruling process/cairn/reviews/POLY-129/ruling.md §R4, §R5; strings: part1-wording.md; states:
// docs/DESIGN/styled-screens/entities-access.html): the Entities screen, the create dialog, the row menu and the top-bar switcher on the
// running server. Titles end [red if: <mutation>].
//
// Hooks the build provides (DESIGN draws no test ids): each entity card is data-testid="entity-card" and holds the entity's name; each
// member row in it is data-testid="member-row". Everything else is found by role, label and the drawn text.
import { expect, request as playwrightRequest, type Locator, type Page } from '@playwright/test';
import { totp } from '../../../../tests/db/helpers/totp.ts';
import { base, enrolByAppToCodes, iconIn, PASSWORD, seed, slot, stampStepUp, test } from './support.ts';
import type { SeededEntities } from './entities-fixtures.ts';

const OWNER_EMAIL = 'ent-mona@e2e.test';
/** The owner's step-up stamp is put an hour back (S13), so the next lower or remove must pass Confirm it's you. */
async function expireStepUp(email: string): Promise<void> {
  const { db, server } = seed<{ db: string; server: unknown }>('db.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(server);
  const { must } = await import('../../../../tests/db/helpers/pg.ts');
  must(`BEGIN; SET LOCAL session_replication_role = replica; UPDATE public.session SET recent_auth_at = now() - interval '1 hour' WHERE user_id = (SELECT id FROM public."user" WHERE email = '${email}'); COMMIT;`, db);
}
/** The answers to the page's lower and remove requests. */
function watchMemberWrites(page: Page): string[] {
  const out: string[] = [];
  page.on('response', (r) => { const q = r.request(); if (q.method() !== 'GET' && /^\/api\/v1\/entities\/[^/]+\/members\//.test(new URL(r.url()).pathname)) out.push(`${q.method()} ${r.status()}`); });
  return out;
}

/** Every seeded address but the signed-in user's own, read from the database: none may reach a page that names other members. */
async function otherAddresses(own: string): Promise<string[]> {
  const { db, server } = seed<{ db: string; server: unknown }>('db.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(server);
  const { must } = await import('../../../../tests/db/helpers/pg.ts');
  const out = must(`SELECT email FROM public."user" WHERE email <> '${own}'`, db).rows.map((r) => r[0]!);
  expect(out.length, 'the fixture seeds other users').toBeGreaterThan(2);
  return out;
}

const state = (who: string) => ({ storageState: `tests/e2e/.auth/ent-${who}.json` });
const MULTI_REASON = 'With two owners, changes to an owner need co-owner approval, which isn’t available yet.';
const OLD_VIEWER_NOTE = 'Owners and managers see the full members list.';
// POLY-174 (wording.md §1): "Invite someone, or" is back now that Invite member exists.
const ONLY_YOU = 'Only you. Invite someone, or create a Person, Trust, Business, Household or Holding to share.';

/** The card whose entity has exactly this name. */
const card = (page: Page, name: string): Locator => page.getByTestId('entity-card').filter({ has: page.getByText(name, { exact: true }) });
const memberRow = (c: Locator, name: string): Locator => c.getByTestId('member-row').filter({ has: c.page().getByText(name, { exact: true }) });
const actions = (page: Page, name: string): Locator => page.getByRole('button', { name: `Actions for ${name}`, exact: true }).first(); // .first(): Zulu Crowd lists last and repeats some members
const switcher = (page: Page): Locator => page.getByTestId('top-row').locator('button[aria-haspopup="menu"]').first();
async function open(page: Page): Promise<void> {
  await page.goto(`${base}/entities`);
  await page.waitForLoadState('networkidle');
}
/** Someone who owns nothing is offered no invitation and no offer control. */
async function expectNoPart2(scope: Locator, where: string): Promise<void> {
  await expect(scope.getByRole('button', { name: /invite|offer/i }), where).toHaveCount(0);
  await expect(scope.getByRole('link', { name: /invite|offer/i }), where).toHaveCount(0);
  await expect(scope.getByRole('menuitem', { name: /invite|offer/i }), where).toHaveCount(0);
}
const apiList = async (page: Page): Promise<{ id: string; name: string; type: string; ownPerson: boolean }[]> => {
  const r = await page.request.get(`${base}/api/v1/entities`);
  expect(r.status()).toBe(200);
  return r.json();
};
async function createInDialog(page: Page, name: string, type: string): Promise<Locator> {
  await page.getByRole('button', { name: 'New entity', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'New entity' });
  await expect(dlg).toBeVisible();
  await dlg.getByLabel('Name', { exact: true }).fill(name);
  await dlg.getByRole('radio', { name: new RegExp(`^\\s*${type}\\b`) }).click();
  await dlg.getByRole('button', { name: 'Create entity', exact: true }).click();
  return dlg;
}

test.describe('the owner', () => {
  test.use(state('mona'));

  // POLY-174: was "no invitation or offer control" (Part 1). The owner now has Invite member on a card they own; a viewer still has none.
  test('a card per membership, every member with name, role and Founder; Invite member on an owned card (criterion 2)  [red if: a card or a member is missing, Founder is wrong, or the owner has no Invite member]', async ({ page }) => {
    await open(page);
    for (const name of ['Mona Owner (Person)', 'Family Trust', 'The Moskos', 'Ledger Trust']) await expect(card(page, name), name).toHaveCount(1);
    await expect(page.getByTestId('entity-card').first(), 'the own Person is first').toContainText('Mona Owner (Person)');
    const trust = card(page, 'Family Trust');
    await expect(trust.getByTestId('member-row')).toHaveCount(3);
    await expect(memberRow(trust, 'You')).toContainText('Owner');
    await expect(memberRow(trust, 'You')).toContainText('Founder');
    await expect(memberRow(trust, 'Jo Lee')).toContainText('Manager');
    await expect(memberRow(trust, 'Alex Rivera')).toContainText('Viewer');
    await expect(memberRow(trust, 'Jo Lee')).not.toContainText('Founder');
    await expect(trust.getByRole('button', { name: 'Invite member', exact: true })).toBeVisible();
    await expect(page.locator('main'), 'no address is shown').not.toContainText('@e2e.test');
  });

  // POLY-174: the menu gains the offer of a higher role; it lowers and removes as before.
  test('the row menu lists the offer, then only roles below the member, and none on your own row (criterion 3)  [red if: your own row has a menu, or a menu lowers to a role that is not below]', async ({ page }) => {
    await open(page);
    await expect(memberRow(card(page, 'Family Trust'), 'You').getByRole('button')).toHaveCount(0);
    await actions(page, 'Jo Lee').click();
    await expect(page.getByRole('menuitem')).toHaveText(['Offer owner role', 'Lower to viewer', 'Remove from Family Trust']);
    await page.keyboard.press('Escape');
    await actions(page, 'Alex Rivera').click();
    await expect(page.getByRole('menuitem')).toHaveText(['Offer a role', 'Remove from Family Trust']);
  });

  test('on a two-owner entity the other owner\'s actions are unavailable with the reason; the viewer row stays available (criterion 4)  [red if: the owner actions are live or unexplained, or the viewer row is disabled too]', async ({ page }) => {
    await open(page);
    await actions(page, 'Sam Mosko').click();
    const items = page.getByRole('menuitem');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('Lower to manager');
    await expect(items.nth(1)).toContainText('Remove from The Moskos');
    for (const i of [0, 1]) {
      await expect(items.nth(i)).toHaveAttribute('aria-disabled', 'true');
      await expect(items.nth(i)).toHaveAccessibleDescription(MULTI_REASON);
    }
    await expect(page.getByRole('menu')).toContainText(MULTI_REASON);
    await items.nth(1).click({ force: true });
    await expect(page.getByRole('dialog'), 'an unavailable action opens no confirmation').toHaveCount(0);
    await page.keyboard.press('Escape');
    await actions(page, 'Kai Mosko').click();
    // POLY-174: on two owners the offer is unavailable too (offers.spec pins its reason); Remove stays available.
    await expect(page.getByRole('menuitem')).toHaveText(['Offer a role', 'Remove from The Moskos']);
    await expect(page.getByRole('menuitem', { name: 'Offer a role' })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('menuitem', { name: 'Remove from The Moskos' })).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('lower: the drawn confirmation; Cancel changes nothing, confirming lowers the member (criterion 3)  [red if: the change applies without the confirmation or after Cancel, or the text is not the Part 1 text]', async ({ page }) => {
    const writes: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && new URL(r.url()).pathname.startsWith('/api/v1/')) writes.push(r.method()); });
    await stampStepUp(OWNER_EMAIL); // a check passed in the last 5 minutes, so Confirm it's you is skipped (S13)
    await open(page);
    const row = memberRow(card(page, 'Ledger Trust'), 'Lee Lower');
    await expect(row).toContainText('Manager');
    const ask = async () => {
      await actions(page, 'Lee Lower').click();
      await page.getByRole('menuitem', { name: 'Lower to viewer' }).click();
      const dlg = page.getByRole('dialog', { name: 'Lower Lee Lower to viewer?' });
      await expect(dlg).toBeVisible();
      return dlg;
    };
    const first = await ask();
    await expect(first).toContainText('Lee Lower will no longer be able to record or edit transactions on Ledger Trust. They keep read access.');
    await expect(first).toContainText('This applies at once.');
    await expect(first).toContainText('Any open offer to them on Ledger Trust is withdrawn.'); // POLY-174 wording.md §1: was no mention of offers
    await first.getByRole('button', { name: 'Cancel' }).click();
    await expect(first).toBeHidden();
    expect(writes).toEqual([]);
    await expect(row).toContainText('Manager');
    await (await ask()).getByRole('button', { name: 'Lower to viewer', exact: true }).click();
    await expect(row).toContainText('Viewer');
    await expect(page.getByRole('status').filter({ hasText: 'Lee Lower is now a viewer of Ledger Trust.' })).toBeVisible();
    expect(await iconIn(page.getByRole('status').filter({ hasText: 'Lee Lower is now a viewer of Ledger Trust.' })), 'a real success keeps the check').toBe('check');
    await expect(page.getByRole('dialog'), 'with a fresh check no Confirm it\'s you opens').toHaveCount(0);
    expect(writes).toEqual(['PATCH']);
    await page.reload();
    await expect(memberRow(card(page, 'Ledger Trust'), 'Lee Lower')).toContainText('Viewer');
  });

  test('remove past the 5 minutes: the drawn confirmation, then Confirm it\'s you; Cancel there keeps the member, passing it removes them (criterion 3, S13)  [red if: the member goes without the check, Cancel removes them, or a text is not the drawn one]', async ({ page }) => {
    await expireStepUp(OWNER_EMAIL);
    const answers = watchMemberWrites(page);
    await open(page);
    const row = memberRow(card(page, 'Ledger Trust'), 'Remy Remove');
    /** From the row menu to Confirm it's you. Opening it sends the service's `begin`, which is limited. */
    const toCheck = async () => {
      await actions(page, 'Remy Remove').click();
      await page.getByRole('menuitem', { name: 'Remove from Ledger Trust' }).click();
      const dlg = page.getByRole('dialog', { name: 'Remove Remy Remove from Ledger Trust?' });
      await expect(dlg).toContainText('Remy Remove loses access to Ledger Trust at once. Their own entities are not affected.');
      await expect(dlg).toContainText('Any open offer to them on Ledger Trust is withdrawn.');
      await slot('/second-step/reauth/begin');
      await dlg.getByRole('button', { name: 'Remove', exact: true }).click();
      const check = page.getByRole('dialog', { name: /confirm it's you/i });
      await expect(check).toBeVisible();
      // matched without the apostrophe of the second sentence, whose form differs between the wording file and the screens
      await expect(check).toContainText('Removing Remy Remove from Ledger Trust needs a fresh check.');
      await expect(check).toContainText(/You won.t be asked again for 5 minutes\./);
      return check;
    };
    const first = await toCheck();
    await first.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(row).toHaveCount(1);
    await expect(page.getByRole('status').filter({ hasText: 'was removed' })).toHaveCount(0);
    await expect(actions(page, 'Remy Remove'), 'focus returns to the row\'s menu button').toBeFocused();
    expect(answers, 'only the refused request was sent').toEqual(['DELETE 403']);
    await page.reload();
    await expect(row, 'still a member').toHaveCount(1);

    const check = await toCheck();
    await check.getByLabel('Password', { exact: true }).fill(PASSWORD);
    // the seed's enrolment spent the current step (A3.4), so the re-check uses the next one
    await check.getByLabel(/code from your authenticator app/i).fill(totp(seed<{ secret: string }>('ent-mona-secrets.json').secret, Date.now() + 30_000));
    await slot('/second-step/reauth');
    await check.getByRole('button', { name: 'Confirm and remove', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(row).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Remy Remove was removed from Ledger Trust.' })).toBeVisible();
    expect(await iconIn(page.getByRole('status').filter({ hasText: 'Remy Remove was removed from Ledger Trust.' })), 'a real success keeps the check').toBe('check');
    expect(answers).toEqual(['DELETE 403', 'DELETE 403', 'DELETE 200']); // POLY-174 R3: was 204
    await page.reload();
    await expect(memberRow(card(page, 'Ledger Trust'), 'Remy Remove')).toHaveCount(0);
  });

  test('create: the five types, then a Business and a Person appear as cards and in the switcher (criteria 1, 6)  [red if: a type is missing, the page is not refreshed, or the switcher keeps the old list]', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'New entity', exact: true }).click();
    const dlg = page.getByRole('dialog', { name: 'New entity' });
    // POLY-177 (was: only the first sentence, and "You can share it" absent): the exact two-sentence line.
    await expect(dlg.getByText('Each entity keeps its own books. You can share it with others once it exists.', { exact: true })).toHaveCount(1);
    await expect(dlg.getByRole('radiogroup', { name: 'Type' }).getByRole('radio')).toHaveText([/^\s*Person/, /^\s*Trust/, /^\s*Business/, /^\s*Household/, /^\s*Holding/]);
    // It opens with no type chosen (part1-wording.md): no classification yet, and Create is unavailable with its reason.
    await expect(dlg.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(dlg.getByLabel('Tax classification')).toHaveCount(0);
    const submit = dlg.getByRole('button', { name: 'Create entity', exact: true });
    await expect(submit).toHaveAttribute('aria-disabled', 'true');
    await expect(submit).toHaveAccessibleDescription('Choose a type.');
    await dlg.getByRole('radio', { name: /^\s*Trust\b/ }).click();
    await expect(dlg.getByLabel('Tax classification').locator('option')).toHaveText(['Trust, non-grantor', 'Trust, grantor']);
    await expect(submit).not.toHaveAttribute('aria-disabled', 'true');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    for (const [name, type] of [['E2E Books', 'Business'], ['Grandma Ada', 'Person']] as const) {
      await expect(await createInDialog(page, name, type)).toBeHidden();
      await expect(card(page, name), name).toHaveCount(1);
      await expect(card(page, name)).toContainText(type);
      await expect(memberRow(card(page, name), 'You')).toContainText('Founder');
    }
    const listed = await apiList(page);
    expect(listed.filter((e) => e.ownPerson).map((e) => e.name), 'the sign-up Person stays the only own Person').toEqual(['Mona Owner']);
    expect(listed.find((e) => e.name === 'Grandma Ada')?.type).toBe('person');
    await expect(card(page, 'Grandma Ada'), 'a created Person keeps its plain name').not.toContainText('(Person)');
    await switcher(page).click();
    for (const name of ['E2E Books', 'Grandma Ada']) await expect(page.getByRole('menuitemradio', { name }), name).toHaveCount(1);
    await expect(page.getByRole('menuitemradio', { name: /\(Person\)/ }), 'only the own Person is marked').toHaveText([/Mona Owner \(Person\)/]);
  });

  test('a name the user already has shows the drawn text and keeps the dialog (criterion 1)  [red if: the 409 closes the dialog, shows another text or creates a second entity]', async ({ page }) => {
    await open(page);
    const before = (await apiList(page)).filter((e) => e.name === 'Family Trust').length;
    const dlg = await createInDialog(page, 'Family Trust', 'Trust');
    await expect(dlg).toContainText('You already have an entity named Family Trust. Choose another name.');
    await expect(dlg).toBeVisible();
    await expect(dlg.getByLabel('Name', { exact: true })).toHaveValue('Family Trust');
    expect((await apiList(page)).filter((e) => e.name === 'Family Trust')).toHaveLength(before);
  });

  test('the switcher lists every entity, ends with Manage entities, and opens the chosen entity\'s dashboard (criterion 6)  [red if: an entity is missing, Manage entities is not last, or choosing goes nowhere]', async ({ page }) => {
    const { familyTrust } = seed<SeededEntities>('entities.json');
    await page.goto(`${base}/dashboard`);
    await page.waitForLoadState('networkidle');
    const names = (await apiList(page)).map((e) => e.name);
    await switcher(page).click();
    const menu = page.getByRole('menu');
    for (const name of names) await expect(menu.getByRole('menuitemradio', { name }), name).toHaveCount(1);
    await expect(menu.getByRole('menuitemradio')).toHaveCount(names.length);
    await expect(menu.locator('[role^="menuitem"], a').last()).toHaveText('Manage entities');
    await menu.getByText('Family Trust', { exact: true }).click();
    await page.waitForURL((u) => u.pathname === '/dashboard' && u.searchParams.get('entity') === familyTrust);
    await expect(switcher(page)).toContainText('Family Trust');
    await switcher(page).click();
    await page.getByRole('menu').getByText('Manage entities', { exact: true }).click();
    await page.waitForURL((u) => u.pathname === '/entities');
  });

  test('the running server: a cross-origin form post is refused 403 and creates nothing; same-origin JSON creates (criterion 8, C-06)  [red if: a forged form reaches the create on the built server]', async ({ page }) => {
    await open(page);
    const forged = await page.request.post(`${base}/api/v1/entities`, { headers: { origin: 'https://evil.example' }, form: { name: 'Forged By Form', type: 'trust', taxClassification: 'trust_grantor' } });
    expect(forged.status()).toBe(403);
    const plain = await page.request.post(`${base}/api/v1/entities`, { headers: { origin: base, 'content-type': 'text/plain' }, data: JSON.stringify({ name: 'Forged As Text', type: 'trust', taxClassification: 'trust_grantor' }) });
    expect(plain.status()).toBe(415);
    expect((await apiList(page)).map((e) => e.name).filter((n) => n.startsWith('Forged'))).toEqual([]);
    const ok = await page.request.post(`${base}/api/v1/entities`, { headers: { origin: base }, data: { name: 'Sent As Json', type: 'trust', taxClassification: 'trust_grantor' } });
    expect(ok.status(), await ok.text()).toBe(201);
  });
});

test.describe('signed out', () => {
  test('the running server answers /api/v1/entities 401 as JSON, never a redirect (criterion 8)  [red if: the built server redirects the API to sign-in]', async () => {
    const api = await playwrightRequest.newContext({ storageState: { cookies: [], origins: [] } });
    try {
      const r = await api.get(`${base}/api/v1/entities`, { maxRedirects: 0 });
      expect(r.status()).toBe(401);
      expect(await r.json()).toEqual({ code: 'unauthenticated' });
      expect(r.headers()['cache-control']).toContain('no-store');
    } finally { await api.dispose(); }
  });
});

test.describe('a manager', () => {
  test.use(state('jolee'));
  test('sees every member of the entity and no row menu (criterion 3)  [red if: a manager gets a menu, or sees only their own row]', async ({ page }) => {
    await open(page);
    const trust = card(page, 'Family Trust');
    await expect(trust.getByTestId('member-row')).toHaveCount(3);
    await expect(memberRow(trust, 'You')).toContainText('Manager');
    await expect(memberRow(trust, 'Mona Owner')).toContainText('Founder');
    await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(0);
    await expect(trust).not.toContainText(OLD_VIEWER_NOTE);
  });
});

test.describe('a viewer', () => {
  test.use(state('alexr'));
  test('POLY-198: sees every seated member with name and role, no viewer note, no row menu, and nothing else about them in the page\'s data  [red if: the viewer is filtered to their own row, gets a menu, or an address reaches the page]', async ({ page }) => {
    await open(page);
    const trust = card(page, 'Family Trust');
    await expect(trust.getByTestId('member-row')).toHaveCount(3);
    await expect(memberRow(trust, 'You')).toContainText('Viewer');
    await expect(memberRow(trust, 'Mona Owner')).toContainText('Owner');
    await expect(memberRow(trust, 'Mona Owner')).toContainText('Founder');
    await expect(memberRow(trust, 'Jo Lee')).toContainText('Manager');
    await expect(trust).not.toContainText(OLD_VIEWER_NOTE);
    await expect(page.getByRole('button', { name: /^Actions for / })).toHaveCount(0);
    // POLY-174: scoped to the card they only view. On their own Person they are the owner and Invite member is right.
    await expectNoPart2(trust, 'viewer');
    await expect(card(page, 'Alex Rivera (Person)').getByRole('button', { name: 'Invite member', exact: true })).toBeVisible();
    const data = await (await page.request.get(`${base}/entities/__data.json`)).text();
    for (const other of ['Mona Owner', 'Jo Lee']) expect(data, other).toContain(other);
    for (const a of await otherAddresses('ent-alexr@e2e.test')) expect(data.toLowerCase(), 'no address of another member').not.toContain(a.toLowerCase());
  });
});

// POLY-133 (ruling R11): the entity selector keeps the chosen entity across screens, draws the avatar cluster, and never names a hostile
// ?entity=. Hooks the build provides (the ruling draws none): data-testid="entity-cluster" inside the trigger, one data-testid="cluster-avatar"
// per circle, and data-testid="cluster-more" for the "+N" chip. This block sits before the Nora block below: that one creates her second entity.
const cluster = (page: Page): Locator => switcher(page).getByTestId('entity-cluster');
const sidebarLink = (page: Page, label: string): Locator => page.getByTestId('sidebar').getByRole('link', { name: label, exact: true });
const FOREIGN_ID = '99999999-9999-4999-8999-999999999999';

for (const mode of ['light', 'dark'] as const) {
  test.describe(`the selector, ${mode}`, () => {
    test.use(state('mona'));
    test.beforeEach(async ({ context }) => {
      if (mode === 'dark') await context.addCookies([{ name: 'poly-theme', value: 'dark', url: base }]);
    });

    test('a switch on /transactions stays on /transactions; the sidebar, a reload and "/" keep the chosen entity (criteria 2, 3)  [red if: the switch lands on the dashboard, a link drops ?entity=, or "/" ignores the last-viewed entity]', async ({ page }) => {
      const { familyTrust } = seed<SeededEntities>('entities.json');
      await page.goto(`${base}/transactions`);
      await page.waitForLoadState('networkidle');
      await switcher(page).click();
      await page.getByRole('menu').getByRole('menuitemradio', { name: 'Family Trust' }).click();
      await page.waitForURL((u) => u.pathname === '/transactions' && u.searchParams.get('entity') === familyTrust);
      await expect(switcher(page)).toContainText('Family Trust');
      await sidebarLink(page, 'Tax').click();
      await page.waitForURL((u) => u.pathname === '/tax' && u.searchParams.get('entity') === familyTrust);
      await expect(switcher(page)).toContainText('Family Trust');
      await page.reload();
      await expect(switcher(page)).toContainText('Family Trust');
      await page.goto(`${base}/`);
      await page.waitForURL((u) => u.pathname === '/dashboard' && u.searchParams.get('entity') === familyTrust);
      await expect(switcher(page)).toContainText('Family Trust');
    });

    test('the owner of a 4-member entity sees 3 circles and a "+1" chip; the own Person shows one circle (criterion 4)  [red if: the count is capped, a fourth circle is drawn, or a one-member entity shows a chip]', async ({ page }) => {
      const { crowdTrust } = seed<SeededEntities>('entities.json');
      await page.goto(`${base}/dashboard?entity=${crowdTrust}`);
      await page.waitForLoadState('networkidle');
      await expect(switcher(page)).toContainText('Zulu Crowd');
      await expect(cluster(page).getByTestId('cluster-avatar')).toHaveCount(3);
      await expect(cluster(page).getByTestId('cluster-more')).toHaveText('+1');
      // Addendum 4: no aria-label, the name comes from content, holds neither an initial nor the count, and the initials are text.
      await expect(switcher(page)).not.toHaveAttribute('aria-label', /.*/);
      await expect(page.getByRole('button', { name: 'Entity: Zulu Crowd. Switch entity', exact: true })).toHaveCount(1);
      await expect(page.getByRole('button', { name: /\+1/ })).toHaveCount(0);
      await expect(cluster(page).getByTestId('cluster-avatar').first()).toHaveText(/^[A-Z]$/);
      // "/dashboard" alone would land on the last-viewed entity (the one just opened), so the own Person is asked for by id.
      const own = (await apiList(page)).find((e) => e.ownPerson)!;
      await page.goto(`${base}/dashboard?entity=${own.id}`);
      await page.waitForLoadState('networkidle');
      await expect(switcher(page)).toContainText('Mona Owner (Person)');
      await expect(cluster(page).getByTestId('cluster-avatar')).toHaveCount(1);
      await expect(cluster(page).getByTestId('cluster-more')).toHaveCount(0);
    });
  });
}

test.describe('the selector, hostile addresses', () => {
  test.use(state('mona'));
  for (const [what, raw] of [['a foreign id', FOREIGN_ID], ['a markup payload', '"><x onerror=1>']] as const) {
    test(`?entity= with ${what} names the own Person and is in no link (S11, S12)  [red if: the selector names it, or any href or the page text carries it]`, async ({ page }) => {
      await page.goto(`${base}/dashboard?entity=${encodeURIComponent(raw)}`);
      await page.waitForLoadState('networkidle');
      await expect(switcher(page)).toContainText('Mona Owner (Person)');
      const hrefs = await page.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
      expect(hrefs.length).toBeGreaterThan(0);
      for (const h of hrefs) {
        expect(h).not.toContain(FOREIGN_ID);
        expect(decodeURIComponent(h)).not.toContain('onerror');
      }
      await expect(page.locator('body')).not.toContainText('onerror');
      expect(await page.content()).not.toContain(FOREIGN_ID);
    });
  }
});

test.describe('a viewer, the cluster', () => {
  test.use(state('alexr'));
  test('POLY-303: a viewer opens Notifications and reads that a member joined, by name and role, with no button on the line  [red if: a seat change is told to owners only, or the line offers an action]', async ({ page }) => {
    const { crowdTrust } = seed<SeededEntities>('entities.json');
    await page.goto(`${base}/dashboard?entity=${crowdTrust}`);
    await page.waitForLoadState('networkidle');
    await page.getByTestId('sidebar').getByRole('button', { name: 'Alex Rivera' }).click();
    await page.getByRole('menuitem', { name: 'Notifications' }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    const line = panel.getByRole('listitem').filter({ hasText: /joined Zulu Crowd as an? (viewer|manager|owner)\./ }).first();
    await expect(line).toBeVisible();
    await expect(line.getByRole('button')).toHaveCount(0);
    await expect(line.getByRole('link')).toHaveCount(0);
  });
  test('POLY-198: a viewer of a 4-member entity sees the cluster an owner sees, 3 circles and a "+1" chip, and no address in the page\'s data  [red if: the viewer is cut to their own circle, or an address reaches the page]', async ({ page }) => {
    const { crowdTrust } = seed<SeededEntities>('entities.json');
    await page.goto(`${base}/dashboard?entity=${crowdTrust}`);
    await page.waitForLoadState('networkidle');
    await expect(switcher(page)).toContainText('Zulu Crowd');
    await expect(cluster(page).getByTestId('cluster-avatar')).toHaveCount(3);
    await expect(cluster(page).getByTestId('cluster-more')).toHaveText('+1');
    const data = await (await page.request.get(`${base}/dashboard/__data.json?entity=${crowdTrust}`)).text();
    for (const a of await otherAddresses('ent-alexr@e2e.test')) expect(data.toLowerCase(), 'no address of another member').not.toContain(a.toLowerCase());
    await switcher(page).click();
    await expect(page.getByRole('menu').getByRole('menuitemradio', { name: /Zulu Crowd/ }), 'A3.1: the own role in the row').toContainText('· Viewer');
  });
});

test.describe('a one-entity user, the selector', () => {
  test.use(state('solo'));
  test('names the one entity and lists it alone (criterion 1)  [red if: the trigger is disabled, or the list holds more than the own Person]', async ({ page }) => {
    await page.goto(`${base}/dashboard`);
    await page.waitForLoadState('networkidle');
    await expect(switcher(page)).toContainText('Solo Sam (Person)');
    await expect(switcher(page)).toBeEnabled();
    await switcher(page).click();
    await expect(page.getByRole('menu').getByRole('menuitemradio')).toHaveCount(1);
  });
});

test.describe('a user with no multi-factor authentication', () => {
  test.use(state('nora'));
  test('only their own Person; Create takes them through set-up and then creates what they entered (criteria 1, 5)  [red if: the entity is refused and lost, created before set-up, or the entered values are asked again]', async ({ page }) => {
    const posts: number[] = [];
    page.on('response', (r) => { if (r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/entities') posts.push(r.status()); });
    await open(page);
    await expect(page.getByTestId('entity-card')).toHaveCount(1);
    await expect(card(page, 'Nora New (Person)')).toContainText(ONLY_YOU);
    await expect(page.getByRole('note').filter({ hasText: 'multi-factor authentication' })).toContainText('Shared entities need multi-factor authentication. Set it up to create a Person, Trust, Business, Household or Holding.');
    await createInDialog(page, 'Nora Trust', 'Trust');
    const setup = page.getByRole('dialog', { name: 'Set up multi-factor authentication first' });
    await expect(setup).toBeVisible();
    await expect(setup).toContainText('Creating Nora Trust makes you its owner.');
    expect((await apiList(page)).map((e) => e.name), 'nothing is created before set-up').toEqual(['Nora New']);
    await enrolByAppToCodes(page, 'ent-nora@e2e.test');
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel(/I have saved these codes/i).check();
    await dlg.getByRole('button', { name: 'Finish' }).click();
    await dlg.getByRole('button', { name: 'Done' }).click();
    await expect(card(page, 'Nora Trust')).toHaveCount(1);
    await expect(memberRow(card(page, 'Nora Trust'), 'You')).toContainText('Founder');
    expect(posts.at(-1), 'the create that applied').toBe(201);
    expect(posts.filter((s) => s === 201)).toHaveLength(1);
  });
});
