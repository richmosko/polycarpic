// POLY-225: header search on the running server (DESIGN design-system-spec.md § Search and styled-screens/search.html; ruling.md §4, §5 and
// the §6 clarifications @ b27425256; security.md SC4, SC5). Texts are DESIGN's; roles are § Search's Accessibility paragraph (a combobox
// controlling a listbox of options in groups labelled by their headings). The people and books are search-fixtures.ts's: no other spec signs
// in as them or lists their entities, so every count here is that file's. Titles end [red if: <wrong build>].
import { expect, type Locator, type Page } from '@playwright/test';
import { base, readLog, seed, sleep, test } from './support.ts';
import type { SeededSearch } from './search-fixtures.ts';

const state = (who: 'owner' | 'viewer' | 'single') => ({ storageState: `tests/e2e/.auth/srch-${who}.json` });
const S = () => seed<SeededSearch>('search.json');
const SEARCH_PATH = '/api/v1/me/search';
const isSearch = (url: string) => new URL(url).pathname === SEARCH_PATH;
const apos = (t: string) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[’']/g, '.').replace(/[“”"]/g, '.'));

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Search' });
const field = (page: Page) => dialog(page).getByRole('combobox');
const results = (page: Page) => dialog(page).getByRole('listbox', { name: 'Results' });
const group = (page: Page, heading: RegExp) => results(page).getByRole('group', { name: heading });
const optionsIn = (g: Locator) => g.getByRole('option');

async function home(page: Page): Promise<void> {
  await page.goto(`${base}/dashboard`);
  await page.waitForLoadState('networkidle');
}
/** Opens the dialog the way the width offers: the sidebar row, or the phone's top-row button. */
async function open(page: Page): Promise<void> {
  const w = page.viewportSize()!.width;
  if (w > 760) await page.locator('#app-sidebar').getByRole('button', { name: /^Search/ }).click();
  else await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
}
/**
 * DESIGN § Search: the foot names "the entity selector's labels in its order". Read from the shell's own selector (the top row's menu
 * "Entities"), never from the dialog: each item's first line is its label.
 */
async function selectorLabels(page: Page): Promise<string[]> {
  await page.getByTestId('top-row').locator('button[aria-haspopup="menu"]').first().click();
  const items = page.getByRole('menu', { name: 'Entities' }).getByRole('menuitemradio');
  await expect(items.first()).toBeVisible();
  const labels = (await items.locator('span.truncate').allInnerTexts()).map((t) => t.trim());
  await page.keyboard.press('Escape');
  await expect(items.first()).toBeHidden();
  return labels;
}
/** "Searching Mosko (Person), Mosko household and Family Trust" (DESIGN § Search). */
const scopeOf = (labels: readonly string[]) => `Searching ${labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`}`;
/** Types q and waits for its answer: the request goes out after the debounce, so "not busy" alone can pass before it is sent. */
async function find(page: Page, q: string): Promise<void> {
  const answered = page.waitForResponse((r) => isSearch(r.url()) && (r.request().postDataJSON() as { q?: string } | null)?.q === q, { timeout: 10_000 });
  await field(page).fill(q);
  await answered;
  await expect(results(page)).not.toHaveAttribute('aria-busy', 'true', { timeout: 10_000 });
}
/** Every search request a page sends, with how many were outstanding at once. */
/**
 * POLY-244 item 8: search fetches in flight as the page itself sees them, counted where the page aborts them. The page aborts the previous
 * fetch and sends the next one in the same task; Playwright reports the aborted request's `requestfailed` and the next `request` 0 to 2 ms
 * apart and in either order, so a count built on those events reads 2 now and then (CI run 50014414929) though the page never had two.
 * Here a fetch stops counting at its signal's abort event (synchronous, before the next fetch is sent) or when it settles.
 */
async function pageInFlight(page: Page, path: string): Promise<() => Promise<number>> {
  await page.evaluate((p) => {
    const s = ((window as any).__inFlight = { out: 0, max: 0 });
    const f = window.fetch.bind(window);
    window.fetch = (input: any, init?: any) => {
      if (!String(input?.url ?? input).includes(p)) return f(input, init);
      let open = true;
      const end = () => { if (open) { open = false; s.out--; } };
      s.out++;
      s.max = Math.max(s.max, s.out);
      init?.signal?.addEventListener('abort', end);
      const r = f(input, init);
      r.then(end, end);
      return r;
    };
  }, path);
  return () => page.evaluate(() => (window as any).__inFlight.max as number);
}

function watchSearch(page: Page): { sent: string[]; failed: string[]; statuses: number[]; maxOutstanding: () => number } {
  const sent: string[] = [];
  const failed: string[] = [];
  const statuses: number[] = [];
  let out = 0;
  let max = 0;
  page.on('request', (r) => { if (isSearch(r.url())) { sent.push(r.postData() ?? ''); out++; max = Math.max(max, out); } });
  page.on('requestfinished', async (r) => { if (isSearch(r.url())) { out--; statuses.push((await r.response())?.status() ?? 0); } });
  page.on('requestfailed', (r) => { if (isSearch(r.url())) { out--; failed.push(r.failure()?.errorText ?? ''); } });
  return { sent, failed, statuses, maxOutstanding: () => max };
}

for (const [label, viewport] of [['1280', { width: 1280, height: 900 }], ['390', { width: 390, height: 844 }]] as const) {
  test.describe(`search at ${label}`, () => {
    test.use({ ...state('owner'), viewport });

    test(`#closed and #open: the trigger opens the dialog; nothing typed shows the hint and the scope; one character sends nothing  [red if: no trigger, or a request under two characters]`, async ({ page }) => {
      await home(page);
      if (viewport.width > 760) {
        const row = page.locator('#app-sidebar').getByRole('button', { name: /^Search/ });
        await expect(row).toHaveAttribute('aria-haspopup', 'dialog');
        await expect(row).toHaveAttribute('aria-keyshortcuts', /Meta\+K/);
        await expect(row).toHaveAttribute('aria-keyshortcuts', /Control\+K/);
      } else {
        await expect(page.getByRole('button', { name: 'Search', exact: true })).toHaveAttribute('aria-haspopup', 'dialog');
      }
      const labels = await selectorLabels(page);
      expect(labels, 'fixture: the owner holds Works, Trust, Holdings and her own Person').toHaveLength(4);
      const watch = watchSearch(page);
      await open(page);
      await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
      await expect(dialog(page).getByText(scopeOf(labels), { exact: true }), 'the foot before any answer: the selector\'s labels in its order').toBeVisible();
      await expect(dialog(page).getByText('Find an account or a transaction', { exact: true })).toBeVisible();
      await expect(dialog(page).getByText(apos("Type an account's name or number, or a payee, description, memo or Journal ID. Transactions waiting for review are found too."))).toBeVisible();
      const scope = dialog(page).getByText(/^Searching /);
      for (const n of [S().names.works, S().names.trust, S().names.holdings]) await expect(scope).toContainText(n);
      await field(page).pressSequentially('b');
      await sleep(600);
      expect(watch.sent, 'one character: nothing is sent').toEqual([]);
      if (viewport.width <= 760) {
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      } else {
        await page.keyboard.press('Escape');
      }
      await expect(dialog(page)).toBeHidden();
    });

    test(`#results: "bank" lists Accounts, Posted entries and Not posted yet, each row naming its entity; nothing else in a group  [red if: a group is missing or a row lacks its entity]`, async ({ page }) => {
      await home(page);
      const labels = await selectorLabels(page);
      await open(page);
      await find(page, 'bank');
      await expect(dialog(page).getByText(scopeOf(labels), { exact: true }), 'the foot after the answer: the selector\'s labels in its order').toBeVisible();
      const acc = group(page, /^Accounts/);
      const posted = group(page, /^Posted entries/);
      const waiting = group(page, /^Not posted yet/);
      // a custodial account's type in words (DESIGN: "1100-001 · Checking ··4821 · Bank Y"), never the stored key
      await expect(acc.getByRole('option', { name: /Bank Y checking/ })).toContainText('Checking ··4821 · Bank Y');
      await expect(acc.getByRole('option', { name: /Bank Y credit card/ })).toContainText('Credit card ··0917 · Bank Y');
      await expect(acc).not.toContainText('credit_card');
      await expect(acc).not.toContainText(/·\s*checking\s··/);
      await expect(posted).toContainText('2');
      await expect(optionsIn(posted)).toHaveCount(2);
      await expect(optionsIn(waiting)).toHaveCount(3);
      for (const [name, entity] of [['Bank Y checking', S().names.works], ['Bank Y credit card', S().names.works], ['Bank Z checking', S().names.trust], ['Bank fees', S().names.holdings]]) {
        await expect(acc.getByRole('option', { name: new RegExp(`${name}.*in ${entity}$`) })).toHaveCount(1);
      }
      await expect(acc.getByRole('option', { name: /Bank Y checking/ })).toContainText('··4821');
      await expect(acc.getByRole('option', { name: /Bank Z checking/ })).toContainText('··7710');
      // Posted newest first: Bank Y (Sep 10) then Grocery Co (Aug 28), whose memo matched, shown in quotes
      await expect(optionsIn(posted).nth(0)).toContainText('Bank Y');
      await expect(optionsIn(posted).nth(1)).toContainText('Grocery Co');
      await expect(optionsIn(posted).nth(1)).toContainText(apos('“paid from the bank card by mistake”'));
      await expect(optionsIn(posted).nth(0)).toContainText(`JE-${S().bankPosted[0]!.journalNumber!.padStart(6, '0')}`);
      // Not posted yet newest first: Bank Y (Sep 12), Transfer to Bank Z (Sep 11), Bank Z (Sep 10, Seeker Trust)
      await expect(optionsIn(waiting).nth(0)).toContainText('For review');
      await expect(optionsIn(waiting).nth(0)).toContainText('no Journal ID yet');
      await expect(optionsIn(waiting).nth(1)).toContainText(apos("bank's category Transfer"));
      await expect(optionsIn(waiting).nth(2)).toHaveAccessibleName(new RegExp(`in ${S().names.trust}$`));
      // the matched text is marked
      await expect(results(page).locator('mark').first()).toBeVisible();
    });

    test(`#journal-id: "je-<n>" finds that entry alone under Journal entry  [red if: the Journal ID is searched as a word]`, async ({ page }) => {
      await home(page);
      await open(page);
      const n = S().grocery.journalNumber!;
      await find(page, `je-${n}`);
      const j = group(page, /^Journal entry/);
      await expect(optionsIn(j)).toHaveCount(1);
      await expect(optionsIn(j).first()).toContainText('Grocery Co');
      await expect(optionsIn(j).first()).toContainText(`JE-${n.padStart(6, '0')}`);
      await expect(results(page).getByRole('group')).toHaveCount(1);
    });

    test(`#no-match: "yacht" shows the drawn text, no button  [red if: an empty list or another text]`, async ({ page }) => {
      await home(page);
      await open(page);
      await find(page, 'yacht');
      await expect(dialog(page).getByText(apos('Nothing matches “yacht”'))).toBeVisible();
      await expect(dialog(page).getByText('Search looks at account names and numbers, and at the payee, description and memo of every transaction, posted or waiting for review.')).toBeVisible();
      await expect(dialog(page).getByRole('button', { name: 'Try again' })).toHaveCount(0);
    });

    test(`#long and #show-all: Cobalt shows 5 of 7 accounts and 8 of 55 entries with Show rows; Show more lists 50 with the narrowing line  [red if: caps, Show texts or the line differ]`, async ({ page }) => {
      await home(page);
      await open(page);
      await find(page, 'cobalt');
      const acc = group(page, /^Accounts/);
      const posted = group(page, /^Posted entries/);
      const waiting = group(page, /^Not posted yet/);
      await expect(optionsIn(acc).filter({ hasNotText: /^Show/ })).toHaveCount(5);
      await expect(acc.getByRole('option', { name: 'Show all 7 accounts' })).toBeVisible();
      await expect(acc).toContainText('7');
      await expect(posted.getByRole('option', { name: 'Show more posted entries' })).toBeVisible();
      await expect(posted).toContainText('55');
      await expect(optionsIn(waiting)).toHaveCount(3);
      await posted.getByRole('option', { name: 'Show more posted entries' }).click();
      await expect(optionsIn(posted).filter({ hasText: 'Cobalt Mart' })).toHaveCount(50);
      await expect(dialog(page).getByText('Showing the newest 50 of 55. Add a word, or search by Journal ID, to narrow it.')).toBeVisible();
      await acc.getByRole('option', { name: 'Show all 7 accounts' }).click();
      await expect(optionsIn(acc).filter({ hasText: 'Cobalt' })).toHaveCount(7);
    });

    test(`#loading: a slow first answer shows skeleton rows after 300 ms and "Searching…"; a later keystroke keeps the previous results  [red if: no busy state, or results cleared while typing]`, async ({ page }) => {
      await home(page);
      await page.route(`**${SEARCH_PATH}`, async (r) => { await sleep(1500); await r.continue(); });
      await open(page);
      await field(page).fill('cobalt');
      await expect(results(page)).toHaveAttribute('aria-busy', 'true');
      await expect(dialog(page).getByRole('status')).toContainText('Searching…');
      await expect(optionsIn(group(page, /^Posted entries/)).first()).toContainText('Cobalt Mart', { timeout: 10_000 });
      await field(page).pressSequentially(' mart');
      await sleep(400);
      await expect(optionsIn(group(page, /^Posted entries/)).first(), 'the previous results stay while the next query runs').toContainText('Cobalt Mart');
      await page.unroute(`**${SEARCH_PATH}`);
    });

    test(`#error: a dropped connection, a 503 and a 429 each show "Search didn't finish" with Try again, which reruns  [red if: no error state, or Try again does not resend]`, async ({ page }) => {
      await home(page);
      await open(page);
      for (const fail of ['abort', 503, 429] as const) {
        await page.route(`**${SEARCH_PATH}`, (r) => (fail === 'abort' ? r.abort('connectionreset') : r.fulfill({ status: fail, contentType: 'application/json', body: JSON.stringify({ code: fail === 503 ? 'busy' : 'too_many' }) })));
        await field(page).fill(`bank ${fail === 'abort' ? 'y' : fail === 503 ? 'z' : 'fees'}`.slice(0, 6));
        const alert = dialog(page).getByRole('alert');
        await expect(alert).toContainText(apos("Search didn't finish"));
        await expect(dialog(page).getByText(apos("The connection dropped or the server didn't answer. Your search is still in the box."))).toBeVisible();
        await page.unroute(`**${SEARCH_PATH}`);
        const watch = watchSearch(page);
        await dialog(page).getByRole('button', { name: 'Try again' }).click();
        await expect.poll(() => watch.sent.length).toBe(1);
        await expect(alert).toBeHidden();
      }
    });

    test(`opening a result: an account opens its register; a posted bank row Transactions › Posted; a row not posted yet For review  [red if: a link is wrong]`, async ({ page }) => {
      for (const [q, heading, pattern] of [
        ['bank y checking', /^Accounts/, new RegExp(`/general-ledger/accounts/${S().bankAccounts.checking}\\?entity=${S().works}`)],
        ['seekvault', /^Posted entries/, new RegExp(`/transactions\\?entity=${S().works}&posted=${S().canary.raw}`)],
        ['transfer to bank', /^Not posted yet/, new RegExp(`/transactions\\?entity=${S().works}&review=${S().bankWaiting[1]!.raw}`)],
      ] as const) {
        await home(page);
        await open(page);
        await find(page, q);
        await optionsIn(group(page, heading)).first().click();
        await expect(page).toHaveURL(pattern);
      }
    });
  });
}

