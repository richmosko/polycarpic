// POLY-169 AC 1, seceng V3: the route walk. A viewer seated on someone else's entity whose second step the operator reset (POLY-166: a
// pending reset is what holds a user) meets the set-up page from every
// route under src/routes that is not public, after a password sign-in and after a Google and a GitHub sign-in. A user with only their own
// unshared Person, and a new invitee whose claim is still pending, pass every one. The routes are read from the tree, so a new one is walked.
// Titles end [red if: <mutation>].
import { expect, request as playwrightRequest, type APIRequestContext, type Page } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { accountIdFor, codeFor, type Identity } from '../../../../tests/db/helpers/idp.ts';
import { PUBLIC_ROUTES } from '../../src/lib/public-routes.ts';
import { virtualAuthenticator } from './passkey-fixtures.ts';
// support's codeFor reads the mailed code; idp's codeFor (above) is the provider stand-in's.
import { base, codeFor as emailedCode, enrolByAppToCodes, outboxMark, PASSWORD, seed, signInUi, slot, SHARED, test } from './support.ts';

// The provider cases' host rule; it names one made-up host, so the other cases are unaffected. launchOptions can only be set for a whole file.
test.use({ launchOptions: { args: ['--host-resolver-rules=MAP app.polycarpic-e2e.dev 127.0.0.1'] } });

const ROUTES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'routes');
const SETUP = '/settings/second-step';
const EXEMPT = [SETUP, `${SETUP}/__data.json`];

/** Every URL the tree serves: a directory with a page or an endpoint. `(group)` segments are not in the URL; a `[param]` gets a sample value. */
function routeFiles(): { path: string; page: boolean }[] {
  const out = new Map<string, boolean>();
  const walk = (dir: string) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      if (d.isDirectory()) walk(join(dir, d.name));
      else if (/^\+(page(\.server)?\.(svelte|ts)|server\.ts)$/.test(d.name)) {
        const parts = relative(ROUTES, dir).split(sep).filter((p) => p && !/^\(.*\)$/.test(p)).map((p) => p.replace(/^\[.*\]$/, 'sample'));
        const path = `/${parts.join('/')}`;
        out.set(path, (out.get(path) ?? false) || d.name.startsWith('+page'));
      }
    }
  };
  walk(ROUTES);
  return [...out].map(([path, page]) => ({ path, page })).sort((a, b) => a.path.localeCompare(b.path));
}
/** What is walked: every route that is not public, plus two paths under /api/v1 that no file serves yet. */
const walked = () => [...routeFiles().filter((r) => !PUBLIC_ROUTES.has(r.path)), { path: '/api/v1/entities', page: false }, { path: '/api/v1/entities/sample', page: false }];
const dataOf = (path: string) => `${path === '/' ? '' : path}/__data.json`;

type Answer = { request: string; asked: string; status: number; location: string | null; code: string | null };
const isApi = (url: string) => url.startsWith('/api/v1/');
/** Each walked route as a GET, its data request when it is a page, and a form-action POST (an API path gets a JSON POST: a form there is
 * refused 415 before the session is read, POLY-129 R3, which would say nothing about the gate). A data request's redirect is Kit's JSON form of it. */
