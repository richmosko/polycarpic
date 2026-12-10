// POLY-192 (thin slice): an owner creates a custodial account from the Custodial Accounts page, sees it listed, then finds it as a target in the
// connection's Change accounts. Runs on Create Co (connections-fixtures.ts): a linked connection and no custodial account. Selectors live in SEL,
// the one place to adjust once DESIGN's mock is final; the drawn texts and field labels are the contract (DESIGN draws no test ids unless frontend adds them).
// Titles end [red if: <mutation>]. Red today: the page has no create control.
import { expect, type Locator, type Page } from '@playwright/test';
import { base, seed, stampStepUp, test } from './support.ts';
import type { SeededConn } from './connections-fixtures.ts';
import { CREATE_COPY } from '../../src/lib/custodial/create.ts'; // the words, from the one source the dialog renders from

// A run id in letters only: a digit run in a name would trip the R-41 warning (7 digits in a row)
const tag = () => String(Date.now()).replace(/\d/g, (d) => "abcdefghij"[+d]!);
const ids = () => seed<SeededConn>('connections.json');
const SEL = {
  open: (p: Page) => p.getByRole('main').getByRole('button', { name: /^(new|add) (custodial )?account/i }).first(),
  dialog: (p: Page) => p.getByRole('dialog'),
  name: (d: Locator) => d.getByLabel(/name/i),
  institution: (d: Locator) => d.getByLabel(/^institution/i),
  kind: (d: Locator) => d.getByLabel(/^(account )?(type|kind)/i),
  submit: (d: Locator) => d.getByRole('button', { name: /^(add account|save anyway)$/i }),
};

