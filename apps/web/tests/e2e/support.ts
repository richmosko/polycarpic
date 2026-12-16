// Shared by the POLY-150 specs. Plain node ESM (the e2e server runs under node), so imports carry their .ts extension.
//  - the delivery stand-in's outbox (R4): codeFor() reads the line written after a send, by the user's own email;
//  - the seeds serve.ts writes to .auth/ (mode 0600);
//  - slot()/quiet(): the sign-in service rate-limits per path, 5 a minute, for the ONE address every browser request shares (R8). The limit is
//    real in e2e and is never raised, forged or reset. Specs take a slot before the click that fires a limited call, and wait if the bucket is
//    full: BetterAuth's window is quiet-period shaped (a bucket that reached 5 reopens 60 s after its LAST call), and slot() mirrors that
//    in a ledger file shared by every worker.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test as playwrightTest, type Locator, type Page } from '@playwright/test';
import { totp } from '../../../../tests/db/helpers/totp.ts';
import { ICONS } from '../../src/lib/shell/icons.ts';
import { addressFor, E2E_ADDRESS_HEADER } from './client-address.ts';

// POLY-143 form A: every test has its own client address, sent as a header on its browser's requests; the preview proxy (vite.config.ts, e2e only)
// turns it into the address the sign-in service sees. The limit itself is unchanged: 5 a minute per address, and slot() keys its ledger the same way.
// A spec that must use the one shared address (rate-limit.spec.ts, the forged-address test) takes `test` from @playwright/test or passes SHARED.
export const SHARED = 'shared';
let currentAddress = SHARED;
let testCounter = 0;
export const test = playwrightTest.extend<{ e2eAddress: string; e2eClientAddress: void }>({
  e2eAddress: async ({}, use, testInfo) => { await use(addressFor(testInfo.workerIndex, testCounter++)); },
  e2eClientAddress: [async ({ context, browser, e2eAddress }, use) => {
    // Every context of this test sends the header: the default one, and the ones a spec opens with browser.newContext.
    const open = browser.newContext.bind(browser);
    browser.newContext = (options = {}) => open({ ...options, extraHTTPHeaders: { [E2E_ADDRESS_HEADER]: e2eAddress, ...options.extraHTTPHeaders } });
    await context.setExtraHTTPHeaders({ [E2E_ADDRESS_HEADER]: e2eAddress });
    currentAddress = e2eAddress;
    try { await use(); } finally { currentAddress = SHARED; browser.newContext = open; }
  }, { auto: true }],
});

/** The running test's full title (file › describe › test), for the wait record; null outside a test (the leg check fails a line with no title). */
const currentTitle = (): string | null => { try { return playwrightTest.info().titlePath.join(' › '); } catch { return null; } };

/** The tests that wait on a limiter slot on purpose (R3.5 closing makes six begin calls from one address), byTitle (full title → reason), plus byPrefix for the provider stacks' shared bucket: expected-waits.json.
 *  infra/ci/slot-waits.mjs fails the leg on a wait line whose title is missing and matches no byTitle key or byPrefix entry (S2). */
export { default as EXPECTED_WAITS } from './expected-waits.json' with { type: 'json' };

export const base = `http://localhost:${process.env.E2E_PORT ?? 4173}`;
export const PASSWORD = 'e2e correct horse battery staple';
export const AUTH_DIR = join(dirname(fileURLToPath(import.meta.url)), '.auth');
export const seed = <T = any>(name: string): T => JSON.parse(readFileSync(join(AUTH_DIR, name), 'utf8')) as T;
export const readLog = (name: 'web.log' | 'auth.log'): string => readFileSync(join(AUTH_DIR, name), 'utf8');
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const OUTBOX = join(AUTH_DIR, 'outbox.jsonl');
const lines = (): { email: string; code: string }[] => (existsSync(OUTBOX) ? readFileSync(OUTBOX, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
/** How many codes the stand-in has written so far: take it before the send, pass it to codeFor. */
export const outboxMark = (): number => lines().length;
/** The code the stand-in wrote for `email` after `mark`; polls up to 10 s. A spec reads only its own user's line (the code is not derivable from the database). */
export async function codeFor(email: string, mark: number): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const hit = lines().slice(mark).find((l) => l.email.toLowerCase() === email.toLowerCase());
    if (hit) return hit.code;
    await sleep(100);
  }
  throw new Error(`no emailed code for ${email} in the outbox after line ${mark}`);
}
export const allEmailedCodes = (): string[] => lines().map((l) => l.code);