async function walk(api: APIRequestContext, origin: string, headers: Record<string, string>): Promise<Answer[]> {
  const out: Answer[] = [];
  const read = async (method: 'get' | 'post', url: string, asked: string) => {
    const r = await api[method](`${origin}${url}`, { maxRedirects: 0, headers: { ...headers, ...(method === 'post' ? { origin: headers['x-qa-origin'] ?? origin } : {}) }, ...(method === 'post' ? (isApi(url) ? { data: {} } : { form: { x: '1' } }) : {}) });
    let status = r.status();
    let location: string | null = r.headers()['location'] ?? null;
    if (url.includes('__data.json') && status === 200) {
      const body = (await r.json().catch(() => null)) as { type?: string; location?: string } | null;
      if (body?.type === 'redirect') { status = 303; location = body.location ?? null; }
    }
    const code = isApi(url) ? (((await r.json().catch(() => null)) as { code?: string } | null)?.code ?? null) : null;
    out.push({ request: `${method.toUpperCase()} ${url}`, asked, status, location, code });
  };
  for (const r of walked()) {
    await read('get', r.path, r.path);
    if (r.page) await read('get', dataOf(r.path), dataOf(r.path));
    await read('post', r.path, r.path);
  }
  return out;
}
// The gate's redirect, told apart from /settings' own redirect to the same page: the gate alone carries setup=1.
const toSetup = (a: Answer) => { const u = a.location === null ? null : new URL(a.location, base); return u?.pathname === SETUP && u.searchParams.get('setup') === '1'; };
function expectGated(answers: Answer[]) {
  // /api/v1 is held with a status and a code, never a redirect (POLY-129 R3).
  const api = answers.filter((x) => isApi(x.asked));
  expect(api.length, 'the walk reaches /api/v1').toBeGreaterThan(0);
  for (const a of api) expect([a.status, a.location, a.code], a.request).toEqual([403, null, 'second_step_required']);
  for (const a of answers.filter((x) => !EXEMPT.includes(x.asked) && !isApi(x.asked))) {
    const u = new URL(a.location ?? '', base);
    expect([a.status, u.pathname, u.searchParams.get('setup'), u.searchParams.get('next') !== null], a.request).toEqual([303, SETUP, '1', true]);
    if (!a.asked.includes('__data.json')) expect(u.searchParams.get('next'), a.request).toBe(a.asked);
  }
  for (const a of answers.filter((x) => EXEMPT.includes(x.asked) && x.request.startsWith('GET'))) expect([a.status, toSetup(a)], `exempt: ${a.request}`).toEqual([200, false]);
}
const expectOpen = (answers: Answer[]) => expect(answers.filter(toSetup).map((a) => a.request), 'no route sends this user to the set-up page').toEqual([]);

test('the walk reads the tree: the pages, the exempt set-up page and /api/v1 are in it, no public route is  [red if: the walk is empty or a route is skipped]', () => {
  const paths = walked().map((r) => r.path);
  for (const p of ['/', '/dashboard', '/entities', '/settings', '/settings/sessions', SETUP, '/api/v1/entities']) expect(paths).toContain(p);
  for (const p of PUBLIC_ROUTES) expect(paths).not.toContain(p);
});

test.describe('a viewer seated on a shared entity with a reset pending (password sign-in)', () => {
  test.use({ storageState: 'tests/e2e/.auth/vera.json' });
  test('V3 [red]: every route that is not public answers 303 to the set-up page, but for that page and its data; the page\'s data names no shared entity  [red if: a viewer reads any route but the set-up page]', async ({ page }) => {
    expectGated(await walk(page.request, base, {}));
    const shared = seed<{ sharedEntityId: string; sharedEntityName: string }>('seeds.json');
    const data = await (await page.request.get(`${base}${SETUP}/__data.json`)).text();
    const html = await (await page.request.get(`${base}${SETUP}`)).text();
    for (const text of [data, html]) {
      expect(text).not.toContain(shared.sharedEntityName);
      expect(text).not.toContain(shared.sharedEntityId);
    }
  });
});

test.describe('a user with only their own unshared Person', () => {
  // the default state is Ada's
  test('V3: every route is open to them  [red if: the gate fires on the own-Person exemption]', async ({ page }) => {
    expectOpen(await walk(page.request, base, {}));
  });
});

