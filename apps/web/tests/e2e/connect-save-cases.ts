// POLY-253d: New connection and Change accounts… press Save. Declared from connections.spec.ts (imported there), never a spec of its own: that file's
// "switched off" tests retire the server's key for a moment, and every test that opens New connection must run in the same worker, one after another.
// Formerly connect-save.spec.ts. (DESIGN 0.64.0 § 5.19, styled-screens/connections.html #map-attach, #map-create, #map-type-missing,
// #map-create-none, #map-partial, #change-create). Names are the seam pins (process/cairn/reviews/POLY-253/seams.md § 4). One entity per test
// (connect-save-fixtures.ts). Titles end [red if: <mutation>].
import { expect, type Browser, type BrowserContext, type Locator, type Page, type Request } from '@playwright/test';
import { longDate } from '../../src/lib/transactions/format';
import { base, seed, stampStepUp, test } from './support.ts';
import { MANY, SAVE_ENTITIES, saveEmail, type SaveKey, type SeededSave } from './connect-save-fixtures.ts';

const ids = () => seed<SeededSave>('connect-save.json');
const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/conn-${who}.json` });
/** Each Save test signs in as its own entity's manager (connect-save-fixtures.ts): the map route's 10-a-minute limit is per user. */
const opened: BrowserContext[] = [];
async function as(browser: Browser, key: SaveKey): Promise<Page> {
  await stampStepUp(saveEmail(key));
  const context = await browser.newContext({ storageState: `tests/e2e/.auth/save-${key}.json` });
  opened.push(context);
  return context.newPage();
}
// A context outlives its test unless closed (the browser is the worker's): a page left open keeps polling and takes the failure snapshot of the next test.
test.afterEach(async () => { for (const c of opened.splice(0)) await c.close(); });
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
const dayAfter = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
const PERSONA_DEPTH = 730; // seams § 1: every persona declares 730 days

async function sql(statement: string): Promise<string[][]> {
  const s = seed<{ db: string; testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  return must(statement, s.db).rows;
}

type Sent = { method: string; path: string; body: unknown };
function record(page: Page): Sent[] {
  const sent: Sent[] = [];
  page.on('request', (r: Request) => {
    const path = new URL(r.url()).pathname;
    if ((r.method() === 'PATCH' && /\/provider-accounts\//.test(path)) || (r.method() === 'POST' && /\/custodial-accounts$/.test(path))) sent.push({ method: r.method(), path, body: r.postDataJSON() });
  });
  return sent;
}
/** POLY-221 C1: a card that adds an account sends one PATCH { create, feedStart } (no POST); these are the create bodies, in order. */
const creates = (xs: Sent[]): unknown[] =>
  xs.filter((s) => s.method === 'PATCH' && typeof s.body === 'object' && s.body !== null && 'create' in s.body).map((s) => (s.body as { create: unknown }).create);
const createdNames = (xs: Sent[]): string[] => creates(xs).map((c) => (c as { name: string }).name).sort();

/** Opens New connection on `key`'s entity, picks `provider`, and waits for the map step. Returns the dialog and the link's account ids by name. */
async function toMap(page: Page, key: SaveKey, provider: 'Persona 1' | 'Fake source'): Promise<{ dialog: Locator; pa: Record<string, string> }> {
  await page.goto(`${base}/custodial-accounts/connections?entity=${ids()[key]}`);
  await page.getByRole('button', { name: 'New connection' }).first().click();
  await page.getByRole('radio', { name: new RegExp(provider) }).click();
  const linked = page.waitForResponse((r) => r.request().method() === 'POST' && /\/connections$/.test(new URL(r.url()).pathname));
  await page.getByRole('button', { name: 'Continue' }).click();
  const body = (await (await linked).json()) as { accounts: { id: string; name: string }[] };
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeVisible();
  return { dialog, pa: Object.fromEntries(body.accounts.map((a) => [a.name, a.id])) };
}

const card = (dialog: Locator, name: string) => dialog.getByRole('group', { name: new RegExp(`^${name}`) });
const choiceOf = (c: Locator, key: SaveKey) => c.getByRole('combobox', { name: `Where it goes in ${SAVE_ENTITIES[key]}` });
const earliest = (c: Locator) => c.getByRole('checkbox', { name: 'Earliest available date' });
const feedStart = (c: Locator) => c.getByLabel('Feed start', { exact: true });
const selected = (c: Locator, key: SaveKey) => choiceOf(c, key).locator('option:checked');
const custodialId = async (entity: string, name: string) => (await sql(`SELECT id FROM public.custodial_account WHERE entity_id = '${entity}' AND name = '${name}'`))[0]?.[0];
const openFeed = async (entity: string, custodial: string) =>
  (await sql(`SELECT starts_on::text FROM public.custodial_feed_current WHERE entity_id = '${entity}' AND custodial_account_id = '${custodial}' AND ends_on IS NULL`)).map((r) => r[0]);

test.describe('New connection: Save', () => {

  test('attach: Everyday Checking starts on Save Checking ··4417 with Earliest available date checked and the date today less 730 days; Save sends that feedStart and opens the feed  [red if: Save sends no feedStart (the POLY-253 fault), or the checkbox default is wrong]', async ({ browser }) => {
    const page = await as(browser, 'attach');
    const sent = record(page);
    const { dialog, pa } = await toMap(page, 'attach', 'Persona 1');
    const chk = card(dialog, 'Everyday Checking');
    await expect(selected(chk, 'attach')).toHaveText('Save Checking ··4417');
    await expect(earliest(chk)).toBeChecked();
    await expect(earliest(chk)).toBeEnabled();
    await expect(feedStart(chk)).toBeDisabled();
    await expect(feedStart(chk)).toHaveValue(daysAgo(PERSONA_DEPTH));
    for (const other of ['High-Yield Savings', 'Rewards Visa', 'Brokerage Cash']) await choiceOf(card(dialog, other), 'attach').selectOption({ label: 'Not tracked' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(/Couldn.t save/)).toHaveCount(0);
    const entity = ids().attach;
    const target = await custodialId(entity, 'Save Checking');
    const patch = sent.find((s) => s.path.endsWith(`/provider-accounts/${pa['Everyday Checking']}`));
    expect(patch?.body).toEqual({ custodialAccountId: target, feedStart: daysAgo(PERSONA_DEPTH) });
    expect(creates(sent), 'nothing created').toEqual([]);
    expect(sent.filter((s) => s.method === 'POST'), 'no POST: C1 creates through the map').toEqual([]);
    expect(await openFeed(entity, target!)).toEqual([daysAgo(PERSONA_DEPTH)]);
  });

  test('an account with an entry by hand: the checkbox is unchecked and disabled, the date the day after that entry and editable; Save sends it  [red if: an account with entries is offered the earliest available date]', async ({ browser }) => {
    const page = await as(browser, 'hand');
    const sent = record(page);
    const { dialog, pa } = await toMap(page, 'hand', 'Persona 1');
    const chk = card(dialog, 'Everyday Checking');
    await expect(selected(chk, 'hand')).toHaveText('Hand Checking ··4417');
    await expect(earliest(chk)).not.toBeChecked();
    await expect(earliest(chk)).toBeDisabled();
    await expect(feedStart(chk)).toBeEnabled();
    const start = dayAfter(ids().handDate);
    await expect(feedStart(chk)).toHaveValue(start);
    for (const other of ['High-Yield Savings', 'Rewards Visa', 'Brokerage Cash']) await choiceOf(card(dialog, other), 'hand').selectOption({ label: 'Not tracked' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    const patch = sent.find((s) => s.path.endsWith(`/provider-accounts/${pa['Everyday Checking']}`));
    expect(patch?.body).toEqual({ custodialAccountId: await custodialId(ids().hand, 'Hand Checking'), feedStart: start });
  });

  test('create and attach: with no custodial account every card starts on Create new account, nothing is written before Save, and Save adds four accounts from the feed (one renamed) and opens their feeds  [red if: Create is missing, something is written before Save, or a created account is not linked]', async ({ browser }) => {
    const page = await as(browser, 'create');
    const sent = record(page);
    const entity = ids().create;
    const { dialog } = await toMap(page, 'create', 'Persona 1');
    await expect(dialog.getByText(`${SAVE_ENTITIES.create} has no custodial account yet. Each account starts on Create new account. Choose Not tracked for any you don’t want to import.`)).toBeVisible();
    const names = ['Everyday Checking', 'High-Yield Savings', 'Rewards Visa', 'Brokerage Cash'];
    for (const n of names) {
      await expect(selected(card(dialog, n), 'create')).toHaveText('Create new account');
      await expect(earliest(card(dialog, n))).toBeChecked();
    }
    await expect(dialog.getByText('4 of 4 tracked · 4 new')).toBeVisible();
    const visa = card(dialog, 'Rewards Visa');
    await visa.getByRole('button', { name: 'Edit' }).click();
    await expect(visa.getByRole('textbox', { name: 'Name' })).toHaveValue('Rewards Visa');
    await expect(visa.getByLabel('Last 4')).toHaveValue('3096');
    await expect(visa.getByLabel('Institution')).toHaveValue('Persona 1');
    await expect(visa.getByRole('combobox', { name: 'Account type' }).locator('option:checked')).toHaveText('Credit card');
    await visa.getByRole('textbox', { name: 'Name' }).fill('Family Visa');
    expect(await sql(`SELECT count(*)::text FROM public.custodial_account WHERE entity_id = '${entity}'`), 'nothing written before Save').toEqual([['0']]);
    expect(sent).toEqual([]);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Persona 1 connected: 4 accounts tracked, 4 added to Custodial Accounts.')).toBeVisible();
    const posts = creates(sent);
    expect(sent.filter((s) => s.method === 'POST'), 'no POST: C1 creates through the map').toEqual([]);
    expect(posts).toEqual(expect.arrayContaining([
      { name: 'Everyday Checking', institution: 'Persona 1', accountType: 'checking', numberLast4: '4417' },
      { name: 'High-Yield Savings', institution: 'Persona 1', accountType: 'savings', numberLast4: '8820' },
      { name: 'Family Visa', institution: 'Persona 1', accountType: 'credit_card', numberLast4: '3096' },
      { name: 'Brokerage Cash', institution: 'Persona 1', accountType: 'brokerage', numberLast4: '7712' },
    ]));
    expect(posts).toHaveLength(4);
    for (const n of ['Everyday Checking', 'High-Yield Savings', 'Family Visa', 'Brokerage Cash']) {
      const id = await custodialId(entity, n);
      expect(id, `${n} was added`).toBeTruthy();
      expect(await openFeed(entity, id!), `${n}'s feed is open`).toEqual([daysAgo(PERSONA_DEPTH)]);
    }
  });

  test('a refused card beside a saved one: the saved card stays saved, the refusals name their accounts; a create whose answer was lost is sent again and adds nothing twice (POLY-221 C1)  [red if: a refusal hides the saved rows, or the second Save creates the account again]', async ({ browser }) => {
    const page = await as(browser, 'partial');
    const sent = record(page);
    const entity = ids().partial;
    const { dialog, pa } = await toMap(page, 'partial', 'Persona 1');
    await expect(selected(card(dialog, 'Everyday Checking'), 'partial')).toHaveText('Partial Checking ··4417');
    await choiceOf(card(dialog, 'Brokerage Cash'), 'partial').selectOption({ label: 'Not tracked' });
    // The server's refusals are the db tests'; here the window's handling: feed_open on the attach, and (POLY-221 C1) Rewards Visa's create-and-map
    // committed on the server with its answer lost on the way back: the request goes through, the window is told 500.
    let visaFailed = false;
    await page.route(`**/provider-accounts/${pa['Everyday Checking']}`, (r) => r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'feed_open' }) }));
    await page.route(`**/provider-accounts/${pa['Rewards Visa']}`, async (r) => {
      if (visaFailed) return r.continue();
      visaFailed = true;
      const committed = await r.fetch();
      expect(committed.status(), 'the server committed the create-and-map').toBe(200);
      return r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal' }) });
    });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByRole('alert').filter({ hasText: '1 of 3 saved' })).toBeVisible();
    await expect(card(dialog, 'Everyday Checking').getByRole('alert')).toContainText('Partial Checking was not linked. It took a feed from another connection after this opened, and an account takes one feed at a time.');
    // design.md C1 create_failed (1bfc5ec20): a lost answer cannot say whether the account was added; the row stays on Create new account
    await expect(card(dialog, 'Rewards Visa').getByRole('alert')).toContainText('Rewards Visa may not have been added. The server didn’t confirm the save, so it may or may not have gone through. Press Save again: if it was added, it is kept as it is and not added twice.');
    await expect(selected(card(dialog, 'Rewards Visa'), 'partial')).toHaveText('Create new account');
    const savings = card(dialog, 'High-Yield Savings');
    await expect(savings.getByText(`Added and linked. Feed start ${longDate(daysAgo(PERSONA_DEPTH))}.`)).toBeVisible();
    await expect(savings.getByText(`History is still arriving from ${longDate(daysAgo(PERSONA_DEPTH))}.`)).toBeVisible();
    await expect(choiceOf(savings, 'partial')).toHaveCount(0);
    await expect(dialog.getByText('3 of 4 tracked · 2 still to save')).toBeVisible();
    const visaId = await custodialId(entity, 'Rewards Visa');
    expect(visaId, 'the lost answer\'s account exists on the server').toBeTruthy();

    await page.unroute(`**/provider-accounts/${pa['Everyday Checking']}`);
    const before = sent.length;
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    const second = sent.slice(before);
    expect(second.filter((s) => s.method === 'POST'), 'no POST').toEqual([]);
    expect(second.map((s) => s.path.split('/').pop()).sort(), 'only the two cards still to save; a saved card is not sent again').toEqual([pa['Everyday Checking'], pa['Rewards Visa']].sort());
    expect(createdNames(second), 'the lost create is sent again, the same body').toEqual(['Rewards Visa']);
    expect(await sql(`SELECT custodial_account_id::text FROM public.provider_account WHERE id = '${pa['Rewards Visa']}'`), 'mapped to the one account').toEqual([[visaId]]);
    expect(await sql(`SELECT name, count(*)::text FROM public.custodial_account WHERE entity_id = '${entity}' GROUP BY name ORDER BY name`)).toEqual([['High-Yield Savings', '1'], ['Partial Checking', '1'], ['Rewards Visa', '1']]);
  });

  test('a provider that declares no depth: the checkbox is unchecked and disabled and the date 30 days back, editable; a created account with no type sent waits on Choose a type and nothing is sent  [red if: a depth or a type is guessed]', async ({ browser }) => {
    const page = await as(browser, 'nodepth');
    const sent = record(page);
    const { dialog, pa } = await toMap(page, 'nodepth', 'Fake source');
    const chk = card(dialog, 'Fake Checking');
    await expect(selected(chk, 'nodepth')).toHaveText('Nodepth Checking ··0001');
    await expect(earliest(chk)).not.toBeChecked();
    await expect(earliest(chk)).toBeDisabled();
    await expect(feedStart(chk)).toBeEnabled();
    await expect(feedStart(chk)).toHaveValue(daysAgo(30));
    const sav = card(dialog, 'Fake Savings');
    await expect(selected(sav, 'nodepth')).toHaveText('Create new account');
    await expect(earliest(sav)).toBeDisabled();
    await expect(feedStart(sav)).toHaveValue(daysAgo(30));
    await expect(sav.getByRole('combobox', { name: 'Account type' }).locator('option:checked')).toHaveText('Choose a type');
    await choiceOf(card(dialog, 'Fake Card'), 'nodepth').selectOption({ label: 'Not tracked' });
    // Save carries aria-disabled while a type is missing; it is still pressable (DESIGN #map-type-missing marks the field when pressed), so the click is forced.
    await dialog.getByRole('button', { name: 'Save' }).click({ force: true });
    await expect(sav.getByText('Choose the account type.')).toBeVisible();
    await expect(dialog.getByText('Choose an account type for Fake Savings to save.')).toBeVisible();
    expect(sent, 'nothing is sent while a type is missing').toEqual([]);
    await sav.getByRole('combobox', { name: 'Account type' }).selectOption({ label: 'Savings' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    expect(sent.find((s) => s.path.endsWith(`/provider-accounts/${pa['Fake Checking']}`))?.body).toEqual({ custodialAccountId: await custodialId(ids().nodepth, 'Nodepth Checking'), feedStart: daysAgo(30) });
    expect(creates(sent)).toEqual([{ name: 'Fake Savings', institution: 'Fake source', accountType: 'savings', numberLast4: '0002' }]);
  });
});