// ---- the shared limiter ledger ------------------------------------------------------------------------------------------------------
const LEDGER = join(AUTH_DIR, 'limiter.json');
const LOCK = join(AUTH_DIR, 'limiter.lock');
const REOPEN_MS = 68_000; // BetterAuth's window is 60 s since the last counted call. The slot is taken before the click and the request leaves a little later (a passkey prompt, a page load), so the margin is 8 s, not 1
async function withLock<T>(fn: () => T): Promise<T> {
  for (let i = 0; ; i++) {
    try { mkdirSync(LOCK); break; } catch { if (i > 3000) { rmSync(LOCK, { recursive: true, force: true }); } await sleep(10); }
  }
  try { return fn(); } finally { rmSync(LOCK, { recursive: true, force: true }); }
}
type Bucket = { count: number; last: number };
const read = (): Record<string, Bucket> => (existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : {});
/** Reserve one call on `path` (e.g. '/sign-in/email'), waiting while the bucket is full. Call it immediately before the action that sends it. */
export async function slot(path: string, max = 5, address = currentAddress): Promise<void> {
  const key = `${address}|${path}`;
  let waited = 0;
  for (;;) {
    const wait = await withLock(() => {
      const all = read();
      const b = all[key] ?? { count: 0, last: 0 };
      const now = Date.now();
      if (now - b.last >= REOPEN_MS) b.count = 0;
      if (b.count >= max) return b.last + REOPEN_MS - now;
      all[key] = { count: b.count + 1, last: now };
      writeFileSync(LEDGER, JSON.stringify(all));
      return 0;
    });
    if (wait <= 0) { if (waited > 0) appendFlow('slot-waits.jsonl', { title: currentTitle(), address, path, waitedMs: waited }); appendFlow('slot-calls.jsonl', { path, at: Date.now() }); return; }
    waited += Math.min(wait, 5000);
    await sleep(Math.min(wait, 5000));
  }
}
/** Wait until `path`'s bucket is empty (the rate-limit spec needs all six calls in one window), then take the whole window: no other spec may call it meanwhile. */
export async function quiet(path: string): Promise<void> {
  for (;;) {
    const wait = await withLock(() => {
      const b = read()[`${SHARED}|${path}`]; // the shared address's bucket: the rate-limit spec's
      const now = Date.now();
      return b ? Math.max(0, b.last + REOPEN_MS - now) : 0;
    });
    if (wait <= 0) return;
    await sleep(Math.min(wait, 5000));
  }
}
export const noteCall = async (path: string): Promise<void> => withLock(() => { const all = read(); const key = `${SHARED}|${path}`; const b = all[key] ?? { count: 0, last: 0 }; all[key] = { count: b.count + 1, last: Date.now() }; writeFileSync(LEDGER, JSON.stringify(all)); });

// ---- UI helpers ---------------------------------------------------------------------------------------------------------------------
/** The plain sign-in form (the page is POLY-139's, unchanged here). Takes a slot first. */
export async function signInUi(page: Page, email: string, password: string, next = '/dashboard', address = currentAddress): Promise<void> {
  await page.goto(`${base}/sign-in?next=${encodeURIComponent(next)}`);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await slot('/sign-in/email', 5, address);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}
/**
 * POLY-169 R1.3: a sign-in that used no passkey stops at the offer. This asserts it did, then declines, so the caller can assert where
 * `next` really goes. A destination assertion made without this passes vacuously: the offer is already on our origin and off /sign-in.
 */
export async function pastOffer(page: Page, timeout = 30_000): Promise<void> {
  await page.waitForURL((u) => u.pathname === '/passkey-offer', { timeout });
  await page.getByRole('button', { name: 'Not now', exact: true }).or(page.getByRole('link', { name: 'Not now', exact: true })).click();
  await page.waitForURL((u) => u.pathname !== '/passkey-offer', { timeout });
}
export const cookieNames =async (page: Page): Promise<string[]> => (await page.context().cookies()).map((c) => c.name);