test.describe('keys (1280)', () => {
  test.use({ ...state('owner'), viewport: { width: 1280, height: 900 } });
  test('Ctrl or Meta + K opens from any page; ↓ moves the active row (aria-activedescendant); Enter opens it  [red if: no shortcut or no keyboard path]', async ({ page }) => {
    await page.goto(`${base}/transactions?entity=${S().works}`);
    await page.waitForLoadState('networkidle');
    await page.keyboard.press('ControlOrMeta+k');
    await expect(dialog(page)).toBeVisible();
    await expect(field(page)).toBeFocused();
    await find(page, 'bank');
    await expect(field(page), 'the first row is active').toHaveAttribute('aria-activedescendant', /.+/);
    const first = (await field(page).getAttribute('aria-activedescendant'))!;
    await expect(page.locator(`[id="${first}"]`)).toHaveAttribute('role', 'option');
    await page.keyboard.press('ArrowDown');
    await expect(field(page), '↓ moves the active row').not.toHaveAttribute('aria-activedescendant', first);
    await page.keyboard.press('ArrowUp');
    await expect(field(page), '↑ moves it back').toHaveAttribute('aria-activedescendant', first);
    await find(page, 'seekvault');
    await expect(field(page)).toHaveAttribute('aria-activedescendant', /.+/);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`posted=${S().canary.raw}`));
  });
});

