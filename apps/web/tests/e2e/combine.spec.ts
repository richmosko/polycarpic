// POLY-223: combining posted imported entries on the running server. Cases: qa-engineer (lead's pick); fixtures and helpers: frontend-lead
// (combine-fixtures.ts). Every expected word is DESIGN § Combining entries @ f737dba7 (design-system-spec.md, styled-screens/combine-entries.html),
// never the build's. All 22 drawn states run at desktop (1280) and at phone width (390); the two that write use their own books per width.
// A page claim that a write happened is checked against the database too. Titles end [red if: <wrong build>].
import { expect, type Page, type Request } from '@playwright/test';
import { base, seed, test } from './support.ts';
import { ZERO_NOTE } from '../../src/lib/transactions/combine.ts';
import type { Posted, SeededCombine } from './combine-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/rev-${who}.json` });
const ids = () => seed<SeededCombine>('combine.json');

async function rows(sql: string): Promise<string[][]> {
  const s = seed<{ testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  return must(sql, ids().db).rows as string[][];
}
const numberOf = async (entry: string) => (await rows(`SELECT lpad(journal_number::text, 6, '0') FROM public.journal_entry WHERE id = '${entry}'`))[0]![0]!;
const jid = async (p: Posted | string) => `JE-${await numberOf(typeof p === 'string' ? p : p.entry)}`;
/** Each bank row's live entry. */
const liveOf = async (ps: Posted[]) => {
  const all = ps.flatMap((p) => p.rows);
  return (await rows(`SELECT DISTINCT d.entry_id::text FROM public.draft d WHERE d.raw_transaction_id IN ('${all.join("','")}')`)).map((r) => r[0]!);
};
const reversed = async (entry: string) => (await rows(`SELECT count(*)::text FROM public.journal_entry WHERE reverses_entry_id = '${entry}'`))[0]![0] === '1';
const managerLines = (entry: string) =>
  rows(`SELECT l.account_id::text, l.native_amount::text FROM public.journal_line l JOIN public.ledger_account x ON x.id = l.account_id WHERE l.entry_id = '${entry}' AND x.custodial_account_id IS NULL ORDER BY l.line_no`);

async function openPosted(page: Page, entity = ids().entity): Promise<void> {
  await page.goto(`${base}/transactions?entity=${entity}`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('tab', { name: /^Posted/ }).click();
}
const rowOf = (page: Page, entry: string) => page.locator(`[data-entry="${entry}"]`);
const tick = async (page: Page, p: Posted | string) => rowOf(page, typeof p === 'string' ? p : p.entry).first().getByRole('checkbox').check();
const bar = (page: Page) => page.locator('.bulk-bar');
const combineButton = (page: Page) => page.getByRole('button', { name: 'Combine into 1 entry' });
const help = (page: Page) => page.locator('.bulk-help');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Combine entries' });
const post = (page: Page) => dialog(page).getByRole('button', { name: 'Combine', exact: true });
function combines(page: Page): Request[] {
  const seen: Request[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/journal-entries\/combine$/.test(new URL(r.url()).pathname)) seen.push(r);
  });
  return seen;
}
async function openDialog(page: Page, ps: Posted[]): Promise<void> {
  await openPosted(page);
  for (const p of ps) await tick(page, p);
  await combineButton(page).click();
  await expect(dialog(page)).toBeVisible();
}

const WIDTHS = [{ name: 'desktop', width: 1280, height: 800 }, { name: 'phone', width: 390, height: 844 }] as const;
/** At 390 px nothing scrolls sideways (DESIGN: every state at phone width). */
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), 'sideways scroll').toBe(false);
const at = async (page: Page, w: (typeof WIDTHS)[number]) => { await page.setViewportSize({ width: w.width, height: w.height }); };
/** The books a writing case consumes, per width: a second set for phone so neither run reads the other's result. */
const books = (w: (typeof WIDTHS)[number]) => {
  const s = ids() as SeededCombine & { zeroPhone?: Posted[] };
  return w.name === 'desktop' ? { three: s.trio, zero: s.zero } : { three: s.phone, zero: s.zeroPhone! };
};
const CARD = 'Posted transactions, newest bank date first. Rows that share a Journal ID were grouped into one entry. Change a category here, open a Journal ID to correct or ungroup the entry, or select entries of one date to combine them.';

