// POLY-219: correcting an imported entry on the running server (DESIGN styled-screens/correct-imported.html, spec § Correcting an imported entry
// @ 23945081; ruling §4, §6, §8.5–§8.7, Addendum 1 SC7 and SC12; seceng's SC7 keyboard case). Accessible names are frontend-lead's seam
// (temp seam file, 2026-12-13), the texts the spec's. Apostrophes are matched with `.`, so a straight or a typographic one both pass. The books are
// correct-fixtures.ts's (Correct Trust: the review owner's, the review viewer a viewer); each test that changes an entry has its own.
// Every page claim is checked against the database too (§8.5, §8.6): a toast alone passes a wrong build. Titles end [red if: <wrong build>].
import { expect, type Page, type Request } from '@playwright/test';
import { base, seed, sleep, test, typeToFind } from './support.ts';
import type { Posted, SeededCorrect } from './correct-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/rev-${who}.json` });
const ids = () => seed<SeededCorrect>('correct.json');
// the drawn copy with either apostrophe; any run of whitespace matches one space (the rendered text breaks lines inside a sentence)
const apos = (t: string) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[’']/g, '.').replace(/ /g, '\\s+'));
const CONFIRM_DELAY_MS = 600;

async function rows(sql: string): Promise<string[][]> {
  const s = seed<{ testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  return must(sql.replaceAll('$ENTITY', ids().entity), ids().db).rows as string[][];
}
/** The live entry of a bank row, its marker, what it replaces, and whether E is reversed. */
async function afterOf(p: Posted): Promise<{ live: string; marker: string; replaces: string; reversed: boolean }> {
  const r = await rows(`SELECT d.entry_id, coalesce(j.source_ref, ''), coalesce(j.replaces_entry_id::text, ''),
      EXISTS (SELECT 1 FROM public.journal_entry v WHERE v.reverses_entry_id = '${p.entry}')::text
    FROM public.draft d JOIN public.journal_entry j ON j.id = d.entry_id WHERE d.raw_transaction_id = '${p.rows[0]}'`);
  return { live: r[0]![0]!, marker: r[0]![1]!, replaces: r[0]![2]!, reversed: r[0]![3] === 'true' };
}
const numberOf = async (entry: string) => (await rows(`SELECT lpad(journal_number::text, 6, '0') FROM public.journal_entry WHERE id = '${entry}'`))[0]![0]!;
async function openPosted(page: Page): Promise<void> {
  await page.goto(`${base}/transactions?entity=${ids().entity}`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('tab', { name: /^Posted/ }).click();
}
const rowOf = (page: Page, entry: string) => page.locator(`[data-entry="${entry}"]`);
/** Every POST to the correct route the page sends. */
function corrects(page: Page): Request[] {
  const seen: Request[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /\/journal-entries\/[^/]+\/correct$/.test(new URL(r.url()).pathname)) seen.push(r); });
  return seen;
}
async function pick(page: Page, entry: string, leaf: string, how: 'click' | 'dblclick' = 'click'): Promise<void> {
  await rowOf(page, entry).getByRole('button', { name: /^Category: .+\. Change category$/ }).click();
  await typeToFind(page, leaf); // POLY-209 §5
  const option = page.getByRole('tree', { name: 'Categories and accounts' }).getByRole('treeitem', { name: new RegExp(leaf) }).first();
  await (how === 'dblclick' ? option.dblclick() : option.click());
}
const confirm = (page: Page) => page.getByRole('dialog', { name: 'Change category?' });

test.describe('an owner', () => {
  test.use(state('owner'));

  test('D1: Change category posts a correction marked import, replacing E, E reversed; the row takes the new Journal ID and E\'s is gone  [red if: a manual reclassification, the toast without the write, or stale rows (§8.5, §8.6)]', async ({ page }) => {
    const { quick } = ids();
    const E = await numberOf(quick.entry);
    await openPosted(page);
    await pick(page, quick.entry, 'Groceries');
    await expect(confirm(page)).toContainText(apos('This posts a correcting entry, a reclassification'));
    await expect(confirm(page)).toContainText(apos('The bank’s line ($84.12 out of Primary Checking) doesn’t change'));
    await sleep(CONFIRM_DELAY_MS + 100);
    await confirm(page).getByRole('button', { name: 'Change category', exact: true }).click();
    await expect(page.getByRole('status')).toContainText(new RegExp(`Category changed to Groceries\\. JE-${E} reversed by JE-\\d{6}, replaced by JE-\\d{6}`));
    const a = await afterOf(quick);
    expect(a).toMatchObject({ marker: 'import', replaces: quick.entry, reversed: true });
    const R = await numberOf(a.live);
    await expect(rowOf(page, a.live).getByText(`JE-${R}`)).toBeVisible();
    // E's number leaves the rows; the toast names it by design
    await expect(page.locator('[data-entry]').getByText(`JE-${E}`, { exact: true })).toHaveCount(0);
    // walk 2 (DESIGN d941b72b, Toasts): the toast goes after 8 s, and the timer pauses while the pointer is on it
    const toast = page.getByRole('status').filter({ hasText: 'Category changed to Groceries' });
    await toast.hover();
    await sleep(9_000);
    await expect(toast, 'hovered, the toast stays past 8 s').toBeVisible();
    await page.mouse.move(1, 1);
    await expect(toast, 'left alone, the toast goes within 8 s').toHaveCount(0, { timeout: 9_000 });
  });

  test('SC7: a double click on a picker option sends no request; a later single click on Change category sends one  [red if: the confirm takes the second click]', async ({ page }) => {
    const { dbl } = ids();
    await openPosted(page);
    const seen = corrects(page);
    await pick(page, dbl.entry, 'Groceries', 'dblclick');
    await expect(confirm(page)).toBeVisible();
    // a single click on Change category inside the delay counts for nothing (the button's own guard, not the double click's)
    await confirm(page).getByRole('button', { name: 'Change category', exact: true }).click();
    await sleep(CONFIRM_DELAY_MS + 400);
    expect(seen, 'the double click, and a click inside the delay, posted nothing').toHaveLength(0);
    await expect(confirm(page)).toBeVisible();
    expect((await afterOf(dbl)).reversed).toBe(false);
    await confirm(page).getByRole('button', { name: 'Change category', exact: true }).click();
    await expect.poll(() => seen.length).toBe(1);
    await sleep(500);
    expect(seen).toHaveLength(1);
  });

  test('POLY-263: Quick category lists the current category with its check, and choosing it asks nothing  [red if: the current category is filtered out, or picking it opens the confirm]', async ({ page }) => {
    const { enter } = ids();
    await openPosted(page);
    const seen = corrects(page);
    const cell = rowOf(page, enter.entry).getByRole('button', { name: /^Category: .+\. Change category$/ });
    const leaf = /^Category: (.+)\. Change category$/.exec((await cell.getAttribute('aria-label')) ?? (await cell.evaluate((e) => (e as HTMLElement).innerText)))?.[1] ?? '';
    expect(leaf).not.toBe('');
    await cell.click();
    const esc = leaf.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // The chosen row, by its selected state: two accounts may share a leaf name, and only one is this line's.
    const current = page.getByRole('tree', { name: 'Categories and accounts' }).getByRole('treeitem', { name: new RegExp(`^${esc}$`), selected: true });
    // With nothing typed the tree opens at it.
    await expect(current).toHaveCount(1);
    await expect(current).toBeVisible();
    await expect(current.locator('.pk-check')).toBeVisible();
    // And a search still lists it, checked.
    await typeToFind(page, leaf);
    await expect(current).toHaveCount(1);
    await expect(current.locator('.pk-check')).toBeVisible();
    await current.click();
    await expect(confirm(page)).toHaveCount(0);
    expect(seen).toHaveLength(0);
  });
  test('SC7 (seceng): Enter on a picker option, pressed again within 600 ms, sends no request; a later single Enter sends one  [red if: a held or repeated key posts]', async ({ page }) => {
    const { enter } = ids();
    await openPosted(page);
    const seen = corrects(page);
    await rowOf(page, enter.entry).getByRole('button', { name: /^Category: .+\. Change category$/ }).click();
    await typeToFind(page, 'Groceries'); // POLY-209 §5
    await page.getByRole('tree', { name: 'Categories and accounts' }).getByRole('treeitem', { name: /Groceries/ }).first().focus();
    await page.keyboard.press('Enter');
    await sleep(150);
    await page.keyboard.press('Enter');
    await expect(confirm(page)).toBeVisible();
    await sleep(CONFIRM_DELAY_MS + 400);
    expect(seen, 'the repeated key posted nothing').toHaveLength(0);
    await confirm(page).getByRole('button', { name: 'Change category', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => seen.length).toBe(1);
  });

  test('SC12: a row whose description is only spaces offers no quick Post; Edit in Correct entry opens the dialog with Description marked; neither line leaves an empty slot for the blank description  [red if: the page posts and the server\'s 400 reaches the generic error, or "· ·" shows]', async ({ page }) => {
    const { blank } = ids();
    await openPosted(page);
    const seen = corrects(page);
    await pick(page, blank.entry, 'Groceries');
    await expect(confirm(page)).toContainText('Edit the description first.');
    await expect(confirm(page)).toContainText('This entry has no description, and a correction needs one.');
    expect(await confirm(page).locator('.je-popover-meta').textContent(), 'POLY-218 F3: no empty slot for the blank description').not.toMatch(/^\s*·|·\s+·/);
    await expect(confirm(page).getByRole('button', { name: 'Change category', exact: true })).toHaveCount(0);
    await sleep(CONFIRM_DELAY_MS + 100); // SC7's guard covers every control of the confirm (architect-219)
    await confirm(page).getByRole('button', { name: 'Edit in Correct entry' }).click();
    const d = page.getByRole('dialog', { name: 'Correct entry' });
    await expect(d.getByRole('textbox', { name: 'Description' })).toHaveAttribute('aria-invalid', 'true');
    await expect(d).toContainText('Enter a description.');
    await expect(d).toContainText('Fix the description to post.');
    expect(await d.locator('.je-modal-subtitle').textContent(), 'POLY-218 F3: no empty slot between separators').not.toMatch(/·\s+·/);
    expect(seen).toHaveLength(0);
  });

  test('quick path, a close-only refusal: corrected meanwhile, the confirm shows already_corrected with Close only  [red if: a fresh correction posted, or a generic error]', async ({ page }) => {
    const { raced, groceries, coffee } = ids();
    await openPosted(page);
    await pick(page, raced.entry, 'Coffee shops');
    // meanwhile, the same owner corrects it through the route (another tab)
    const other = await page.request.post(`${base}/api/v1/entities/${ids().entity}/journal-entries/${raced.entry}/correct`, { headers: { origin: base }, data: { kind: 'import', description: 'Raced Cafe', lines: [{ accountId: groceries, side: 'debit', amount: '5.25', memo: null }] } });
    expect(other.status()).toBe(201);
    await sleep(CONFIRM_DELAY_MS + 100);
    await confirm(page).getByRole('button', { name: 'Change category', exact: true }).click();
    await expect(confirm(page)).toContainText('Not saved.');
    await expect(confirm(page)).toContainText(apos('so it can’t be corrected again. Close to see the entry as it is now.'));
    await expect(confirm(page).getByRole('button')).toHaveText(['Close']);
    expect(Number((await rows(`SELECT count(*) FROM public.journal_line l JOIN public.draft d ON d.entry_id = l.entry_id WHERE d.raw_transaction_id = '${raced.rows[0]}' AND l.account_id = '${coffee}'`))[0]![0])).toBe(0);
  });

  test('quick path, a fixable refusal: the picked category made inactive meanwhile opens Correct entry with that line marked  [red if: close only, or the line not marked]', async ({ page }) => {
    const { inactive, coffee } = ids();
    await openPosted(page);
    await pick(page, inactive.entry, 'Coffee shops');
    await rows(`UPDATE public.ledger_account SET inactive_at = now() WHERE id = '${coffee}'`);
    try {
      await sleep(CONFIRM_DELAY_MS + 100);
      await confirm(page).getByRole('button', { name: 'Change category', exact: true }).click();
      const d = page.getByRole('dialog', { name: 'Correct entry' });
      await expect(d).toContainText('Not saved.');
      await expect(d).toContainText(apos('Line 2’s category,'));
      await expect(d).toContainText('was made inactive after you opened this, so nothing changed. Choose another category and post again.');
      await expect(d).toContainText(/Inactive: \d{4} Coffee shops takes no new entries\. Choose another category\./);
      expect((await afterOf(inactive)).reversed).toBe(false);
    } finally {
      await rows(`UPDATE public.ledger_account SET inactive_at = NULL WHERE id = '${coffee}'`);
    }
  });

  test('quick path, no answer: the confirm says No answer with Close  [red if: "Not saved." claimed with no answer]', async ({ page }) => {
    const { network } = ids();
    await openPosted(page);
    await page.route('**/journal-entries/*/correct', (r) => r.abort('connectionreset'));
    await pick(page, network.entry, 'Groceries');
    await sleep(CONFIRM_DELAY_MS + 100);
    await confirm(page).getByRole('button', { name: 'Change category', exact: true }).click();
    await expect(confirm(page)).toContainText('No answer.');
    await expect(confirm(page)).toContainText(apos('The server didn’t answer, so we can’t tell whether the category was changed. Close to see the entry on Posted before you try again.'));
    await expect(confirm(page).getByRole('button', { name: 'Close' })).toBeVisible();
  });

  test('design check F1: the link in "Why the bank line can’t change" is underlined, not told by colour alone (WCAG 1.4.1)  [red if: the underline dropped]', async ({ page }) => {
    const { grouped3 } = ids(); // opened only, never posted: the screenshot spec reads the same row
    const E = await numberOf(grouped3.entry);
    await openPosted(page);
    await rowOf(page, grouped3.entry).first().getByRole('button', { name: `JE-${E}` }).click();
    await page.getByRole('button', { name: 'Correct entry' }).click();
    const d = page.getByRole('dialog', { name: 'Correct entry' });
    await d.getByRole('button', { name: apos('Why the bank line can’t change') }).click();
    await expect(page.getByRole('link', { name: 'Adjust balance' })).toHaveCSS('text-decoration-line', 'underline');
  });

  for (const [w, h] of [[1440, 900], [390, 844]] as const) {
    test(`walk 1 (${w}): the picker and the confirm of the lowest quick row open above its cell and inside the viewport  [red if: a pop-up covers the cell or runs past the window's edge]`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await openPosted(page);
      const cat = page.getByRole('button', { name: /^Category: .+\. Change category$/ });
      const row = page.locator('[data-entry]').filter({ has: cat }).last();
      await row.evaluate((el) => el.scrollIntoView({ block: 'end' }));
      const rb = (await row.boundingBox())!;
      expect(rb.y + rb.height, 'the row sits at the bottom of the window (the walk\'s setup)').toBeGreaterThan(h - 120);
      const inside = async (what: string, l: ReturnType<Page['locator']>) => {
        const b = (await l.boundingBox())!;
        expect(b.y, `${what}: top`).toBeGreaterThanOrEqual(0);
        expect(b.y + b.height, `${what}: bottom`).toBeLessThanOrEqual(h);
        expect(b.x, `${what}: left`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, `${what}: right`).toBeLessThanOrEqual(w);
      };
      const seen = corrects(page);
      const cell = row.getByRole('button', { name: /^Category: .+\. Change category$/ });
      const cb = (await cell.boundingBox())!;
      // DESIGN d941b72b, Placement: with no room below, the pop-up opens above the Category cell
      const above = async (what: string, l: ReturnType<Page['locator']>) => {
        const b = (await l.boundingBox())!;
        expect(b.y + b.height, `${what}: opens above the cell`).toBeLessThanOrEqual(cb.y + 1);
      };
      await cell.click();
      const list = page.getByRole('tree', { name: 'Categories and accounts' });
      await expect(list).toBeVisible();
      await inside('the picker', list);
      await above('the picker', list);
      await typeToFind(page, 'Restaurants'); // POLY-209 §5: options show once something is typed
      await list.getByRole('treeitem').first().click(); // any category: the lowest row may already be on Groceries
      await expect(confirm(page)).toBeVisible();
      await inside('the confirm', confirm(page));
      if (w > 640) await above('the confirm', confirm(page)); // at 390 the confirm is a bottom sheet
      expect(seen).toHaveLength(0);
    });
  }

  test('walk 3: Escape and an outside click close the picker and the confirm; an outside click inside the first 600 ms leaves the confirm open  [red if: a pop-up stays open, or the guard is skipped]', async ({ page }) => {
    const { network } = ids(); // never saved: its own case aborts the request
    await openPosted(page);
    const seen = corrects(page);
    const list = page.getByRole('tree', { name: 'Categories and accounts' });
    const open = () => rowOf(page, network.entry).getByRole('button', { name: /^Category: .+\. Change category$/ }).click();
    const outside = () => page.getByRole('heading', { level: 1 }).first().click();
    await open();
    await expect(list).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(list, 'Escape closes the picker').toHaveCount(0);
    await open();
    await expect(list).toBeVisible();
    await outside();
    await expect(list, 'an outside click closes the picker').toHaveCount(0);
    await pick(page, network.entry, 'Groceries');
    await expect(confirm(page)).toBeVisible();
    await outside();
    await sleep(CONFIRM_DELAY_MS + 100);
    await expect(confirm(page), 'an outside click inside the delay does not close the confirm (SC7)').toBeVisible();
    await expect(confirm(page), 'the choice is kept').toContainText('Groceries');
    await outside();
    await expect(confirm(page), 'an outside click after the delay closes the confirm').toHaveCount(0);
    await pick(page, network.entry, 'Groceries');
    await expect(confirm(page)).toBeVisible();
    await sleep(CONFIRM_DELAY_MS + 100);
    await page.keyboard.press('Escape');
    await expect(confirm(page), 'Escape closes the confirm').toHaveCount(0);
    expect(seen).toHaveLength(0);
  });

  test('walk 4: a row changed once by the quick path changes again: one request for the replacement, 201, the new category and a trail back through both corrections, the middle one headed Corrected entry  [red if: the second Change category does nothing, or both read Original entry]', async ({ page }) => {
    const { twice } = ids();
    await openPosted(page);
    await pick(page, twice.entry, 'Groceries');
    await sleep(CONFIRM_DELAY_MS + 100);
    await confirm(page).getByRole('button', { name: 'Change category', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Category changed to Groceries' })).toBeVisible();
    const R1 = (await afterOf(twice)).live;
    const n1 = await numberOf(R1);
    await expect(rowOf(page, R1).getByRole('button', { name: /^Category: Groceries\. Change category$/ })).toBeVisible();
    // the second change, on the same (now corrected) row
    const seen = corrects(page);
    await pick(page, R1, 'Coffee shops');
    await expect(confirm(page)).toBeVisible();
    await sleep(CONFIRM_DELAY_MS + 100);
    const answered = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(`/journal-entries/${R1}/correct`), { timeout: 10_000 });
    await confirm(page).getByRole('button', { name: 'Change category', exact: true }).click();
    expect((await answered).status(), 'the second change answers 201').toBe(201);
    expect(seen, 'exactly one request, for the replacement').toHaveLength(1);
    expect(new URL(seen[0]!.url()).pathname).toBe(`/api/v1/entities/${ids().entity}/journal-entries/${R1}/correct`);
    const second = await afterOf({ ...twice, entry: R1 });
    expect(second).toMatchObject({ marker: 'import', replaces: R1, reversed: true });
    const R2 = second.live;
    expect(R2).not.toBe(R1);
    await expect(rowOf(page, R2).getByRole('button', { name: /^Category: Coffee shops\. Change category$/ })).toBeVisible();
    // the trail: R2 corrects R1, which corrected E
    await rowOf(page, R2).getByRole('button', { name: `JE-${await numberOf(R2)}` }).click();
    await expect(page.getByText(`corrects JE-${n1}`)).toBeVisible();
    // POLY-218: the middle entry was itself a correction, so its heading says so; the first stays "Original entry"
    await expect(page.getByText(new RegExp(`^Corrected entry JE-${n1} \\(`))).toBeVisible();
    await expect(page.getByText(new RegExp(`^Original entry JE-${await numberOf(twice.entry)} \\(`))).toBeVisible();
    expect((await rows(`SELECT replaces_entry_id::text FROM public.journal_entry WHERE id = '${R1}'`))[0]![0]).toBe(twice.entry);
  });

  test('design check F7 (1440): the locked bank line shows its account name, not cut off  [red if: the leaf is clipped]', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { grouped3 } = ids(); // opened only
    const E = await numberOf(grouped3.entry);
    await openPosted(page);
    await rowOf(page, grouped3.entry).first().getByRole('button', { name: `JE-${E}` }).click();
    await page.getByRole('button', { name: 'Correct entry' }).click();
    const d = page.getByRole('dialog', { name: 'Correct entry' });
    const line = d.getByRole('row', { name: /^Line 1\s*, from the bank, locked/ });
    await expect(line).toBeVisible();
    // the account name's own text (wherever the build puts it) lies wholly inside every ancestor that clips it
    const clipped = await line.evaluate((row, name) => {
      const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const at = n.textContent!.indexOf(name);
        if (at < 0) continue;
        const r = document.createRange();
        r.setStart(n, at);
        r.setEnd(n, at + name.length);
        const a = r.getBoundingClientRect();
        if (a.width === 0) continue; // a visually hidden copy
        for (let p = n.parentElement; p && p !== row; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (cs.overflowX === 'visible' && cs.textOverflow !== 'ellipsis') continue;
          const b = p.getBoundingClientRect();
          if (a.left < b.left - 0.5 || a.right > b.right + 0.5) return `cut by ${p.className}`;
        }
        return '';
      }
      return 'no visible text of the account name';
    }, 'Bank Y checking');
    expect(clipped).toBe('');
  });

  test.describe('POLY-218: the folded path\'s "…" unfolds it in place', () => {
    test.use({ hasTouch: true });
    test('1440, touch: a tap on Show full path shows the middle segments at the row\'s size, and the button goes  [red if: the "…" is text, or a tap does nothing]', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      const { grouped3 } = ids(); // opened only
      const E = await numberOf(grouped3.entry);
      await openPosted(page);
      await rowOf(page, grouped3.entry).first().getByRole('button', { name: `JE-${E}` }).click();
      await page.getByRole('button', { name: 'Correct entry' }).click();
      const line = page.getByRole('dialog', { name: 'Correct entry' }).getByRole('row', { name: /^Line 1\s*, from the bank, locked/ });
      const more = line.getByRole('button', { name: 'Show full path' });
      const mid = line.locator('.acct-mid');
      expect(await mid.evaluate((m) => m.getBoundingClientRect().width), 'folded before the tap').toBeLessThanOrEqual(1);
      await more.tap();
      await expect(more).toHaveCount(0);
      expect(await mid.evaluate((m) => m.getBoundingClientRect().width), 'the middle shows after the tap').toBeGreaterThan(20);
      const size = await line.evaluate((r) => [getComputedStyle(r.querySelector('.acct-mid .acct-seg')!).fontSize, getComputedStyle(r.querySelector('.acct-leaf')!).fontSize]);
      expect(size[0], 'at the row\'s text size').toBe(size[1]);
    });
  });

  test('A4 (architect build review §7): a refusal toast (role alert) does not time out; it stays past 8 s until dismissed  [red if: the alert is given the 8 s timer]', async ({ page }) => {
    await page.goto(`${base}/transactions?entity=${ids().entity}`);
    await page.waitForLoadState('networkidle');
    await page.route('**/drafts/post', (r) => r.request().method() === 'POST'
      ? r.fulfill({ status: 409, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify({ code: 'stale' }) }) : r.fallback());
    await page.getByRole('button', { name: /^Post .*Refused Shop/ }).click();
    const alert = page.locator('.toast').filter({ has: page.getByRole('button', { name: 'Dismiss notification' }) }).and(page.getByRole('alert'));
    await expect(alert).toBeVisible();
    // POLY-218: the toast's action is Review, so its text never says Close (import-review.html#row-post-changed)
    await expect(alert).toContainText('changed since you loaded the page, so nothing was posted. Review it again.');
    await expect(alert).not.toContainText('Close');
    await page.mouse.move(1, 1);
    await sleep(9_000);
    await expect(alert, 'the refusal is still there after 8 s').toBeVisible();
    await alert.getByRole('button', { name: 'Dismiss notification' }).click();
    await expect(alert).toHaveCount(0);
  });

  test('AC 4: a split from Correct entry posts R with the bank line and two manager lines; the row shows Corrected and the new Journal ID  [red if: the split collapsed, or R not import]', async ({ page }) => {
    const { split, groceries, restaurants } = ids();
    const E = await numberOf(split.entry);
    await openPosted(page);
    await rowOf(page, split.entry).getByRole('button', { name: `JE-${E}` }).click();
    await page.getByRole('button', { name: 'Correct entry' }).click();
    const d = page.getByRole('dialog', { name: 'Correct entry' });
    await expect(d).toContainText('Line 1, from the bank, locked');
    await expect(d).toContainText(apos('From the bank, so its account, amount and date can’t change.'));
    await d.getByRole('button', { name: 'Add line' }).click();
    // the first manager line keeps Groceries at 60.00; the new one takes Restaurants at 40.00
    await d.getByRole('textbox', { name: /Debit/ }).first().fill('60.00');
    await d.getByRole('combobox').last().click();
    await typeToFind(page, 'Restaurants'); // POLY-209 §5
    await page.getByRole('treeitem', { name: /Restaurants/ }).first().click();
    await d.getByRole('textbox', { name: /Debit/ }).last().fill('40.00');
    await expect(d).toContainText('Balanced · $100.00');
    await d.getByRole('button', { name: 'Post correction' }).click();
    await expect(page.getByRole('status')).toContainText(new RegExp(`Corrected JE-${E}: reversed by JE-\\d{6}, replaced by JE-\\d{6}`));
    // walk 2 (DESIGN d941b72b, Toasts): every toast has a Dismiss notification button, and it closes the toast at once
    const toast = page.getByRole('status').filter({ hasText: `Corrected JE-${E}` });
    await toast.getByRole('button', { name: 'Dismiss notification' }).click();
    await expect(toast).toHaveCount(0, { timeout: 1_000 });
    const a = await afterOf(split);
    expect(a).toMatchObject({ marker: 'import', replaces: split.entry, reversed: true });
    expect(await rows(`SELECT l.account_id, l.native_amount::text FROM public.journal_line l JOIN public.ledger_account x ON x.id = l.account_id WHERE l.entry_id = '${a.live}' AND x.custodial_account_id IS NULL ORDER BY l.line_no`))
      .toEqual([[groceries, '60.0000'], [restaurants, '40.0000']]);
    await expect(rowOf(page, a.live).getByText('Corrected')).toBeVisible();
  });

  test('a grouped entry is corrected whole from its popover: both bank rows move to R  [red if: one draft left on E (§8.1)]', async ({ page }) => {
    const { grouped, restaurants } = ids();
    const E = await numberOf(grouped.entry);
    await openPosted(page);
    await rowOf(page, grouped.entry).first().getByRole('button', { name: `JE-${E}` }).click();
    await page.getByRole('button', { name: 'Correct entry' }).click();
    const d = page.getByRole('dialog', { name: 'Correct entry' });
    // design check F8: two lines read 'Lines 1 and 2'; three or more stay a range
    await expect(d).toContainText(apos(`${grouped.rows.length === 2 ? 'Lines 1 and 2' : `Lines 1 to ${grouped.rows.length}`} are from the bank, so their account, amount and date can’t change.`));
    await d.getByRole('combobox').last().click();
    await typeToFind(page, 'Restaurants'); // POLY-209 §5
    await page.getByRole('treeitem', { name: /Restaurants/ }).first().click();
    await d.getByRole('button', { name: 'Post correction' }).click();
    await expect(page.getByRole('status')).toContainText(`Corrected JE-${E}`);
    const live = await rows(`SELECT DISTINCT entry_id FROM public.draft WHERE raw_transaction_id IN ('${grouped.rows.join("','")}')`);
    expect(live).toHaveLength(1);
    expect(live[0]![0]).not.toBe(grouped.entry);
    expect(await rows(`SELECT account_id FROM public.journal_line l JOIN public.ledger_account x ON x.id = l.account_id WHERE l.entry_id = '${live[0]![0]}' AND x.custodial_account_id IS NULL`)).toEqual([[restaurants]]);
  });

  test('D5: a transfer\'s popover has no Correct entry and says why  [red if: a transfer is offered]', async ({ page }) => {
    const { transfer } = ids();
    await openPosted(page);
    await rowOf(page, transfer.entry).first().getByRole('button', { name: `JE-${await numberOf(transfer.entry)}` }).click();
    await expect(page.getByText('Both lines come from bank feeds, so this entry has no line of yours to correct.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Correct entry' })).toHaveCount(0);
  });
});