test.describe('a new invitee whose viewer claim is still pending', () => {
  test.use({ storageState: 'tests/e2e/.auth/pend.json' });
  // POLY-174: was "no page names the entity that invited them". The invitee's own pages now show their offer (the dashboard banner,
  // SC C6.5). What must not change is access: a pending row is no membership, so the entity is not theirs to list or read.
  test('V3, A2 pin: every route is open to them, and the pending invitation gives no access to the entity  [red if: a pending claim gates, or seats]', async ({ page }) => {
    expectOpen(await walk(page.request, base, {}));
    const shared = seed<{ sharedEntityId: string; sharedEntityName: string }>('seeds.json');
    const listed = await page.request.get(`${base}/api/v1/entities`);
    expect(listed.status()).toBe(200);
    expect((await listed.json()).map((e: { id: string }) => e.id)).not.toContain(shared.sharedEntityId);
    const members = await page.request.get(`${base}/api/v1/entities/${shared.sharedEntityId}/members`);
    expect(members.status()).toBe(404);
    await page.goto(`${base}/entities`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('entity-card').filter({ has: page.getByText(shared.sharedEntityName, { exact: true }) })).toHaveCount(0);
  });

  // security review B3: the old case also proved the dashboard carried nothing of the shared entity. With the entity named in the address
  // (and the `joined` display hint, which must grant nothing) the page is the invitee's own: no "joined" line, no entity of theirs but
  // their Person, and neither the page nor its data holds the entity's name or id.
  test('B3: /dashboard?entity=<shared> and its __data.json show an unseated invitee their own Person alone, never a joined entity  [red if: the dashboard trusts the address or an offer as a membership]', async ({ page }) => {
    const shared = seed<{ sharedEntityId: string; sharedEntityName: string }>('seeds.json');
    for (const query of [`entity=${shared.sharedEntityId}`, `entity=${shared.sharedEntityId}&joined=1`]) {
      await page.goto(`${base}/dashboard?${query}`);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('body'), query).not.toContainText(/You’ve joined|You’re now an? /);
      // an invitation is drawn on the invitee's own dashboard (no `entity`), so naming the shared entity draws nothing of it at all
      await expect(page.locator('body'), `${query}: nothing of the shared entity`).not.toContainText(shared.sharedEntityName);
      await page.getByTestId('top-row').locator('button[aria-haspopup="menu"]').first().click();
      const entries = page.getByRole('menuitemradio');
      await expect(entries, `${query}: the switcher lists their Person alone`).toHaveCount(1);
      await expect(entries.first()).toContainText('(Person)');
      await page.keyboard.press('Escape');
      const raw = await (await page.request.get(`${base}/dashboard/__data.json?${query}`)).text();
      // `uses` names the query keys the load read (entity, joined): they are not data
      const data = JSON.stringify(JSON.parse(raw).nodes.map((n: { data?: unknown }) => n?.data ?? null));
      expect(data, `${query}: no joined banner in the data`).not.toContain('"joined"');
      expect(data, `${query}: no row of the shared entity`).not.toContain(shared.sharedEntityName);
      expect(data, `${query}: no id of the shared entity`).not.toContain(shared.sharedEntityId);
    }
  });
});

// ---------------------------------------------------------------- the whole way through, after an operator reset
test.describe('AC 1: a seated viewer whose second step the operator reset', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('is held on every route, enrols a passkey with the mailed and the read-out codes, then reaches next, every route is open, and their session reads the shared entity again  [red if: the gate lets them through before enrolling, holds them after it, or the reset or the enrolment costs them the seat]', async ({ page }) => {
    const { db, server } = seed<{ db: string; server: unknown }>('db.json');
    const shared = seed<{ sharedEntityId: string; sharedEntityName: string }>('seeds.json');
    process.env.POLY_TEST_SERVER = JSON.stringify(server);
    const { must } = await import('../../../../tests/db/helpers/pg.ts');
    // An enrolled viewer, seated on another's entity (superuser fixtures: the state before they lost their method).
    const email = `reset-viewer-${randomBytes(4).toString('hex')}@e2e.test`;
    const uid = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('Remy Reset', '${email}', true) RETURNING id`, db).rows[0]![0]!;
    must(`INSERT INTO public.account (account_id, provider_id, user_id, password) SELECT '${uid}', 'credential', '${uid}', a.password FROM public.account a JOIN public."user" u ON u.id = a.user_id WHERE u.email = 'ada@e2e.test' AND a.provider_id = 'credential'`, db);
    must(`INSERT INTO public.passkey (name, public_key, user_id, credential_id, counter, device_type, backed_up, transports) VALUES ('lost', 'k', '${uid}', '${email}', 0, 'singleDevice', false, 'internal')`, db);
    must(`UPDATE public."user" SET second_step_at = now() WHERE id = '${uid}'`, db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${shared.sharedEntityId}', '${uid}', 'viewer')`, db);
    const { asUserSql } = await import('../../../../tests/db/helpers/marker.ts');
    const { operatorReset, ownPerson } = await import('./reset-fixtures.ts');
    ownPerson({ db, must, asUserSql }, uid, 'Remy Reset');
    const readOut = operatorReset(db, email);

    await virtualAuthenticator(page);
    await signInUi(page, email, PASSWORD, '/entities');
    await page.waitForURL((u) => u.pathname === SETUP && u.searchParams.get('setup') === '1');
    const next = new URL(page.url()).searchParams.get('next')!;
    expect(next, 'where they were going is kept').toBe(`/passkey-offer?${new URLSearchParams({ next: '/entities' })}`);
    expectGated(await walk(page.request, base, {}));

    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Password', { exact: true }).fill(PASSWORD);
    const mark = outboxMark();
    await slot('/second-step/send-code');
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await dlg.getByLabel('Code from the email').fill(await emailedCode(email, mark));
    await dlg.getByLabel('8-digit code from the call').fill(readOut);
    await slot('/second-step/confirm-reset-code');
    await slot('/second-step/confirm-code');
    await dlg.getByRole('button', { name: 'Continue' }).click();
    await dlg.getByRole('button', { name: 'Create passkey' }).click();
    await expect(dlg).toContainText('Your passkey is set up.');
    await dlg.getByRole('button', { name: 'Done' }).click();
    // Done goes straight to where they asked to go. The offer follows a sign-in, never a set-up (ux-169's ruling, confirmed by the lead).
    await page.waitForURL((u) => u.pathname === '/entities');
    await page.waitForLoadState('networkidle');
    expect(new URL(page.url()).pathname, 'and stays there').toBe('/entities');

    expectOpen(await walk(page.request, base, {}));
    // No page reads entity rows yet, so the seat is read as web would read it: poly_app, entered with this browser's own handle.
    const handle = (await page.context().cookies(base)).find((c) => c.name === '__Host-poly_handle')!.value;
    const seen = must(`BEGIN;\nSELECT * FROM app.enter_session($1) \\bind '${handle}' \\g /dev/null\nSELECT name FROM public.entity WHERE id = '${shared.sharedEntityId}';\nCOMMIT;`, db, { role: 'poly_app' }).rows;
    expect(seen.flat(), 'the shared entity reads again').toContain(shared.sharedEntityName);
    expect(must(`SELECT role::text FROM public.membership WHERE user_id = '${uid}' AND entity_id = '${shared.sharedEntityId}'`, db).rows).toEqual([['viewer']]);
  });
});