test.describe('#single-entity and #viewer', () => {
  test.describe('one seat', () => {
    test.use({ ...state('single'), viewport: { width: 1280, height: 900 } });
    test('a person with one seat sees no entity names; the scope names the one entity  [red if: entity names shown]', async ({ page }) => {
      await home(page);
      await open(page);
      await find(page, 'bank');
      await expect(dialog(page).getByText(`Searching ${S().names.solo}`, { exact: true }) /* DESIGN § Search @ e63f42b7c: one seat is named plainly, no (Person) */).toBeVisible();
      const rows = results(page).getByRole('option');
      expect(await rows.count()).toBeGreaterThan(0);
      for (const r of await rows.all()) await expect(r).not.toContainText(S().names.solo);
    });
  });
  test.describe('a viewer', () => {
    test.use({ ...state('viewer'), viewport: { width: 1280, height: 900 } });
    test('a viewer sees the same rows, the masked number ··7710, and the rows not posted yet  [red if: a viewer sees less or more]', async ({ page }) => {
      await home(page);
      await open(page);
      await find(page, 'bank');
      await expect(group(page, /^Accounts/).getByRole('option', { name: /Bank Z checking/ })).toContainText('··7710');
      await expect(optionsIn(group(page, /^Not posted yet/))).toHaveCount(3);
      await expect(optionsIn(group(page, /^Posted entries/))).toHaveCount(2);
      await expect(results(page)).not.toContainText(S().names.holdings);
    });
  });
});

