// POLY-222: ungrouping a posted imported entry on the running server (DESIGN styled-screens/ungroup-entry.html @ 16b894ca; ruling §4, §5, Addendum 1;
// seceng SC6, SC7). Accessible names and ids are frontend-lead-222's seam (its messages @ 2c050cc6); notes come from ungroup.ts, the one source the
// page renders from. The books are ungroup-fixtures.ts's (Ungroup Trust: the review owner's, the review viewer a viewer); each test that changes an
// entry has its own. Every page claim is checked against the database too: a toast alone passes a wrong build. Titles end [red if: <wrong build>].
import { expect, type Locator, type Page, type Request } from '@playwright/test';
import { base, seed, test, typeToFind } from './support.ts';
import { TRANSFER_NOTE, UNMATCHED_NOTE } from '../../src/lib/transactions/ungroup.ts';
import type { Posted, SeededUngroup } from './ungroup-fixtures.ts';
import { REVIEW_NAMES } from './review-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/rev-${who}.json` });
const ids = () => seed<SeededUngroup>('ungroup.json');
const apos = (t: string) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[’']/g, '.').replace(/ /g, '\\s+'));

async function rows(sql: string): Promise<string[][]> {
  const s = seed<{ testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  return must(sql.replaceAll('$ENTITY', ids().entity), ids().db).rows as string[][];
}
const numberOf = async (entry: string) => (await rows(`SELECT lpad(journal_number::text, 6, '0') FROM public.journal_entry WHERE id = '${entry}'`))[0]![0]!;
/** Each bank row's live entry, in row order. */
const liveOf = async (p: Posted) => (await rows(`SELECT d.entry_id FROM public.draft d WHERE d.raw_transaction_id IN ('${p.rows.join("','")}') ORDER BY array_position(ARRAY['${p.rows.join("','")}']::uuid[], d.raw_transaction_id)`)).map((r) => r[0]!);
const reversed = async (entry: string) => (await rows(`SELECT count(*)::text FROM public.journal_entry WHERE reverses_entry_id = '${entry}'`))[0]![0] === '1';
const managerLines = (entry: string) => rows(`SELECT l.account_id, l.native_amount::text FROM public.journal_line l JOIN public.ledger_account x ON x.id = l.account_id WHERE l.entry_id = '${entry}' AND x.custodial_account_id IS NULL ORDER BY l.line_no`);

async function openPosted(page: Page): Promise<void> {
  await page.goto(`${base}/transactions?entity=${ids().entity}`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('tab', { name: /^Posted/ }).click();
}
const rowOf = (page: Page, entry: string) => page.locator(`[data-entry="${entry}"]`);
async function popover(page: Page, entry: string) {
  const no = await numberOf(entry);
  await rowOf(page, entry).first().getByRole('button', { name: `JE-${no}` }).click();
  return page.getByRole('dialog', { name: `Journal entry JE-${no}` });
}
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Ungroup entry' });
async function category(page: Page, k: number, leaf: string): Promise<void> {
  await dialog(page).getByRole('combobox', { name: `Category, entry ${k}` }).click();
  await typeToFind(page, leaf); // POLY-209 §5
  await page.getByRole('treeitem', { name: new RegExp(leaf) }).first().click();
}
function ungroups(page: Page): Request[] {
  const seen: Request[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && /\/journal-entries\/[^/]+\/ungroup$/.test(new URL(r.url()).pathname)) seen.push(r); });
  return seen;
}
const post = (page: Page) => dialog(page).getByRole('button', { name: 'Ungroup', exact: true });
/** Decision 7's note, every new entry's, whatever the original's category (ux-designer-222b's text). Literal here: the red build has no export of it. */
const SUSPENSE_NOTE = 'This entry starts in Suspense. Choose its category now, or post and correct it later.';

test.describe('an owner', () => {
  test.use(state('owner'));

  test('D3: a 2-row entry opens with each line in its own entry; Ungroup posts two entries replacing E, E reversed; the toast names all four numbers; the rows read Ungrouped  [red if: no route, the toast without the write, or stale rows]', async ({ page }) => {
    const { pair, restaurants, groceries } = ids();
    const E = await numberOf(pair.entry);
    await openPosted(page);
    await (await popover(page, pair.entry)).getByRole('button', { name: 'Ungroup', exact: true }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('#ug-to-1')).toHaveValue('1');
    await expect(dialog(page).locator('#ug-to-2')).toHaveValue('2');
    // Decision 7 (the Principal, on the walk): a single-category original still opens each new entry in Suspense; the manager may choose here.
    for (const k of [1, 2]) await expect(dialog(page).getByRole('combobox', { name: `Category, entry ${k}` }), `entry ${k} starts in Suspense`).toContainText('Suspense');
    const notes = dialog(page).getByText(apos(SUSPENSE_NOTE));
    await expect(notes, 'the note on every card in Suspense').toHaveCount(2);
    await category(page, 1, 'Restaurants');
    await expect(notes, 'gone from the card once another category is chosen').toHaveCount(1);
    await category(page, 2, 'Groceries');
    await post(page).click();
    await expect(page.getByRole('status')).toContainText(new RegExp(`Ungrouped JE-${E} into JE-\\d{6} and JE-\\d{6}; reversed by JE-\\d{6}`));
    expect(await reversed(pair.entry)).toBe(true);
    const [a, b] = await liveOf(pair);
    expect(a).not.toBe(b);
    expect(await rows(`SELECT replaces_entry_id::text, source_ref FROM public.journal_entry WHERE id IN ('${a}', '${b}') ORDER BY journal_number`)).toEqual([[pair.entry, 'import'], [pair.entry, 'import']]);
    expect(await managerLines(a!)).toEqual([[restaurants, '40.0000']]);
    expect(await managerLines(b!)).toEqual([[groceries, '25.0000']]);
    await expect(rowOf(page, a!).getByText('Ungrouped')).toBeVisible();
    await expect(page.locator('[data-entry]').getByText(`JE-${E}`, { exact: true })).toHaveCount(0);
  });

  test('a chosen grouping: line 3 moved into entry 1 gives two entries, counts 2 and 1; posted untouched, each manager line is on Suspense  [red if: the select ignored, a group of the wrong lines, or the original\'s category pre-filled]', async ({ page }) => {
    const { three, suspense } = ids();
    await openPosted(page);
    await (await popover(page, three.entry)).getByRole('button', { name: 'Ungroup', exact: true }).click();
    await dialog(page).getByRole('combobox', { name: /^New entry for line 3, / }).selectOption({ label: 'Entry 1' });
    await expect(dialog(page).locator('#ug-e-3')).toHaveCount(0);
    await post(page).click();
    await expect(page.getByRole('status')).toContainText(/Ungrouped JE-\d{6} into JE-\d{6} and JE-\d{6}; reversed by JE-\d{6}/);
    const [r1, r2, r3] = await liveOf(three);
    expect(r1).toBe(r3);
    expect(r2).not.toBe(r1);
    expect(await reversed(three.entry)).toBe(true);
    // Decision 7: the original was all Groceries; untouched, both new entries post their manager line to Suspense (lines 1+3 = $14.00, line 2 = $7.00).
    expect(await managerLines(r1!)).toEqual([[suspense, '14.0000']]);
    expect(await managerLines(r2!)).toEqual([[suspense, '7.0000']]);
  });

  test('D8: an entry whose bank line does not match is offered disabled with the reason, and clicking sends nothing  [red if: offered live, or the reason missing]', async ({ page }) => {
    const { unmatched } = ids();
    const seen = ungroups(page);
    await openPosted(page);
    const pop = await popover(page, unmatched.entry);
    const b = pop.getByRole('button', { name: 'Ungroup', exact: true });
    await expect(b).toHaveAttribute('aria-disabled', 'true');
    await expect(b).toHaveAttribute('aria-describedby', `ug-unm-why-${unmatched.rows[0]}`);
    await expect(page.locator(`#ug-unm-why-${unmatched.rows[0]}`)).toHaveText(apos(UNMATCHED_NOTE));
    await expect(pop.locator(`.je-popover-foot #ug-unm-why-${unmatched.rows[0]}`), 'F1: the reason sits in the footer beside the button').toHaveCount(1);
    await b.click({ force: true });
    await expect(dialog(page)).toHaveCount(0);
    expect(seen).toHaveLength(0);
    expect(await reversed(unmatched.entry)).toBe(false);
  });

  test('an entry of one bank line has no Ungroup; Correct entry stays  [red if: Ungroup offered on one line]', async ({ page }) => {
    await openPosted(page);
    const pop = await popover(page, ids().single.entry);
    await expect(pop.getByRole('button', { name: 'Correct entry' })).toBeVisible();
    await expect(pop.getByRole('button', { name: 'Ungroup', exact: true })).toHaveCount(0);
  });

  test('#ungroup-suspense: an entry over two categories opens each new entry in Suspense, with the same note as any other  [red if: a new entry takes one of the two categories, or the old per-original reason]', async ({ page }) => {
    const { twoCat } = ids();
    const n = await numberOf(twoCat.entry);
    await openPosted(page);
    await (await popover(page, twoCat.entry)).getByRole('button', { name: 'Ungroup', exact: true }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText(apos(SUSPENSE_NOTE));
    await expect(dialog(page)).not.toContainText(`JE-${n} used two categories`);
    for (const k of [1, 2]) await expect(dialog(page).getByRole('combobox', { name: `Category, entry ${k}` })).toContainText('Suspense');
  });

  test('Q6: a transfer offers Ungroup only, with the transfer note; ungrouped, each leg posts against Suspense  [red if: a transfer refused, or a leg unbalanced]', async ({ page }) => {
    const { transfer, suspense } = ids();
    await openPosted(page);
    const pop = await popover(page, transfer.entry);
    await expect(pop).toContainText(apos(TRANSFER_NOTE));
    await expect(pop.getByRole('button', { name: 'Correct entry' })).toHaveCount(0);
    await pop.getByRole('button', { name: 'Ungroup', exact: true }).click();
    await post(page).click();
    await expect(page.getByRole('status')).toContainText(/Ungrouped JE-\d{6} into/);
    const [a, b] = await liveOf(transfer);
    expect(await managerLines(a!)).toEqual([[suspense, '30.0000']]);
    expect(await managerLines(b!)).toEqual([[suspense, '-30.0000']]);
  });

  test('a zero-sum entry shows its note and blocks Ungroup: nothing is sent  [red if: a zero-sum group posted, or the note missing]', async ({ page }) => {
    const { zero } = ids();
    const seen = ungroups(page);
    await openPosted(page);
    await (await popover(page, zero.entry)).getByRole('button', { name: 'Ungroup', exact: true }).click();
    await dialog(page).getByRole('combobox', { name: /^New entry for line 2, / }).selectOption({ label: 'Entry 1' });
    await expect(dialog(page).locator('#ug-z-1')).toBeVisible();
    await post(page).click({ force: true });
    await expect(dialog(page)).toBeVisible();
    expect(seen).toHaveLength(0);
    expect(await reversed(zero.entry)).toBe(false);
  });

  test('a refusal (a 422 ungroup_groups from the server) shows the generic refusal as an alert and writes nothing  [red if: the refusal is silent or names a row]', async ({ page }) => {
    const { refused } = ids();
    await page.route('**/journal-entries/*/ungroup', (r) => r.fulfill({ status: 422, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify({ code: 'ungroup_groups' }) }));
    await openPosted(page);
    await (await popover(page, refused.entry)).getByRole('button', { name: 'Ungroup', exact: true }).click();
    await post(page).click();
    const alert = dialog(page).locator('.post-refusal[role=alert]');
    await expect(alert).toBeVisible();
    for (const id of refused.rows) await expect(alert).not.toContainText(id);
    expect(await reversed(refused.entry)).toBe(false);
  });

  test('the successor\'s popover says where it came from; the original opens in place with Open buttons for both successors  [red if: the trail is one-sided]', async ({ page }) => {
    const { done } = ids();
    expect(done.successors, 'the fixture ungrouped an entry (the build exports ungroupImportEntry)').toHaveLength(2);
    const [b, c] = [await numberOf(done.successors[0]!), await numberOf(done.successors[1]!)];
    const a = await numberOf(done.entry);
    await openPosted(page);
    const pop = await popover(page, done.successors[0]!);
    await expect(pop).toContainText(new RegExp(`Ungrouped by .+ · from JE-${a}, with JE-${c}`));
    await pop.getByRole('button', { name: `JE-${a}` }).click();
    await expect(page.getByRole('button', { name: `Open JE-${b}` })).toBeVisible();
    await expect(page.getByRole('button', { name: `Open JE-${c}` })).toBeVisible();
  });

  for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    test(`the clamp at ${vp.width}x${vp.height}: the tallest entry popover (an ungroup's successor) keeps its whole box in the viewport, its head visible, and "from JE-n" clickable  [red if: the popover is placed off the page]`, async ({ page }) => {
      await page.setViewportSize(vp);
      const { done } = ids();
      const a = await numberOf(done.entry);
      await openPosted(page);
      const pop = await popover(page, done.successors[0]!);
      await expect(pop).toBeVisible();
      const box = (await pop.boundingBox())!;
      expect(box.y, 'top at or below the window top').toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, 'bottom at or above the window bottom').toBeLessThanOrEqual(vp.height);
      await expect(pop.locator('.je-popover-head')).toBeInViewport();
      // Taller content than the window holds: the body scrolls and the head stays (frontend's clamp rule).
      const m = await pop.evaluate((el) => { const h = el.querySelector('.je-popover-head') as HTMLElement; const b = el.querySelector('.je-popover-body') as HTMLElement; return { need: h.offsetHeight + b.scrollHeight, sh: b.scrollHeight, ch: b.clientHeight }; });
      if (m.need > vp.height - 24) expect(m.sh, 'the body scrolls').toBeGreaterThan(m.ch);
      const side = await pop.locator('.je-popover-body').evaluate((b) => b.scrollWidth - b.clientWidth);
      expect(side, 'nothing overflows the body sideways').toBeLessThanOrEqual(0);
      const from = pop.getByRole('button', { name: `JE-${a}` });
      await from.scrollIntoViewIfNeeded();
      await expect(from).toBeInViewport();
      await from.click();
      await expect(page.getByRole('dialog', { name: `Journal entry JE-${a}` })).toBeVisible();
    });
  }

  test('V1 (form b): a 3-row ungroup\'s original, opened in place, reads "3 bank transactions" and the signed total, and names no row\'s payee  [red if: the grouped original names one payee]', async ({ page }) => {
    const { trio } = ids();
    expect(trio.successors, 'the fixture ungrouped the trio').toHaveLength(3);
    const a = await numberOf(trio.entry);
    await openPosted(page);
    const pop = await popover(page, trio.successors[0]!);
    await pop.getByRole('button', { name: `JE-${a}` }).click();
    const orig = page.getByRole('dialog', { name: `Journal entry JE-${a}` });
    const line = orig.locator('.ci-pop-src');
    await expect(line).toContainText('3 bank transactions');
    await expect(line).toContainText(/[−-]\$9\.00/);
    for (const payee of ['Trio One', 'Trio Two', 'Trio Three']) await expect(line, payee).not.toContainText(payee);
  });

  test('390 px wrap: an entry popover with a long account path has no sideways overflow; the dialog subtitle\'s signed amount and the toast\'s Journal IDs each stay on one line  [red if: nowrap reaches popover text, or leaves an ID or amount]', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { wrap } = ids();
    const one = (l: Locator) => l.evaluate((el) => el.getClientRects().length);
    await openPosted(page);
    const pop = await popover(page, wrap.entry);
    await expect(pop).toContainText('long-lived equipment purchases');
    for (const sel of ['.je-popover-body', '.correction-trail']) {
      const over = await pop.locator(sel).first().evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(over, `${sel} does not overflow sideways`).toBeLessThanOrEqual(0);
    }
    await pop.getByRole('button', { name: 'Ungroup', exact: true }).click();
    await expect(dialog(page)).toBeVisible();
    const amount = dialog(page).locator('.je-modal-subtitle .nowrap');
    await expect(amount).toContainText(/[−-]\$222,222\.21/);
    expect(await one(amount), 'the signed amount is one line').toBe(1);
    // POLY-218: at this width the amount fits by chance too, so the pin also reads the rule that keeps it whole (shown red with the rule removed)
    expect(await amount.evaluate((el) => getComputedStyle(el).whiteSpace), 'the amount is held on one line by its own rule').toBe('nowrap');
    await post(page).click();
    const ids4 = page.getByRole('status').locator('span.mono');
    await expect(ids4).toHaveCount(4);
    for (let i = 0; i < 4; i++) expect(await one(ids4.nth(i)), `toast Journal ID ${i + 1} is one line`).toBe(1);
  });

  test('phone width (390 px): the dialog fits with no sideways scroll, and Ungroup and Cancel are reachable  [red if: the dialog overflows a phone]', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPosted(page);
    await (await popover(page, ids().phone.entry)).getByRole('button', { name: 'Ungroup', exact: true }).click();
    await expect(dialog(page)).toBeVisible();
    const over = await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await post(page).scrollIntoViewIfNeeded();
    await expect(post(page)).toBeInViewport();
    await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeVisible();
  });
});

test.describe('a viewer', () => {
  test.use(state('viewer'));
  test('SC7, POLY-198: no Ungroup anywhere; the popover names who ungrouped, and the page JSON holds no actorId and no member\'s user id  [red if: the viewer\'s trail hides the name, or carries an id]', async ({ page }) => {
    const { done } = ids();
    expect(done.successors).toHaveLength(2);
    await openPosted(page);
    await popover(page, done.successors[0]!);
    await expect(page.getByRole('button', { name: 'Ungroup', exact: true })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toContainText(`Ungrouped by ${REVIEW_NAMES.owner} on `);
    const data = await page.request.get(`${base}/transactions/__data.json?entity=${ids().entity}`);
    expect(data.status()).toBe(200);
    const text = await data.text();
    expect(text).not.toContain('actorId');
    const members = await rows(`SELECT u.id::text, u.name FROM public."user" u JOIN public.membership m ON m.user_id = u.id WHERE m.entity_id = '$ENTITY' AND m.role IN ('owner', 'manager')`);
    expect(members.length).toBeGreaterThan(0);
    for (const [id] of members) expect(text, 'no manager or owner id').not.toContain(id!);
  });
});
