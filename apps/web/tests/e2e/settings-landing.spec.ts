// POLY-181 criterion 4 (design: § Settings landing and its sections): the account menu's Settings item links straight to /settings/second-step (lead ruling on seceng B8: the entity is kept, /settings is not in the path) and lands on Sign-in;
// each settings page has one h1 ("Settings", the top bar's) and a "Settings" section row with Sign-in and Sessions (and, for an owner of the open entity, Export: POLY-110 R8), the current one aria-current.
// The enrol hold and settingsTarget's single valid link stay covered by viewer-gate.spec.ts (the walk includes /settings: a user who must enrol is
// sent to /settings/second-step?setup=1) and src/lib/auth/settings-target.test.ts. Titles end [red if: <mutation>].
import { expect, test, type Page } from '@playwright/test';
import { base, seed } from './support.ts';

const SIGN_IN = '/settings/second-step';
const SESSIONS = '/settings/sessions';
const EXPORT = '/settings/export';
const IMPORTS = '/settings/import'; // POLY-204: every member of the open entity has the Imports row (D11)

/** Every path the browser's navigations were answered for. */
function watchDocuments(page: Page): string[] {
  const seen: string[] = [];
  page.on('response', (r) => { if (r.request().isNavigationRequest() || r.request().url().includes('__data.json')) seen.push(new URL(r.url()).pathname.replace(/\/__data\.json$/, '')); });
  return seen;
}

import type { SeededEntities } from './entities-fixtures.ts';

const targets = [
  { name: 'desktop popover', user: null, viewport: { width: 1409, height: 840 }, account: 'Ada Lovelace', open: async (_: Page) => {} },
  { name: 'phone sheet', user: 'mona', viewport: { width: 390, height: 844 }, account: 'Mona Owner', open: async (p: Page) => { await p.getByRole('button', { name: 'Open menu', exact: true }).click(); } },
];

for (const t of targets) {
  test.describe(`Settings from the ${t.name}`, () => {
    test.use({ viewport: t.viewport, ...(t.user ? { storageState: `tests/e2e/.auth/ent-${t.user}.json` } : {}) });

    test('the menu item lands on Sign-in, which reads as Settings  [red if: the item goes to /settings/sessions]', async ({ page }) => {
      await page.goto(`${base}/dashboard`);
      await page.waitForLoadState('networkidle');
      const documents = watchDocuments(page);
      await t.open(page);
      const scope = t.user ? page.getByRole('dialog', { name: 'Menu', exact: true }) : page.getByTestId('sidebar');
      await scope.getByRole('button', { name: t.account }).click();
      await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
      await page.waitForURL('**/settings/**');
      await page.waitForLoadState('networkidle');
      expect(new URL(page.url()).pathname, 'the landing').toBe(SIGN_IN);
      expect(documents, 'and never for Sessions').not.toContain(SESSIONS);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
      await expect(page.getByRole('navigation', { name: 'Settings', exact: true }).getByRole('link', { name: 'Sign-in', exact: true })).toHaveAttribute('aria-current', 'page');
    });
  });
}