test.describe('AC 1 and AC 6: a first set-up on the way from a sign-in', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  // An authenticator app: its user can later sign in without a passkey, which a passkey-only user cannot. The user is one the sign-in
  // sends to set-up, which since POLY-166 is one with a reset pending, so the set-up also takes the read-out code.
  test('Done lands on next and not on the offer; a later sign-in without a passkey, in the same browser, still shows the offer  [red if: the offer follows the set-up, or the set-up silences the offer after later sign-ins]', async ({ page }) => {
    const { db, server } = seed<{ db: string; server: unknown }>('db.json');
    const shared = seed<{ sharedEntityId: string }>('seeds.json');
    process.env.POLY_TEST_SERVER = JSON.stringify(server);
    const { must } = await import('../../../../tests/db/helpers/pg.ts');
    const email = `first-app-${randomBytes(4).toString('hex')}@e2e.test`;
    const uid = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('Fay First', '${email}', true) RETURNING id`, db).rows[0]![0]!;
    must(`INSERT INTO public.account (account_id, provider_id, user_id, password) SELECT '${uid}', 'credential', '${uid}', a.password FROM public.account a JOIN public."user" u ON u.id = a.user_id WHERE u.email = 'ada@e2e.test' AND a.provider_id = 'credential'`, db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${shared.sharedEntityId}', '${uid}', 'viewer')`, db);
    const { asUserSql } = await import('../../../../tests/db/helpers/marker.ts');
    const { operatorReset, ownPerson } = await import('./reset-fixtures.ts');
    ownPerson({ db, must, asUserSql }, uid, 'Fay First');
    const readOut = operatorReset(db, email);

    await signInUi(page, email, PASSWORD, '/entities');
    await page.waitForURL((u) => u.pathname === SETUP && u.searchParams.get('setup') === '1');
    // ?setup=1 opens the dialog once the page runs; the helper must not look before then, or it clicks the button the dialog covers.
    await expect(page.getByRole('dialog')).toBeVisible();
    const { codes } = await enrolByAppToCodes(page, email, readOut);
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('checkbox').check();
    await dlg.getByRole('button', { name: 'Finish' }).click();
    await dlg.getByRole('button', { name: 'Done' }).click();
    await page.waitForURL((u) => u.pathname === '/entities');
    await page.waitForLoadState('networkidle');
    expect(new URL(page.url()).pathname, 'and stays there').toBe('/entities');

    // The next sign-in uses no passkey: the offer follows it. Signed out by dropping the cookies, so the tab and its storage stay.
    await page.context().clearCookies();
    await signInUi(page, email, PASSWORD, '/entities');
    await page.waitForURL((u) => u.pathname === '/sign-in/second-step');
    await page.getByRole('button', { name: /use a backup code/i }).or(page.getByRole('link', { name: /use a backup code/i })).first().click();
    await page.getByLabel('Backup code').fill(codes[0]!);
    await slot('/two-factor/verify-backup-code');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.waitForURL((u) => u.pathname === '/passkey-offer');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Use a passkey on this device?');
  });
});