test.describe('a viewer', () => {
  test.use(state('viewer'));
  test('§8.7, POLY-198: no Change category, no Correct entry, the trail names who corrected, and the page JSON holds no actorId and no member\'s user id at any depth  [red if: the viewer\'s trail hides the name, or carries an id]', async ({ page }) => {
    const { corrected } = ids();
    expect(corrected.replacement, 'the fixture corrected an entry (the build exports correctImportEntry)').not.toBeNull();
    await openPosted(page);
    await expect(page.getByRole('button', { name: /Change category$/ })).toHaveCount(0);
    await rowOf(page, corrected.replacement!).getByRole('button', { name: /^JE-\d{6}$/ }).click();
    await expect(page.getByText(/Corrected by (?!a manager)\S.* on /)).toBeVisible();
    await expect(page.getByText('Corrected by a manager')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Correct entry' })).toHaveCount(0);
    const data = await page.request.get(`${base}/transactions/__data.json?entity=${ids().entity}`);
    expect(data.status()).toBe(200);
    const text = await data.text();
    expect(text).not.toContain('actorId');
    const members = await rows(`SELECT u.id::text, u.name FROM public."user" u JOIN public.membership m ON m.user_id = u.id WHERE m.entity_id = '$ENTITY' AND m.role IN ('owner', 'manager')`);
    expect(members.length, 'the fixture has an owner').toBeGreaterThan(0);
    for (const [id] of members) expect(text, 'no manager or owner id').not.toContain(id!);
    expect(members.some(([, n]) => text.includes(n!)), 'the poster is named').toBe(true);
  });
});