test.describe('New connection: a Not tracked card that fails', () => {
  test('names its provider account in the lead’s words, the other cards stay saved, and the second Save sends only that card  [red if: the refusal is blank, or saved cards are sent again]', async ({ browser }) => {
    const page = await as(browser, 'untrack');
    const sent = record(page);
    const { dialog, pa } = await toMap(page, 'untrack', 'Persona 1');
    for (const n of ['High-Yield Savings', 'Rewards Visa', 'Brokerage Cash']) await choiceOf(card(dialog, n), 'untrack').selectOption({ label: 'Not tracked' });
    let failed = false;
    await page.route(`**/provider-accounts/${pa['Brokerage Cash']}`, (r) => {
      if (failed) return r.continue();
      failed = true;
      return r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal' }) });
    });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(card(dialog, 'Brokerage Cash').getByRole('alert')).toHaveText('Brokerage Cash wasn’t saved as Not tracked. Try again.');
    const before = sent.length;
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    expect(sent.slice(before).map((s) => s.path.split('/').pop()), 'only the failed card is sent again').toEqual([pa['Brokerage Cash']]);
    expect(sent.slice(before)[0]!.body).toEqual({ custodialAccountId: null });
  });
});

test.describe('New connection: a 429 in the middle of a Save', () => {
  test('stops the Save at the 429: the card before it stays saved, nothing more is sent, the rest say why, and the next Save adds nothing twice  [red if: the Save goes on after a 429, or a second Save creates an account again]', async ({ browser }) => {
    const page = await as(browser, 'limit');
    const sent = record(page);
    const entity = ids().limit;
    const { dialog, pa } = await toMap(page, 'limit', 'Persona 1');
    const NAMES = ['Everyday Checking', 'High-Yield Savings', 'Rewards Visa', 'Brokerage Cash'];
    for (const n of NAMES) await expect(selected(card(dialog, n), 'limit')).toHaveText('Create new account');
    await page.route(`**/provider-accounts/${pa['High-Yield Savings']}`, (r) => r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ code: 'too_many' }) }));
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByRole('alert').filter({ hasText: '1 of 4 saved' })).toBeVisible();
    // Card order: Everyday Checking is created and linked in one PATCH; High-Yield Savings' create-and-map answers 429 (nothing made), and nothing after it is sent.
    expect(sent.map((x) => `${x.method} ${x.path.split('/').pop()}`)).toEqual([`PATCH ${pa['Everyday Checking']}`, `PATCH ${pa['High-Yield Savings']}`]);
    expect(createdNames(sent)).toEqual(['Everyday Checking', 'High-Yield Savings']);
    await expect(card(dialog, 'Everyday Checking').getByText(`Added and linked. Feed start ${longDate(daysAgo(PERSONA_DEPTH))}.`)).toBeVisible();
    for (const n of ['High-Yield Savings', 'Rewards Visa', 'Brokerage Cash'])
      await expect(card(dialog, n).getByRole('alert'), n).toHaveText(`${n} wasn’t saved: too many changes in one minute. Wait a minute, then press Save again.`);
    await expect(dialog.getByText('4 of 4 tracked · 3 still to save')).toBeVisible();
    expect(await sql(`SELECT name FROM public.custodial_account WHERE entity_id = '${entity}' ORDER BY name`)).toEqual([['Everyday Checking']]);

    await page.unroute(`**/provider-accounts/${pa['High-Yield Savings']}`);
    const before = sent.length;
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    const second = sent.slice(before);
    expect(createdNames(second), 'only the three never added are created').toEqual(['Brokerage Cash', 'High-Yield Savings', 'Rewards Visa']);
    expect(second.filter((x) => x.method === 'PATCH').map((x) => x.path.split('/').pop()).sort(), 'Everyday Checking is not sent again').toEqual([pa['High-Yield Savings'], pa['Rewards Visa'], pa['Brokerage Cash']].sort());
    expect(await sql(`SELECT name, count(*)::text FROM public.custodial_account WHERE entity_id = '${entity}' GROUP BY name ORDER BY name`)).toEqual(NAMES.slice().sort().map((n) => [n, '1']));
    for (const n of NAMES) expect(await openFeed(entity, (await custodialId(entity, n))!), n).toEqual([daysAgo(PERSONA_DEPTH)]);
  });
});