/** Every URL the page requests, so a spec can assert none carries a secret (R10). */
export function watchUrls(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  return urls;
}
/** Nothing the browser can persist or show again holds `needles`: storage, cookies, IndexedDB names, history state, the URL, every request URL (R10, RC3). */
export async function expectNoSecretsKept(page: Page, urls: string[], needles: string[], where: string): Promise<void> {
  const kept = await page.evaluate(async () => {
    const dbs = (await (indexedDB as any).databases?.().catch(() => [])) ?? [];
    return JSON.stringify({ ls: { ...localStorage }, ss: { ...sessionStorage }, cookie: document.cookie, hist: history.state, url: location.href, idb: dbs.map((d: any) => d.name) });
  });
  for (const n of needles) {
    expect(kept, `${where}: browser storage, cookie, history or URL holds a secret`).not.toContain(n);
    for (const u of urls) expect(u, `${where}: a request URL carries a secret`).not.toContain(n);
  }
}
export const appendFlow = (name: string, v: unknown): void => { mkdirSync(AUTH_DIR, { recursive: true }); appendFileSync(join(AUTH_DIR, name), `${JSON.stringify(v)}\n`, { mode: 0o600 }); };
export const flows = (name: string): any[] => (existsSync(join(AUTH_DIR, name)) ? readFileSync(join(AUTH_DIR, name), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

// ---- the set-up flow (R3), by what the screen says (DESIGN second-step-setup.html) ---------------------------------------------------
// Selector contract for the build: labels and button names as DESIGN has them; `data-testid="totp-key"` on the typed-out key and
// `data-testid="backup-code"` on each of the ten codes (DESIGN draws both but names no hook).

/** Opens the set-up dialog if it is not already open (the gate's `?setup=1` opens it on load; Settings has a button). */
export async function openSetup(page: Page): Promise<Locator> {
  const dlg = page.getByRole('dialog');
  if (!(await dlg.isVisible().catch(() => false))) await page.getByRole('button', { name: 'Set up multi-factor authentication' }).first().click();
  await expect(dlg).toBeVisible();
  return dlg;
}

/** Any non-GET request to web's own origin that is not /api/auth/* (R3.0, G1): the dialog posts by fetch to the service only. */
export function watchWebWrites(page: Page): string[] {
  const bad: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin === new URL(base).origin && r.method() !== 'GET' && !u.pathname.startsWith('/api/auth/')) bad.push(`${r.method()} ${u.pathname}`); });
  return bad;
}

/** In the dialog: password, emailed code, password again, TOTP: stops with the ten codes on screen. Returns the key and the codes. */
export async function enrolByAppToCodes(page: Page, email: string, readOut?: string): Promise<{ key: string; codes: string[] }> {
  const dlg = await openSetup(page);
  await dlg.getByLabel('Password', { exact: true }).fill(PASSWORD);
  const mark = outboxMark();
  await slot('/second-step/send-code');
  await dlg.getByRole('button', { name: 'Continue' }).click();
  const code = await codeFor(email, mark);
  await dlg.getByLabel('Code from the email').fill(code);
  // After an operator reset the same step also takes the code read out on the call.
  if (readOut !== undefined) {
    await dlg.getByLabel('8-digit code from the call').fill(readOut);
    await slot('/second-step/confirm-reset-code');
  }
  await slot('/second-step/confirm-code');
  await dlg.getByRole('button', { name: 'Continue' }).click();
  await dlg.getByRole('radio', { name: /authenticator app/i }).click(); // Passkey leads since POLY-169, so the app is chosen
  await dlg.getByLabel('Your password, again').fill(PASSWORD); // step 3 asks it again for /two-factor/enable (R3.3), then shows the QR code
  await dlg.getByRole('button', { name: 'Show the QR code' }).click();
  const key = ((await dlg.getByTestId('totp-key').textContent()) ?? '').replace(/\s/g, '');
  expect(key, 'the typed-out key').toMatch(/^[A-Z2-7]{16,}$/);
  await dlg.getByLabel('Enter the 6-digit code it shows').fill(totp(key));
  await slot('/two-factor/verify-totp');
  await dlg.getByRole('button', { name: 'Turn on multi-factor authentication' }).click();
  await expect(dlg.getByTestId('backup-code')).toHaveCount(10);
  const codes = (await dlg.getByTestId('backup-code').allTextContents()).map((c) => c.trim());
  return { key, codes };
}