test.describe('SC4: the query text stays in the request body', () => {
  test.use({ ...state('owner'), viewport: { width: 1280, height: 900 } });
  test('the field has autocomplete off, no name, and sits in no form; "seekvault" reaches no URL, storage, history state or title at any step, results to back  [red if: a replaceState with ?q=, or a stored query]', async ({ page }) => {
    const CANARY = /seekvault/i;
    const urls: string[] = [];
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) urls.push(f.url()); });
    page.on('request', (r) => { if (r.isNavigationRequest() || r.method() === 'GET') urls.push(r.url()); });
    await home(page);
    await open(page);
    await expect(field(page)).toHaveAttribute('autocomplete', 'off');
    expect(await field(page).getAttribute('name')).toBeNull();
    expect(await field(page).evaluate((el) => el.closest('form') === null)).toBe(true);
    const leaks = async (step: string) => {
      const s = await page.evaluate(() => ({
        href: decodeURIComponent(location.href), title: document.title, history: JSON.stringify(history.state ?? null),
        local: JSON.stringify(Object.entries(localStorage)), session: JSON.stringify(Object.entries(sessionStorage)),
      }));
      for (const [k, v] of Object.entries(s)) expect(v, `${step}: ${k}`).not.toMatch(CANARY);
    };
    await find(page, 'seekvault');
    await expect(optionsIn(group(page, /^Posted entries/))).toHaveCount(1);
    await leaks('results shown');
    await optionsIn(group(page, /^Posted entries/)).first().click();
    await expect(page).toHaveURL(/posted=/);
    await leaks('result opened');
    await page.goBack();
    await page.waitForLoadState('networkidle');
    await leaks('back');
    for (const u of urls) expect(decodeURIComponent(u), 'no URL carried the query').not.toMatch(CANARY);
  });
});