test.describe('New connection: Save again on an account already added and linked (POLY-221 C1)', () => {
  test('a lost answer, then another feed start and Save: 409 already_linked reads as saved with the stored start and the note; All 4 saved (every row counts, Not tracked included), Close only; one account  [red if: the window reads already_linked as a refusal, or a second account is made]', async ({ browser }) => {
    const page = await as(browser, 'linked');
    const sent = record(page);
    const entity = ids().linked;
    const { dialog, pa } = await toMap(page, 'linked', 'Persona 1');
    for (const n of ['High-Yield Savings', 'Rewards Visa', 'Brokerage Cash']) await choiceOf(card(dialog, n), 'linked').selectOption({ label: 'Not tracked' });
    const chk = card(dialog, 'Everyday Checking');
    await expect(selected(chk, 'linked')).toHaveText('Create new account');
    let lost = false;
    await page.route(`**/provider-accounts/${pa['Everyday Checking']}`, async (r) => {
      if (lost) return r.continue();
      lost = true;
      const committed = await r.fetch();
      expect(committed.status(), 'the server committed the create-and-map').toBe(200);
      return r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'internal' }) });
    });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(chk.getByRole('alert')).toContainText('Everyday Checking may not have been added.');
    const stored = daysAgo(PERSONA_DEPTH);
    expect(await openFeed(entity, (await custodialId(entity, 'Everyday Checking'))!), 'the first Save went through').toEqual([stored]);
    await earliest(chk).uncheck();
    await feedStart(chk).fill(daysAgo(100));
    const before = sent.length;
    await dialog.getByRole('button', { name: 'Save' }).click();
    const again = sent.slice(before);
    expect(again.map((s) => (s.body as { feedStart?: string }).feedStart), 'the second Save sends the new start').toEqual([daysAgo(100)]);
    const note = chk.getByTestId('already-linked');
    await expect(note).toHaveAttribute('role', 'note');
    await expect(note).toHaveText(new RegExp(`^\\s*Everyday Checking was already added and linked\\. An earlier Save went through, so nothing was added twice and nothing changed\\. Its feed start stays ${longDate(stored)}\\. To change it, use Move feed start… on its card in Custodial Accounts\\.\\s*$`));
    await expect(note.getByRole('link', { name: 'Custodial Accounts' })).toHaveAttribute('href', /\/custodial-accounts/);
    await expect(dialog, 'the window stays open so the note is read').toBeVisible();
    const top = dialog.getByRole('status').filter({ hasText: 'All 4 saved' });
    await expect(top).toContainText('One account was already saved, so it stays as it was; its row says what that means.');
    await expect(top).toBeFocused();
    await expect(dialog.getByText('1 of 4 tracked · all saved')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Save' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Close', exact: true }).last()).toBeVisible();
    expect(await sql(`SELECT name, count(*)::text FROM public.custodial_account WHERE entity_id = '${entity}' GROUP BY name`), 'one account').toEqual([['Everyday Checking', '1']]);
    expect(await openFeed(entity, (await custodialId(entity, 'Everyday Checking'))!), 'the start is unchanged').toEqual([stored]);
  });
});