for (const w of WIDTHS) {
  test.describe(`an owner, ${w.name}`, () => {
    test.use(state('owner'));
    test.beforeEach(async ({ page }) => { await at(page, w); });
    test.afterEach(async ({ page }) => { if (w.name === 'phone') await noSideways(page); });

    test(`#posted, #select-one, #select-two, #select-three, #combine, #combine-done (${w.name}): the card line; one entry gives the reason; two and three give the help line; the dialog shows each bank line From its entry, lines netted per category; Combine reverses each, moves every draft to one entry and names them in the toast  [red if: no route, a line not netted, the toast without the write, or a draft left behind]`, async ({ page }) => {
      const { three } = books(w);
      const { coffee, restaurants, groceries } = ids();
      const [a, b, c] = await Promise.all(three.slice(0, 3).map(jid));
      await openPosted(page);
      await expect(page.getByText(CARD)).toBeVisible();
      await tick(page, three[0]!);
      await expect(bar(page)).toContainText('1 selected');
      await expect(help(page)).toContainText('Select at least two entries of one date to combine them.');
      await expect(combineButton(page)).toHaveAttribute('aria-disabled', 'true');
      await expect(combineButton(page)).toHaveAttribute('aria-haspopup', 'dialog');
      await tick(page, three[1]!);
      await expect(bar(page)).toContainText('2 selected');
      await expect(help(page)).toContainText(`Combine into 1 entry: ${a} and ${b} become one entry dated`);
      await expect(help(page)).toContainText('holding both bank transactions; you review it before it posts.');
      if (three.length >= 3) {
        await tick(page, three[2]!);
        await expect(bar(page)).toContainText('3 selected');
        await expect(help(page)).toContainText(`${a}, ${b} and ${c} become one entry dated`);
      }
      // DESIGN 2de93c08: the dock holding the bar is sticky at every width, so the bar or an ancestor sticks
      expect(await bar(page).evaluate((e) => { for (let n: Element | null = e; n; n = n.parentElement) if (/^(sticky|fixed)$/.test(getComputedStyle(n).position)) return true; return false; }), 'the bar sticks to the bottom').toBe(true);
      await combineButton(page).click();
      const d = dialog(page);
      const n = three.length;
      const jids = (await Promise.all(three.map(jid)));
      await expect(d).toContainText(`Combines ${n === 2 ? `${jids[0]} and ${jids[1]}` : `${jids.slice(0, -1).join(', ')} and ${jids.at(-1)}`}`);
      await expect(d).toContainText(`· ${n} entries · ${n} bank transactions ·`);
      await expect(d).toContainText('The bank date. The reversals and the combined entry post on it.');
      for (const [i, id] of jids.entries()) await expect(d.locator('.ml-row.is-bank').nth(i)).toContainText(`From ${id}`);
      await expect(d).toContainText(`Lines 1 ${n === 2 ? "and" : "to"} ${n} are from the bank, so their account, amount and date can’t change.`);
      if (w.name === 'desktop') {
        await expect(d.locator('#cb-desc')).toHaveValue('Blue Bottle Coffee');
        await expect(d.getByRole('combobox', { name: 'Category, line 4' })).toContainText('Coffee shops');
        await expect(d.getByRole('textbox', { name: 'Debit, line 4' })).toHaveValue('12.25');
        await expect(d.getByRole('combobox', { name: 'Category, line 5' })).toContainText('Restaurants');
        await expect(d.getByRole('textbox', { name: 'Debit, line 5' })).toHaveValue('4.25');
        await expect(d).toContainText('Balanced · $16.50');
        await expect(d).toContainText(`Reversals of ${a}, ${b} and ${c}, dated Mar 2: each one’s lines with debit and credit swapped.`);
        await expect(d).toContainText('This combined entry, dated the same, holding the three bank transactions.');
        await expect(d).toContainText('Each bank transaction moves to the combined entry and stays posted; none returns to For review.');
      } else {
        await expect(d).toContainText('This combined entry, dated the same, holding both bank transactions.');
        await expect(d).toContainText('Each bank transaction moves to the combined entry and stays posted; neither returns to For review.');
        await noSideways(page);
      }
      await post(page).click();
      await expect(page.getByRole('status')).toContainText(new RegExp(`Combined ${n === 2 ? `${jids[0]} and ${jids[1]}` : `${a}, ${b} and ${c}`} into JE-\\d{6}; each reversed`));
      for (const p of three) expect(await reversed(p.entry), 'each original reversed').toBe(true);
      const live = await liveOf(three);
      expect(live, 'every bank transaction on one live entry').toHaveLength(1);
      if (w.name === 'desktop') expect(await managerLines(live[0]!)).toEqual([[coffee, '12.2500'], [restaurants, '4.2500']]);
      else expect(await managerLines(live[0]!)).toEqual([[groceries, '23.0000']]);
      await expect(rowOf(page, live[0]!).first().getByText('Combined', { exact: true })).toBeVisible();
      await expect(rowOf(page, live[0]!), 'the rows under one Journal ID').toHaveCount(n);
      for (const p of three) await expect(page.getByRole('checkbox', { name: new RegExp(`^Select ${await jid(p)},`) })).toHaveCount(0);
    });

    test(`#combine-about and #combine-lines (${w.name}): the two (i)s open with their drawn words  [red if: a word differs, or an (i) does not open]`, async ({ page }) => {
      const { pair } = ids();
      await openDialog(page, pair);
      const d = dialog(page);
      await d.getByRole('button', { name: 'About combining these entries' }).click();
      await expect(d).toContainText('Both entries stay in the books. A posted entry is never edited: each one you combine is reversed by a reversal (a reversing entry), and one combined entry (a correcting entry) takes their place, holding all their bank transactions. Each original is then marked Reversed and names the combined entry, and the combined entry names every original. Accountants also call this merging entries.');
      await expect(d).toContainText('The bank transactions move to the combined entry: each stays posted, keeps its account, amount and memo, and never returns to For review.');
      await d.getByRole('button', { name: 'Why the bank lines can’t change' }).click();
      await expect(d).toContainText('Each line is the bank’s record of one transaction: its account, amount, date and memo are what the bank sent. Combining only gathers them into one entry, so every account still matches the bank.');
    });

    test(`#combine-off (${w.name}): a line changed off balance disables Combine with the hint, and nothing is sent  [red if: an unbalanced combine sent]`, async ({ page }) => {
      const { pair } = ids();
      const seen = combines(page);
      await openDialog(page, pair);
      await dialog(page).getByRole('textbox', { name: 'Debit, line 3' }).fill('5.75');
      await expect(dialog(page)).toContainText('Off by $4.25');
      await expect(dialog(page)).toContainText('The lines must add up to the bank’s $30.00. Change an amount or add a line.');
      await expect(post(page)).toHaveAttribute('aria-disabled', 'true');
      await post(page).click({ force: true }); // aria-disabled keeps it pressable: the press must send nothing
      expect(seen).toHaveLength(0);
    });

    test(`#combine-zero (${w.name}): a charge and its refund open with no line of the manager’s and the note; Combine sends lines [] and the entry holds only its bank lines; its popover keeps the Combined form with Ungroup only  [red if: a $0.00 combine refused, a $0.00 line written, or Correct entry offered]`, async ({ page }) => {
      const { zero } = books(w);
      expect(zero, 'a $0.00 pair for this width (fixture)').toBeDefined();
      const seen = combines(page);
      await openDialog(page, zero);
      await expect(dialog(page).getByText(ZERO_NOTE)).toBeVisible();
      expect(ZERO_NOTE).toBe('These bank transactions add up to $0.00, so the combined entry needs no line of yours: its bank lines balance each other. Add a line only to record something more.');
      await expect(dialog(page)).toContainText('Balanced · $0.00');
      await expect(dialog(page)).toContainText('This combined entry, dated the same, holding both bank transactions. It adds up to $0.00, and that is allowed.');
      await expect(post(page)).not.toHaveAttribute('aria-disabled', 'true');
      await post(page).click();
      await expect(page.getByRole('status')).toContainText(/Combined JE-\d{6} and JE-\d{6} into JE-\d{6}; each reversed/);
      expect(JSON.parse(seen[0]!.postData() ?? '{}').lines).toEqual([]);
      const live = await liveOf(zero);
      expect(live).toHaveLength(1);
      expect(await managerLines(live[0]!)).toEqual([]);
      const R = await jid(live[0]!);
      await rowOf(page, live[0]!).first().getByRole('button', { name: R }).click();
      const pop = page.getByRole('dialog', { name: `Journal entry ${R}` });
      await expect(pop.locator('.badge')).toContainText('Combined');
      await expect(pop).toContainText('Combined by');
      await expect(pop.getByRole('button', { name: 'Ungroup' })).toBeVisible();
      await expect(pop.getByRole('button', { name: 'Correct entry' })).toHaveCount(0);
    });

    test(`#combine-done-popover and #original-popover (${w.name}): the combined entry names each original struck with its reversal; an original names the entry it went into and opens it  [red if: the trail is one-sided or names the wrong reversal]`, async ({ page }) => {
      const { done } = ids();
      expect(done.entry, 'the fixture combined its pair (combineImportEntries built)').not.toBeNull();
      const R = await jid(done.entry!);
      const [o1, o2] = await Promise.all(done.originals.map(jid));
      await openPosted(page);
      await rowOf(page, done.entry!).first().getByRole('button', { name: R }).click();
      const pop = page.getByRole('dialog', { name: `Journal entry ${R}` });
      await expect(pop.locator('.badge')).toContainText('Combined');
      await expect(pop).toContainText(new RegExp(`Combined by .+ on .+ · from ${o1} and ${o2}`));
      await expect(pop).toContainText('2 bank transactions');
      await expect(pop).toContainText(new RegExp(`Original entry ${o1} \\(Mar 9\\) — reversed by JE-\\d{6}`));
      await expect(pop).toContainText(new RegExp(`Original entry ${o2} \\(Mar 9\\) — reversed by JE-\\d{6}`));
      await expect(pop.getByRole('button', { name: 'Ungroup' })).toBeVisible();
      await expect(pop.getByRole('button', { name: 'Correct entry' })).toBeVisible();
      await pop.getByRole('link', { name: o2 }).or(pop.getByRole('button', { name: o2 })).first().click();
      const orig = page.getByRole('dialog', { name: `Journal entry ${o2}` });
      await expect(orig).toContainText('Reversed');
      await expect(orig).toContainText(new RegExp(`Reversed by JE-\\d{6} and combined into ${R} with ${o1}, .+, .+\\. Its bank transaction now belongs to ${R}\\.`));
      await orig.getByRole('button', { name: `Open ${R}` }).click();
      await expect(page.getByRole('dialog', { name: `Journal entry ${R}` })).toBeVisible();
    });

    test(`#combine-done (${w.name}): the Combined badge sits on the entry\'s first row only  [red if: every row of the entry carries it] (DESIGN combine-entries.html #combine-done: of the entry\'s rows only the first is badged)`, async ({ page }) => {
      const { done } = ids();
      expect(done.entry, 'the fixture combined its pair').not.toBeNull();
      await openPosted(page);
      const rows = rowOf(page, done.entry!);
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText('Viewer One');
      await expect(rows.nth(0).locator('.badge')).toContainText('Combined');
      await expect(rows.nth(1)).toContainText('Viewer Two');
      await expect(rows.nth(1).getByText('Combined', { exact: true }), 'the second row is not badged').toHaveCount(0);
    });

    test(`#combine-done-popover (${w.name}): no Journal ID in the trail labels breaks across lines  [red if: "JE-" and its digits land on two lines] (DESIGN combine-entries.html #combine-done-popover draws each ID whole)`, async ({ page }) => {
      const { done } = ids();
      const R = await jid(done.entry!);
      await openPosted(page);
      await rowOf(page, done.entry!).first().getByRole('button', { name: R }).click();
      const labels = page.getByRole('dialog', { name: `Journal entry ${R}` }).locator('.trail-label');
      await expect(labels.filter({ hasText: 'Original entry' })).toHaveCount(2);
      const broken = await labels.evaluateAll((els) => {
        const out: string[] = [];
        for (const el of els) {
          const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            for (const m of (n.textContent ?? '').matchAll(/JE-\d{6}/g)) {
              const r = document.createRange();
              r.setStart(n, m.index!); r.setEnd(n, m.index! + m[0].length);
              const tops = new Set([...r.getClientRects()].map((x) => Math.round(x.top)));
              if (tops.size > 1) out.push(m[0]);
            }
          }
        }
        return out;
      });
      expect(broken, 'IDs split across lines').toEqual([]);
    });

    test(`#select-two dock (${w.name}): the bar docks after the list, sticky at the bottom; ticking a row low in the list moves no row and "Combine into 1 entry" is in view, its help line above it  [red if: the bar sits above the list or pushes rows down] (DESIGN combine-entries.html "Where it starts" @ 2de93c08)`, async ({ page }) => {
      await openPosted(page);
      const boxes = page.getByRole('table', { name: 'Posted transactions' }).getByRole('checkbox');
      const last = boxes.last();
      await last.scrollIntoViewIfNeeded();
      const rows = page.locator('.posted-row[data-entry]');
      const tops = async () => rows.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top + window.scrollY)));
      const before = await tops();
      await last.check();
      await expect(bar(page)).toBeVisible();
      expect(await tops(), 'ticking a row moves no row').toEqual(before);
      await expect(combineButton(page)).toBeInViewport();
      const order = await page.evaluate(() => {
        const t = document.querySelector('[role="table"][aria-label="Posted transactions"]')!;
        const b = document.querySelector('.bulk-bar')!;
        return Boolean(t.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      expect(order, 'the bar comes after the list in the DOM').toBe(true);
      const hb = await help(page).boundingBox();
      const bb = await bar(page).boundingBox();
      expect(hb && bb && hb.y + hb.height <= bb.y + 1, 'the help line sits above the bar').toBe(true);
      expect(await bar(page).evaluate((e) => { for (let n: Element | null = e; n; n = n.parentElement) if (getComputedStyle(n).position === 'sticky') return true; return false; }), 'the dock is sticky').toBe(true);
    });

    test(`#select-dates (${w.name}): entries of two dates give the reason and Combine opens nothing  [red if: offered live, or the reason missing]`, async ({ page }) => {
      const { dates } = ids();
      const seen = combines(page);
      await openPosted(page);
      for (const p of dates) await tick(page, p);
      await expect(help(page)).toContainText('Only entries of the same date can be combined. These are from Mar 5 and Mar 6: clear the ones from the other date.');
      await expect(combineButton(page)).toHaveAttribute('aria-disabled', 'true');
      await combineButton(page).click({ force: true });
      await expect(dialog(page)).toHaveCount(0);
      expect(seen).toHaveLength(0);
    });

    test(`#select-hand (${w.name}): an entry by hand beside an imported one gives the reason  [red if: a hand entry offered for combining]`, async ({ page }) => {
      const { hand, manual } = ids();
      await openPosted(page);
      await tick(page, hand);
      await tick(page, manual);
      await expect(help(page)).toContainText(`${await jid(manual)} is an entry by hand, not from a bank transaction, so it can’t be combined. Clear it to combine the others.`);
      await expect(combineButton(page)).toHaveAttribute('aria-disabled', 'true');
    });

    test(`#select-cap (${w.name}): 201 bank transactions in all give the reason  [red if: the cap not checked before the dialog]`, async ({ page }) => {
      const { cap, capEntity } = ids();
      await openPosted(page, capEntity);
      for (const p of cap) await tick(page, p);
      await expect(help(page)).toContainText('These hold 201 bank transactions; up to 200 combine at once. Clear some entries.');
      await expect(combineButton(page)).toHaveAttribute('aria-disabled', 'true');
    });

    test(`#combine-posting (${w.name}): "Combining…" while it runs, Cancel and every field disabled; a second press sends nothing  [red if: a second press can send twice]`, async ({ page }) => {
      const { refused } = ids();
      const seen = combines(page);
      await page.route('**/journal-entries/combine', async (r) => {
        await new Promise((f) => setTimeout(f, 1500));
        await r.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ code: 'combine_entries' }) });
      });
      await openDialog(page, refused);
      await post(page).click();
      await expect(dialog(page).getByRole('button', { name: 'Combining…' })).toBeVisible();
      await expect(dialog(page).locator('#cb-desc')).toBeDisabled();
      await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeDisabled();
      await dialog(page).getByRole('button', { name: 'Combining…' }).click({ force: true });
      await expect(dialog(page).getByRole('alert')).toBeVisible();
      expect(seen).toHaveLength(1);
    });

    test(`#refused-changed (${w.name}): a 409 names who changed which entry and when; Close only; nothing written  [red if: the refusal is silent, or the dialog stays editable]`, async ({ page }) => {
      const { refused } = ids();
      const no = await numberOf(refused[1]!.entry);
      await page.route('**/journal-entries/combine', (r) =>
        r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'already_corrected', journalNumber: String(Number(no)), by: { kind: 'member', name: 'Alex Rivera' }, at: '2026-03-08T21:52:00Z' }) }),
      );
      await openDialog(page, refused);
      await post(page).click();
      const alert = dialog(page).getByRole('alert');
      await expect(alert).toContainText('Not saved.');
      await expect(alert).toContainText(new RegExp(`Alex Rivera changed JE-${no} at .+ \\(corrected, ungrouped or combined it\\), so these entries can’t be combined now\\. Close to see the entries as they are now\\.`));
      await expect(post(page)).toHaveCount(0);
      for (const p of refused) expect(await reversed(p.entry)).toBe(false);
    });

    test(`#refused-generic (${w.name}): a 422 combine_entries shows the generic refusal, Close only  [red if: the refusal names an entry the page cannot know]`, async ({ page }) => {
      const { refused } = ids();
      await page.route('**/journal-entries/combine', (r) => r.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ code: 'combine_entries' }) }));
      await openDialog(page, refused);
      await post(page).click();
      await expect(dialog(page).getByRole('alert')).toContainText('Not saved. This couldn’t be saved, so nothing changed. Close and select the entries again to see them as they are now.');
      await expect(post(page)).toHaveCount(0);
    });

    test(`#refused-network (${w.name}): no answer keeps the fields and brings Combine back  [red if: no answer read as a refusal or a success]`, async ({ page }) => {
      const { refused } = ids();
      await page.route('**/journal-entries/combine', (r) => r.abort());
      await openDialog(page, refused);
      await post(page).click();
      await expect(dialog(page).getByRole('alert')).toContainText('No answer. The server didn’t answer, so we can’t tell whether the entries were combined. Check them on Posted before you try again.');
      await expect(post(page)).toBeVisible();
      await expect(dialog(page).locator('#cb-desc')).toBeEnabled();
    });

    test(`#posted-empty (${w.name}): nothing posted shows the empty state with the combine sentence, and no tick box or bar  [red if: an empty table head]`, async ({ page }) => {
      await openPosted(page, ids().empty);
      await expect(page.getByText('Nothing posted yet')).toBeVisible();
      await expect(page.getByText('Entries appear here once they are posted from For review or by hand. Entries of one date that came from bank transactions can then be combined into one.')).toBeVisible();
      await expect(page.getByRole('checkbox')).toHaveCount(0);
      await expect(bar(page)).toHaveCount(0);
    });
  });

  test.describe(`a viewer, ${w.name}`, () => {
    test.use(state('viewer'));
    test.beforeEach(async ({ page }) => { await at(page, w); });
    test.afterEach(async ({ page }) => { if (w.name === 'phone') await noSideways(page); });

    test(`#viewer and #viewer-combine-popover (${w.name}): no tick box, no bar, the card line ends after "grouped into one entry."; the combined entry names who combined (POLY-198), with no footer  [red if: a viewer can select, or the trail hides the name]`, async ({ page }) => {
      const { done } = ids();
      await openPosted(page);
      await expect(page.getByRole('checkbox')).toHaveCount(0);
      await expect(bar(page)).toHaveCount(0);
      await expect(page.getByText('Posted transactions, newest bank date first. Rows that share a Journal ID were grouped into one entry.', { exact: true })).toBeVisible();
      expect(done.entry, 'the fixture combined its pair (combineImportEntries built)').not.toBeNull();
      const R = await jid(done.entry!);
      await rowOf(page, done.entry!).first().getByRole('button', { name: R }).click();
      const pop = page.getByRole('dialog', { name: `Journal entry ${R}` });
      await expect(pop).toContainText(/Combined by (?!a manager)\S.* on /);
      await expect(pop).not.toContainText('Combined by a manager');
      await expect(pop.getByRole('button', { name: 'Ungroup' })).toHaveCount(0);
      await expect(pop.getByRole('button', { name: 'Correct entry' })).toHaveCount(0);
    });

    test(`#posted-empty for a viewer (${w.name}): "Entries appear here once a manager posts them." and no sentence about combining  [red if: a viewer told to combine]`, async ({ page }) => {
      await openPosted(page, ids().empty);
      await expect(page.getByText('Nothing posted yet')).toBeVisible();
      await expect(page.getByText('Entries appear here once a manager posts them.')).toBeVisible();
      await expect(page.getByText(/combined/)).toHaveCount(0);
    });
  });
}