/** The read-out code serve.ts got from the user's operator reset, with its 30 minutes starting now: the seed runs before the build. */
export async function readOutFor(key: string, email: string): Promise<string> {
  const { db, server } = seed<{ db: string; server: unknown }>('db.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(server);
  const { must } = await import('../../../../tests/db/helpers/pg.ts');
  must(`UPDATE app.reset_code SET expires_at = now() + interval '30 minutes' WHERE user_id = (SELECT id FROM public."user" WHERE email = '${email.replace(/'/g, "''")}')`, db);
  return seed<Record<string, string>>('reset-codes.json')[key]!;
}

/**
 * The step-up stamp (what Confirm it's you leaves), written to the user's sessions at the moment a spec needs it, never in the seed: the seed runs
 * before `vite build`, and the stamp lasts 5 minutes (POLY-137 R8; seceng verdict follow-up 12). A spec that takes over 5 minutes to reach its
 * action fails, as it should.
 */
export async function stampStepUp(email: string): Promise<void> {
  const { db, server } = seed<{ db: string; server: unknown }>('db.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(server);
  const { must } = await import('../../../../tests/db/helpers/pg.ts');
  must(`UPDATE public.session SET recent_auth_at = now() WHERE user_id = (SELECT id FROM public."user" WHERE email = '${email.replace(/'/g, "''")}')`, db);
}

/**
 * POLY-177: which icon (by its name in lib/shell/icons.ts) the first svg inside `where` draws, read from the shapes it holds; null if none matches.
 * The icon component sets no name attribute, so a class check would pass a build that draws the wrong shape.
 */
export async function iconIn(where: Locator): Promise<string | null> {
  const drawn = await where.locator('svg').first().evaluate((svg) => Array.from(svg.children).map((c) => [c.tagName.toLowerCase(), Object.fromEntries(Array.from(c.attributes).map((a) => [a.name, a.value]))]));
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const [name, shapes] of Object.entries(ICONS)) {
    const want = (shapes as { t: string; a: Record<string, string> }[]).map((s) => [s.t, s.a]);
    if (same(want.map(([t, a]) => [t, Object.entries(a as object).sort()]), (drawn as [string, Record<string, string>][]).map(([t, a]) => [t, Object.entries(a).sort()]))) return name;
  }
  return null;
}

/**
 * POLY-209 ruling §5: a grouped picker opens on closed group headers, and options show only once something is typed (or a group opens).
 * The search box takes focus as the picker opens, so this types the longest literal run of an option's name pattern (word starts match,
 * DESIGN § Chart templates @ f0bd8d48). Call it after the click that opens the picker and before the option is read or clicked.
 */
export const searchFor = (re: RegExp | string): string => {
  const src = typeof re === 'string' ? re : re.source;
  const runs = src.replace(/\\[dswbDSWB]/g, ' ').replace(/\\(.)/g, '$1').split(/[.*+?^${}()|[\]]+/).map((s) => s.trim()).filter((s) => /[A-Za-z]/.test(s));
  return runs.sort((a, b) => b.length - a.length)[0] ?? '';
};
export async function typeToFind(page: Page, re: RegExp | string): Promise<void> {
  const text = searchFor(re);
  if (!text) throw new Error(`typeToFind: no literal text in ${String(re)}`);
  await page.keyboard.type(text);
}
/** POLY-209 (DESIGN § Chart templates): a chart opens with every account that has accounts under it closed. Opens them all, when there are any. */
export async function expandAll(page: Page): Promise<void> {
  const b = page.getByRole('button', { name: 'Expand all', exact: true });
  if (await b.count()) await b.first().click();
}