test.describe('Change accounts…: Create', () => {
  test('offers Create new account, preselected with no custodial account, and Save adds the account and opens its feed  [red if: Change accounts… has no Create]', async ({ browser }) => {
    const page = await as(browser, 'change');
    const sent = record(page);
    const { change: entity, changeConnection } = ids();
    await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
    await page.locator(`section[aria-labelledby="conn-${changeConnection}"]`).getByRole('button', { name: 'Change accounts…' }).click();
    const dialog = page.getByRole('dialog');
    const sav = card(dialog, 'High-Yield Savings');
    await expect(selected(sav, 'change')).toHaveText('Create new account');
    await expect(earliest(sav)).toBeChecked();
    await expect(feedStart(sav)).toHaveValue(daysAgo(PERSONA_DEPTH));
    await sav.getByRole('combobox', { name: 'Account type' }).selectOption({ label: 'Savings' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
    expect(creates(sent)).toEqual([{ name: 'High-Yield Savings', institution: 'Persona 1', accountType: 'savings', numberLast4: '8820' }]);
    const id = await custodialId(entity, 'High-Yield Savings');
    expect(await openFeed(entity, id!)).toEqual([daysAgo(PERSONA_DEPTH)]);
  });
});

test.describe('Change accounts…: twelve accounts in one Save', () => {
  test('twelve cards on Create save in one press: twelve accounts added, twelve feeds opened, no request refused  [red if: the map limit refuses a bank of eleven or more (the old 10 a minute)]', async ({ browser }) => {
    const page = await as(browser, 'many');
    const sent = record(page);
    const statuses: number[] = [];
    page.on('response', (r) => { if (r.request().method() === 'PATCH' || (r.request().method() === 'POST' && /\/custodial-accounts$/.test(new URL(r.url()).pathname))) statuses.push(r.status()); });
    const { many: entity, manyConnection } = ids();
    await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
    await page.locator(`section[aria-labelledby="conn-${manyConnection}"]`).getByRole('button', { name: 'Change accounts…' }).click();
    const dialog = page.getByRole('dialog');
    for (const l of MANY) await expect(selected(card(dialog, `Many Account ${l}`), 'many')).toHaveText('Create new account');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });
    expect(creates(sent)).toHaveLength(MANY.length);
    expect(sent.filter((x) => x.method === 'PATCH')).toHaveLength(MANY.length);
    expect(statuses.filter((x) => x >= 400), 'no request refused').toEqual([]);
    for (const l of MANY) {
      const id = await custodialId(entity, `Many Account ${l}`);
      expect(id, `Many Account ${l} was added`).toBeTruthy();
      expect(await openFeed(entity, id!)).toEqual([daysAgo(PERSONA_DEPTH)]);
    }
  });
});

test.describe('the viewer', () => {
  test.use(state('viewer'));
  test('sees the connection with no Change accounts…, no New connection, no choice, no Feed start and no Create  [red if: a viewer is drawn a control of the window]', async ({ page }) => {
    const { change: entity, changeConnection } = ids();
    await page.goto(`${base}/custodial-accounts/connections?entity=${entity}`);
    await expect(page.locator(`section[aria-labelledby="conn-${changeConnection}"]`)).toBeVisible();
    await expect(page.getByRole('button', { name: /Change accounts|New connection|Unlink/ })).toHaveCount(0);
    await expect(page.getByRole('combobox')).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Earliest available date' })).toHaveCount(0);
    await expect(page.getByText('Create new account')).toHaveCount(0);
  });
});