// ---------------------------------------------------------------- after a provider sign-in (the real-domain stack, providers.ts)
type Stack = { db: string; server: unknown; origins: { on: string; none: string } };
test.describe('after a Google and a GitHub sign-in', () => {
  test.use({ storageState: { cookies: [], origins: [] }, ignoreHTTPSErrors: true });
  const stack = (): Stack => {
    const s = seed<Stack & { error?: string }>('providers.json');
    if (s.error) throw new Error(s.error);
    return s;
  };
  /** A user linked to the provider, seated as viewer on an enrolled owner's shared entity (superuser fixtures), then reset by the operator. */
  async function seatedViewer(provider: 'google' | 'github'): Promise<Identity> {
    process.env.POLY_TEST_SERVER = JSON.stringify(stack().server);
    const { must } = await import('../../../../tests/db/helpers/pg.ts');
    const { seedOwnerEntity } = await import('../../../../tests/db/helpers/invitation.ts');
    const email = `walk-${provider}-${randomBytes(4).toString('hex')}@e2e.test`;
    const identity = { email, verified: true } as Identity;
    const owner = seedOwnerEntity(stack().db);
    const id = must(`INSERT INTO public."user" (name, email, email_verified) VALUES ('Walk Viewer', '${email}', true) RETURNING id`, stack().db).rows[0]![0]!;
    must(`INSERT INTO public.account (account_id, provider_id, user_id, updated_at) VALUES ('${accountIdFor(provider, identity)}', '${provider}', '${id}', now())`, stack().db);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${owner.entityId}', '${id}', 'viewer')`, stack().db);
    const { asUserSql } = await import('../../../../tests/db/helpers/marker.ts');
    const { operatorReset, ownPerson } = await import('./reset-fixtures.ts');
    ownPerson({ db: stack().db, must, asUserSql }, id, 'Walk Viewer');
    operatorReset(stack().db, email);
    return identity;
  }
  async function consent(page: Page, identity: Identity) {
    await page.route(/^https:\/\/(accounts\.google\.com|github\.com)\//, async (route) => {
      const u = new URL(route.request().url());
      const back = `${u.searchParams.get('redirect_uri')}?${new URLSearchParams({ code: codeFor(identity), state: u.searchParams.get('state')! })}`;
      await route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
    });
  }
  for (const [provider, name] of [['google', 'Google'], ['github', 'GitHub']] as const)
    test(`V3 [red]: after a ${name} sign-in a seated viewer lands on the set-up page and every other route sends them there  [red if: a provider sign-in passes the gate]`, async ({ page }) => {
      const identity = await seatedViewer(provider);
      await consent(page, identity);
      const on = stack().origins.on;
      await page.goto(`${on}/sign-in`, { waitUntil: 'load' });
      await slot('B/sign-in/social', 5, SHARED); // the provider stack's own limit, shared with providers.spec (its web does not honour the e2e header)
      await page.getByRole('button', { name: `Continue with ${name}`, exact: true }).click();
      await page.waitForURL((u) => u.pathname === SETUP);
      // The walk goes by node, which knows nothing of the browser's host rule: the proxy is dialled by address, with the browser's cookies.
      const cookie = (await page.context().cookies(on)).map((c) => `${c.name}=${c.value}`).join('; ');
      const api = await playwrightRequest.newContext({ ignoreHTTPSErrors: true });
      try {
        // The proxy (providers.ts) hands the preview `Host: localhost:<port + 1>`, so that is the origin Kit's own form check expects.
        const formOrigin = `http://localhost:${Number(new URL(on).port) + 1}`;
        const answers = await walk(api, `https://127.0.0.1:${new URL(on).port}`, { cookie, host: new URL(on).host, 'x-qa-origin': formOrigin });
        expectGated(answers);
      } finally { await api.dispose(); }
    });
});