test.describe('SC5 (c): typing and two tabs show no error', () => {
  test.use({ ...state('owner'), viewport: { width: 1280, height: 900 } });
  test('12 characters at 30 ms: at most one request outstanding, at most one sent for the burst (200 ms debounce), no error shown  [red if: a request per keystroke or an error for an aborted fetch]', async ({ page }) => {
    await home(page);
    await open(page);
    const watch = watchSearch(page);
    await field(page).pressSequentially('cobalt depot', { delay: 30 });
    await expect(optionsIn(group(page, /^Not posted yet/))).toHaveCount(3, { timeout: 10_000 });
    expect(watch.maxOutstanding()).toBeLessThanOrEqual(1);
    expect(watch.sent.length, 'one request for a 12-character burst').toBe(1);
    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  });
  test('slow answers while typing: each new query aborts the previous fetch, never more than one outstanding, and no error shows  [red if: an aborted fetch shows the error state]', async ({ page }) => {
    await home(page);
    await page.route(`**${SEARCH_PATH}`, async (r) => { await sleep(700); await r.continue().catch(() => {}); });
    await open(page);
    const inFlight = await pageInFlight(page, SEARCH_PATH);
    const watch = watchSearch(page);
    for (const part of ['co', 'b', 'a', 'l', 't']) { await field(page).pressSequentially(part); await sleep(260); }
    await expect(optionsIn(group(page, /^Posted entries/)).first()).toContainText('Cobalt Mart', { timeout: 15_000 });
    expect(await inFlight(), 'search fetches in flight at once, counted in the page').toBe(1);
    expect(watch.sent.length, 'a fetch for each pause in the typing').toBeGreaterThan(1);
    expect(watch.failed.length, 'earlier fetches were aborted').toBeGreaterThan(0);
    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
    await page.unroute(`**${SEARCH_PATH}`);
  });
  test('two tabs of one account searching at once both get their answer, no error; the server never answers 429 or 5xx  [red if: the second tab is refused]', async ({ page, context }) => {
    const second = await context.newPage();
    const logBefore = readLog('web.log').length;
    const watches = [watchSearch(page), watchSearch(second)];
    await Promise.all([home(page), home(second)]);
    await Promise.all([open(page), open(second)]);
    await Promise.all([field(page).pressSequentially('cobalt', { delay: 30 }), field(second).pressSequentially('cobalt', { delay: 30 })]);
    for (const p of [page, second]) {
      await expect(optionsIn(group(p, /^Posted entries/)).first()).toContainText('Cobalt Mart', { timeout: 15_000 });
      await expect(dialog(p).getByRole('alert')).toHaveCount(0);
    }
    for (const w of watches) expect(w.statuses.filter((s) => s !== 200)).toEqual([]);
    // the measurement the ruling asks for (§6 clarification): how many queued requests left as aborted in this run
    const lines = readLog('web.log').slice(logBefore).split('\n').filter((l) => l.includes('"search.done"'));
    test.info().annotations.push({ type: 'search.done aborted', description: String(lines.filter((l) => l.includes('"aborted"')).length) });
    for (const l of lines) expect(l).not.toMatch(/cobalt/i);
    await second.close();
  });
});