test.describe('create then map', () => {
  test.use({ storageState: 'tests/e2e/.auth/conn-owner.json' });
  test('an owner creates an account, sees it listed, and finds it in the connection\'s Change accounts  [red if: no control exists, the POST is not made, the list is not refreshed, or the map options are not the new list]', async ({ page }) => {
    const entity = ids().create.entity;
    const NAME = `Created ${tag()}`;
    await stampStepUp('conn-owner@e2e.test');
    await page.goto(`${base}/custodial-accounts?entity=${entity}`);
    await page.waitForLoadState('networkidle');
    const posts: number[] = [];
    page.on('response', (r) => { if (r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/v1/entities/${entity}/custodial-accounts`) posts.push(r.status()); });
    await SEL.open(page).click();
    const d = SEL.dialog(page);
    await SEL.name(d).fill(NAME);
    await SEL.institution(d).fill('Test Bank');
    await SEL.kind(d).selectOption({ index: 1 });
    await SEL.submit(d).click();
    await expect.poll(() => posts).toEqual([201]);
    await expect(page.getByRole('main').getByText(NAME, { exact: true })).toBeVisible();
    await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
    await page.getByRole('button', { name: /Change accounts/ }).first().click();
    const option = page.getByRole('dialog').locator('select').first().getByRole('option', { name: new RegExp(NAME) });
    await expect(option).toHaveCount(1);
  });
});

const POST_URL = (entity: string) => new RegExp(`/api/v1/entities/${entity}/custodial-accounts$`);
async function openDialog(page: Page, entity: string) {
  await stampStepUp('conn-owner@e2e.test');
  await page.goto(`${base}/custodial-accounts?entity=${entity}`);
  await page.waitForLoadState('networkidle');
  await SEL.open(page).click();
  return SEL.dialog(page);
}
async function fill(d: Locator, name: string, o: { institution?: string; last4?: string } = {}) {
  await SEL.name(d).fill(name);
  await SEL.institution(d).fill(o.institution ?? 'Test Bank');
  await SEL.kind(d).selectOption({ index: 1 });
  if (o.last4 !== undefined) await d.getByLabel(/^last 4/i).fill(o.last4);
}
const posts = (page: Page, entity: string) => {
  const seen: unknown[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && POST_URL(entity).test(new URL(r.url()).pathname)) seen.push(r.postDataJSON()); });
  return seen;
};

test.describe('the form as an owner', () => {
  test.use({ storageState: 'tests/e2e/.auth/conn-owner.json' });
  test('an empty submit shows each message under its field, sends nothing, and clears a message when its field is right  [red if: a message differs from CREATE_COPY, the POST is sent, or a message sticks]', async ({ page }) => {
    const entity = ids().create.entity;
    const seen = posts(page, entity);
    const d = await openDialog(page, entity);
    await SEL.submit(d).click();
    for (const m of [CREATE_COPY.nameEmpty, CREATE_COPY.institutionEmpty, CREATE_COPY.typeEmpty]) await expect(d.getByText(m)).toBeVisible();
    await expect(SEL.name(d)).toHaveAttribute('aria-invalid', 'true');
    await expect(SEL.name(d)).toBeFocused();
    await SEL.name(d).fill('Main');
    await SEL.submit(d).click();
    await expect(d.getByText(CREATE_COPY.nameEmpty)).toHaveCount(0);
    await d.getByLabel(/^last 4/i).fill('123');
    await SEL.submit(d).click();
    await expect(d.getByText(CREATE_COPY.last4Bad)).toBeVisible();
    expect(seen).toEqual([]);
  });
  test('81 characters in the name show the length message and send nothing; the field keeps all 81  [red if: maxlength cuts the paste or the POST goes]', async ({ page }) => {
    const entity = ids().create.entity;
    const seen = posts(page, entity);
    const d = await openDialog(page, entity);
    await fill(d, 'n'.repeat(81));
    await SEL.submit(d).click();
    await expect(d.getByText(CREATE_COPY.tooLong)).toBeVisible();
    await expect(SEL.name(d)).toHaveValue('n'.repeat(81));
    expect(seen).toEqual([]);
  });
  test('a pasted 16-digit last 4 is refused whole, not cut to 4, and the field keeps what was pasted  [red if: maxlength cuts it, or a request is sent]', async ({ page }) => {
    const entity = ids().create.entity;
    const seen = posts(page, entity);
    const d = await openDialog(page, entity);
    await fill(d, 'Cut Test');
    await d.getByLabel(/^last 4/i).fill('1234567890123456');
    await expect(d.getByLabel(/^last 4/i)).toHaveValue('1234567890123456');
    await SEL.submit(d).click();
    await expect(d.getByText(CREATE_COPY.last4Bad)).toBeVisible();
    expect(seen).toEqual([]);
  });
  test('an empty last 4 is left out of the body, not sent as ""; the body holds the three fields and nothing else  [red if: "" is sent or an extra key appears]', async ({ page }) => {
    const entity = ids().create.entity;
    const seen = posts(page, entity);
    const d = await openDialog(page, entity);
    await fill(d, `Body ${tag()}`);
    await SEL.submit(d).click();
    await expect.poll(() => seen.length).toBe(1);
    expect(Object.keys(seen[0] as object).sort()).toEqual(['accountType', 'institution', 'name']);
  });
  test('a double click sends one POST, the button reads Adding… and is busy meanwhile, and one row is made  [red if: two POSTs go or the button stays live]', async ({ page }) => {
    const entity = ids().create.entity;
    const NAME = `Twice ${tag()}`;
    const seen = posts(page, entity);
    await page.route(POST_URL(entity), async (route) => { await new Promise((r) => setTimeout(r, 800)); await route.continue(); });
    const d = await openDialog(page, entity);
    await fill(d, NAME);
    await SEL.submit(d).dblclick();
    await expect(d.getByRole('button', { name: /adding/i })).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('main').getByText(NAME, { exact: true })).toHaveCount(1);
    expect(seen).toHaveLength(1);
  });
  test('what was typed never reaches a URL, and the dialog closes after saving  [red if: a name, institution or last 4 is in a URL]', async ({ page }) => {
    const entity = ids().create.entity;
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));
    const d = await openDialog(page, entity);
    const NAME = `Canary${tag()}`;
    await fill(d, NAME, { institution: 'CanaryBank', last4: 'QZ42' });
    await SEL.submit(d).click();
    await expect(page.getByRole('main').getByText(NAME, { exact: true })).toBeVisible();
    await expect(SEL.dialog(page)).toHaveCount(0);
    for (const u of [...urls, page.url()]) for (const c of [NAME, 'CanaryBank', 'QZ42']) expect(u, c).not.toContain(c);
  });
  test('when the server answers not_found the dialog stays open, says so in the page words, and keeps the values  [red if: the server body is printed, the dialog closes, or the values are cleared]', async ({ page }) => {
    const entity = ids().create.entity;
    await page.route(POST_URL(entity), (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"not_found"}' }));
    const d = await openDialog(page, entity);
    await fill(d, 'Kept Name');
    await SEL.submit(d).click();
    await expect(d.getByText(CREATE_COPY.notFound)).toBeVisible();
    await expect(d.getByText('not_found')).toHaveCount(0);
    await expect(SEL.name(d)).toHaveValue('Kept Name');
  });
  test('any other failure (a 500, then a 400 invalid) shows the one failed text and nothing from the body  [red if: the body or a field name is shown]', async ({ page }) => {
    const entity = ids().create.entity;
    let n = 0;
    await page.route(POST_URL(entity), (route) => {
      n += 1;
      return route.fulfill({ status: n === 1 ? 500 : 400, contentType: 'application/json', body: n === 1 ? '{"code":"boom","detail":"leak-me"}' : '{"code":"invalid"}' });
    });
    const d = await openDialog(page, entity);
    await fill(d, 'Fails');
    for (let i = 0; i < 2; i++) {
      await SEL.submit(d).click();
      await expect(d.getByText(CREATE_COPY.failedTitle)).toBeVisible();
      await expect(d.getByText(/leak-me|boom/)).toHaveCount(0);
    }
  });
});

// R-41 is B (warn), Principal 2026-12-10: at 7 digits in a row the page warns and asks "Save anyway?"; the server accepts. Each field alone, full-width digits count.
test.describe('R-41: warn at 7 digits in a row, not at 6', () => {
  test.use({ storageState: 'tests/e2e/.auth/conn-owner.json' });
  const CASES: [string, 'name' | 'institution', string, boolean][] = [
    ['6 digits in the name', 'name', 'Trust 201912', false],
    ['7 digits in the name', 'name', 'Checking 1234567', true],
    ['7 digits in the institution', 'institution', 'Bank 1234567', true],
    ['7 full-width digits in the name', 'name', 'Acct １２３４５６７', true],
  ];
  for (const [label, field, value, warns] of CASES) {
    test(`${label}: ${warns ? 'warns, and sends nothing until Save anyway?' : 'saves with no warning'}  [red if: the threshold, the field or the digit class is wrong, or the POST goes before the confirm]`, async ({ page }) => {
      const entity = ids().create.entity;
      const seen = posts(page, entity);
      const d = await openDialog(page, entity);
      const t = tag();
      await fill(d, field === 'name' ? `${value} ${t}` : `N ${t}`, { institution: field === 'institution' ? value : undefined });
      await SEL.submit(d).click();
      if (!warns) {
        await expect.poll(() => seen.length).toBe(1);
        await expect(d.getByRole('button', { name: CREATE_COPY.saveAnyway })).toHaveCount(0);
        return;
      }
      await expect(d.getByRole('alert').getByText(CREATE_COPY.warnTitle([field]))).toBeVisible();
      await expect(d.getByRole('button', { name: CREATE_COPY.saveAnyway })).toBeVisible();
      await expect(d.getByRole('button', { name: CREATE_COPY.submit })).toHaveCount(0);
      expect(seen).toEqual([]);
    });
  }
  // seceng review B2: the first press shows the warning and the button becomes Save anyway in place; a second press a moment later is a reflex, not a confirmation.
  for (const how of ['second click', 'second Enter'] as const)
    test(`${how} within 150 ms of Add account shows the warning and sends nothing; a later, separate press of Save anyway sends exactly one POST  [red if: the second press lands on Save anyway and saves]`, async ({ page }) => {
      const entity = ids().create.entity;
      const NAME = `Checking 1234567 ${tag()}`;
      const seen = posts(page, entity);
      const d = await openDialog(page, entity);
      await fill(d, NAME);
      if (how === 'second click') {
        await d.getByRole('button', { name: CREATE_COPY.submit }).click();
        const next = d.getByRole('button', { name: CREATE_COPY.saveAnyway });
        await next.waitFor();
        await page.waitForTimeout(100);
        await next.click({ force: true, noWaitAfter: true }); // aimed at where the button now is, as a quick second click would be
      } else {
        await d.getByRole('button', { name: CREATE_COPY.submit }).focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(100);
        await page.keyboard.press('Enter'); // a held or repeated Enter lands on whatever has focus
      }
      await expect(d.getByRole('alert').getByText(CREATE_COPY.warnTitle(['name']))).toBeVisible();
      await page.waitForTimeout(1000); // past the confirm delay: a stray second press has had its chance
      expect(seen, `a ${how} confirmed the warning`).toEqual([]);
      await d.getByRole('button', { name: CREATE_COPY.saveAnyway }).click();
      await expect.poll(() => seen.length).toBe(1);
      await expect(page.getByRole('main').getByText(NAME, { exact: true })).toHaveCount(1);
      expect(seen).toHaveLength(1);
    });
  test('editing the number out removes the box and brings Add account back; the other messages come first  [red if: the box stays, or shows over an invalid field]', async ({ page }) => {
    const entity = ids().create.entity;
    const seen = posts(page, entity);
    const d = await openDialog(page, entity);
    await SEL.name(d).fill('Checking 1234567');
    await SEL.institution(d).fill('Test Bank'); // no type chosen: the field message wins and no box shows
    await SEL.submit(d).click();
    await expect(d.getByText(CREATE_COPY.typeEmpty)).toBeVisible();
    await expect(d.getByRole('alert')).toHaveCount(0);
    await SEL.kind(d).selectOption({ index: 1 });
    await SEL.submit(d).click();
    await expect(d.getByRole('alert').getByText(CREATE_COPY.warnTitle(['name']))).toBeVisible();
    await SEL.name(d).fill('Checking');
    await expect(d.getByRole('alert')).toHaveCount(0);
    await expect(d.getByRole('button', { name: CREATE_COPY.submit })).toBeVisible();
    expect(seen).toEqual([]);
  });
  test('confirming Save anyway sends exactly one POST and makes one row  [red if: confirm sends twice, or not at all]', async ({ page }) => {
    const entity = ids().create.entity;
    const NAME = `Confirm 1234567 ${tag()}`;
    const seen = posts(page, entity);
    const d = await openDialog(page, entity);
    await fill(d, NAME);
    await SEL.submit(d).click();
    await page.waitForTimeout(1000); // a press within 600 ms of the box is a reflex, not a confirmation (security review B2)
    await d.getByRole('button', { name: CREATE_COPY.saveAnyway }).click();
    await expect(page.getByRole('main').getByText(NAME, { exact: true })).toHaveCount(1);
    expect(seen).toHaveLength(1);
  });
  test('cancelling sends no POST and makes no row  [red if: Cancel saves]', async ({ page }) => {
    const entity = ids().create.entity;
    const NAME = `Cancel 1234567 ${tag()}`;
    const seen = posts(page, entity);
    const d = await openDialog(page, entity);
    await fill(d, NAME);
    await SEL.submit(d).click();
    await expect(d.getByRole('button', { name: CREATE_COPY.saveAnyway })).toBeVisible();
    await d.getByRole('button', { name: /^cancel$/i }).click();
    await page.waitForTimeout(500);
    expect(seen).toEqual([]);
    await page.reload();
    await expect(page.getByText(NAME)).toHaveCount(0);
  });
});

// DESIGN 5.19 #connect-map-none: an entity with no custodial account (Bare Co: nothing creates one) draws the box and one button, Done, in the map step.
test.describe('the map step with no custodial account', () => {
  test.use({ storageState: 'tests/e2e/.auth/conn-owner.json' });
  test('shows the note, every account Not tracked, Done and no Skip for now, and Done saves each account untracked  [red if: a choice is offered, Skip for now is drawn, or Done sends something else]', async ({ page }) => {
    const entity = ids().bare;
    await stampStepUp('conn-owner@e2e.test');
    await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
    const patches: unknown[] = [];
    page.on('request', (r) => { if (r.method() === 'PATCH') patches.push(r.postDataJSON()); });
    await page.getByRole('button', { name: 'New connection' }).first().click();
    await page.getByRole('radio', { name: /Persona 1/ }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    const d = page.getByRole('dialog');
    await expect(d.getByText(/has no custodial account yet/)).toBeVisible();
    await expect(d.getByRole('link', { name: 'Custodial Accounts' })).toBeVisible();
    await expect(d.getByRole('button', { name: 'Skip for now' })).toHaveCount(0);
    for (const sel of await d.locator('select').all()) await expect(sel.locator('option')).toHaveText(['Not tracked']);
    await d.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => patches.length).toBe(4);
    for (const b of patches) expect(b).toEqual({ custodialAccountId: null, tracked: false });
  });
});

test.describe('the viewer', () => {
  test.use({ storageState: 'tests/e2e/.auth/conn-viewer.json' });
  test('has no New account button or dialog, and the API refuses a POST with 404 not_found and writes nothing  [red if: a control is drawn, or the viewer POST is not 404]', async ({ page }) => {
    const entity = ids().create.entity;
    await page.goto(`${base}/custodial-accounts?entity=${entity}`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('button', { name: /new account/i })).toHaveCount(0);
    expect(await page.content()).not.toContain('New custodial account');
    const url = `${base}/api/v1/entities/${entity}/custodial-accounts`;
    const listed = async () => ((await (await page.request.get(url)).json()) as unknown[]).length;
    const before = await listed();
    const r = await page.request.post(url, { data: { name: 'Nope', institution: 'Nope', accountType: 'checking' }, headers: { origin: base } });
    expect(r.status()).toBe(404);
    expect(await r.text()).toBe('{"code":"not_found"}');
    expect(await listed()).toBe(before);
  });
});