test.describe('the Settings section row', () => {
  test.use({ viewport: { width: 1409, height: 840 } });
  for (const [path, here, other] of [[SIGN_IN, 'Sign-in', 'Sessions'], [SESSIONS, 'Sessions', 'Sign-in']] as const) {
    test(`${path}: one h1 "Settings"; the row has Sign-in, Sessions, Imports (a member) and (an owner) Export and marks ${here} current  [red if: no row, a second h1, or the wrong link current]`, async ({ page }) => {
      await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
      const row = page.getByRole('navigation', { name: 'Settings', exact: true });
      await expect(row.getByRole('link')).toHaveText(['Sign-in', 'Sessions', 'Imports', 'Export']);
      await expect(row.getByRole('link', { name: here, exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(row.getByRole('link', { name: other, exact: true })).not.toHaveAttribute('aria-current', /.*/);
      await expect(row.getByRole('link', { name: 'Sign-in', exact: true })).toHaveAttribute('href', new RegExp('^' + SIGN_IN + '(\\?entity=[0-9a-f-]+)?$'));
      await expect(row.getByRole('link', { name: 'Sessions', exact: true })).toHaveAttribute('href', new RegExp('^' + SESSIONS + '(\\?entity=[0-9a-f-]+)?$'));
      await expect(row.getByRole('link', { name: 'Export', exact: true })).toHaveAttribute('href', new RegExp('^' + EXPORT + '\\?entity=[0-9a-f-]+$'));
    });
  }

  test('the row links go between the pages  [red if: the links are dead]', async ({ page }) => {
    await page.goto(`${base}${SIGN_IN}`, { waitUntil: 'networkidle' });
    await page.getByRole('navigation', { name: 'Settings', exact: true }).getByRole('link', { name: 'Sessions', exact: true }).click();
    await page.waitForURL(`**${SESSIONS}**`);
    await page.getByRole('navigation', { name: 'Settings', exact: true }).getByRole('link', { name: 'Sign-in', exact: true }).click();
    await page.waitForURL(`**${SIGN_IN}**`);
  });

  test('on any /settings page the account menu\'s Settings item is current  [red if: the item has no aria-current there]', async ({ page }) => {
    await page.goto(`${base}${SESSIONS}`, { waitUntil: 'networkidle' });
    await page.getByTestId('sidebar').getByRole('button', { name: 'Ada Lovelace' }).click();
    await expect(page.getByRole('menuitem', { name: 'Settings', exact: true })).toHaveAttribute('aria-current', 'page');
  });
});

// Ruling on seceng B8: the menu link carries the current entity, so it does not go through /settings (whose redirect keeps only `link`).
test.describe('the entity is kept (B8)', () => {
  test.use({ storageState: 'tests/e2e/.auth/ent-mona.json', viewport: { width: 1409, height: 840 } });
  test('Settings from the menu keeps ?entity= on the Sign-in page  [red if: the link drops the entity]', async ({ page }) => {
    const { familyTrust } = seed<SeededEntities>('entities.json');
    await page.goto(`${base}/dashboard?entity=${familyTrust}`, { waitUntil: 'networkidle' });
    await page.getByTestId('sidebar').getByRole('button', { name: 'Mona Owner' }).click();
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    await page.waitForURL('**/settings/**');
    const u = new URL(page.url());
    expect([u.pathname, u.searchParams.get('entity')]).toEqual([SIGN_IN, familyTrust]);
  });
});

// B8, B9: /settings stays a bare redirect with settingsTarget's one fixed target (the unit test pins the `link` rule), and takes no action.
test.describe('/settings itself (B8, B9)', () => {
  test('GET /settings answers 303 to Sign-in, drops every other key  [red if: the redirect changes or passes keys through]', async ({ request }) => {
    const plain = await request.get(`${base}/settings?entity=x&next=/evil`, { maxRedirects: 0 });
    expect([plain.status(), plain.headers()['location']]).toEqual([303, SIGN_IN]);
  });
  test('POST /settings is 405: it has no action  [red if: an action was added]', async ({ request }) => {
    const res = await request.post(`${base}/settings`, { maxRedirects: 0, form: { a: 'b' }, headers: { origin: base } });
    expect(res.status()).toBe(405);
  });
});

// B10 as ruled by the lead: each row href is withEntity of its fixed path: the literal path and, at most, the one entity key the shell validated.
test.describe('the row keeps the entity and nothing else (B10)', () => {
  test.use({ storageState: 'tests/e2e/.auth/ent-mona.json', viewport: { width: 1409, height: 840 } });
  const hrefs = async (page: Page) => page.getByRole('navigation', { name: 'Settings', exact: true }).getByRole('link').evaluateAll((as) => as.map((a) => [a.textContent?.trim(), a.getAttribute('href')]));

  test('with an entity: all four links carry exactly ?entity=, though the URL also has link and next  [red if: the row drops the entity or copies another key]', async ({ page }) => {
    const { familyTrust } = seed<SeededEntities>('entities.json');
    await page.goto(`${base}${SIGN_IN}?entity=${familyTrust}&link=ok&next=%2Fentities`, { waitUntil: 'networkidle' });
    expect(await hrefs(page)).toEqual([['Sign-in', `${SIGN_IN}?entity=${familyTrust}`], ['Sessions', `${SESSIONS}?entity=${familyTrust}`], ['Imports', `${IMPORTS}?entity=${familyTrust}`], ['Export', `${EXPORT}?entity=${familyTrust}`]]);
  });

  test('with no entity: the links are the bare literal paths, though the URL has link and next  [red if: link or next is copied]', async ({ page }) => {
    await page.goto(`${base}${SIGN_IN}?link=ok&next=%2Fentities`, { waitUntil: 'networkidle' });
    const rows = await hrefs(page);
    expect(rows.map((r) => r[0])).toEqual(['Sign-in', 'Sessions', 'Imports', 'Export']);
    for (const [, href] of rows) expect(href).toMatch(/^\/settings\/(second-step|sessions|import|export)(\?entity=[0-9a-f-]+)?$/);
    expect(rows.map((r) => String(r[1]).includes('link=') || String(r[1]).includes('next='))).toEqual([false, false, false, false]);
  });

  test('Sessions via the row keeps the entity on the Sessions page too  [red if: the entity is lost between settings pages]', async ({ page }) => {
    const { familyTrust } = seed<SeededEntities>('entities.json');
    await page.goto(`${base}${SIGN_IN}?entity=${familyTrust}`, { waitUntil: 'networkidle' });
    await page.getByRole('navigation', { name: 'Settings', exact: true }).getByRole('link', { name: 'Sessions', exact: true }).click();
    await page.waitForURL('**/settings/sessions**');
    expect(new URL(page.url()).searchParams.get('entity')).toBe(familyTrust);
  });
});

// POLY-110 R8: Export is offered to an owner of the open entity only.
test.describe('the row for a non-owner (POLY-110 R8)', () => {
  test.use({ storageState: 'tests/e2e/.auth/ent-jolee.json', viewport: { width: 1409, height: 840 } });
  test('a manager of the open entity sees Sign-in, Sessions and Imports and no Export  [red if: a non-owner is offered Export]', async ({ page }) => {
    const { familyTrust } = seed<SeededEntities>('entities.json');
    await page.goto(`${base}${SIGN_IN}?entity=${familyTrust}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('navigation', { name: 'Settings', exact: true }).getByRole('link')).toHaveText(['Sign-in', 'Sessions', 'Imports']);
  });
});
