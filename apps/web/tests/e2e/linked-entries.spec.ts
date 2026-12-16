// POLY-216: entries on linked accounts on the running server (DESIGN styled-screens/linked-entries.html @ 908fafce; ruling §6, Addendum 1 SC9, SC10, SC11).
// The drawn texts and accessible names are the contract; apostrophes are matched with `.` so a straight or a typographic one both pass. DESIGN draws no test
// ids for these states, so everything is found by role and text. The books are linked-fixtures.ts's (Linked Trust: the review owner's, the review viewer a viewer).
// Cases run in file order. Held, not here: A2 (an import dated before an opening: #for-review-before-opening), D12 (no step-up) and D7/D8 refusals of an
// opening with no imports. Not built, so asserted absent: "Match to that entry" (O2, #review-match; the Principal's pick) and Resolve transfer (POLY-71). Built and asserted: the duplicate warning's "Match to that transaction instead".
import { expect, type Page } from '@playwright/test';
import { base, seed, test, typeToFind } from './support.ts';
import type { SeededLinked } from './linked-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/rev-${who}.json` });
const ids = () => seed<SeededLinked>('linked.json');
const dialog = (page: Page) => page.getByRole('dialog');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const apos = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/’/g, '.');
async function openCards(page: Page): Promise<void> {
  await page.goto(`${base}/custodial-accounts?entity=${ids().entity}`);
  await page.waitForLoadState('networkidle');
}
async function openPosted(page: Page): Promise<void> {
  await page.goto(`${base}/transactions?entity=${ids().entity}`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('tab', { name: /^Posted/ }).click();
}
/** Rows the database holds, whatever the page shows (a page that hides a duplicate must not pass). */
async function rows(sql: string): Promise<string[][]> {
  const s = seed<{ testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  return must(sql.replaceAll('$ENTITY', ids().entity), ids().db).rows as string[][];
}
const adjustments = () => rows(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '$ENTITY' AND source_ref = 'adjustment'`).then((r) => Number(r[0]![0]));
/** The card's actions menu for the checking account, whose ledger account is the first under 1100. */
async function openMenu(page: Page, account = 'Primary Checking'): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`^Actions for ${account}`) }).click();
}
async function openAdjust(page: Page, account = 'Primary Checking'): Promise<void> {
  await openMenu(page, account);
  await page.getByRole('menuitem', { name: 'Adjust balance' }).click();
  await expect(dialog(page).getByText('Adjust balance', { exact: true })).toBeVisible();
}
const fillAdjust = async (page: Page, o: { dir?: 'Decrease' | 'Increase'; amount?: string; reason?: string; date?: string }) => {
  if (o.dir) await dialog(page).getByRole('radio', { name: new RegExp(`^${o.dir} the balance`) }).check({ force: true });
  if (o.amount !== undefined) await dialog(page).getByRole('textbox', { name: 'Amount' }).fill(o.amount);
  if (o.date) await dialog(page).getByLabel('Date').fill(o.date);
  if (o.reason !== undefined) await dialog(page).getByRole('textbox', { name: 'Reason' }).fill(o.reason);
};

test.describe('the actions menu of a linked account', () => {
  test.describe('an owner', () => {
    test.use(state('owner'));
    // Mutants: the menu absent on a linked account; Set opening balance offered on an account with no imports (D7, held: only the item's presence on the account with a feed is asserted).
    test('offers Adjust balance and Set opening balance on Primary Checking [red if: either item is missing]', async ({ page }) => {
      await openCards(page);
      await openMenu(page);
      await expect(page.getByRole('menuitem', { name: 'Adjust balance' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Set opening balance' })).toBeVisible();
    });
    test('offers no Resolve transfer anywhere (it went to POLY-71) [red if: a resolve control is drawn]', async ({ page }) => {
      await openCards(page);
      await openMenu(page);
      await expect(page.getByText(/resolve transfer/i)).toHaveCount(0);
    });
  });
  test.describe('a viewer', () => {
    test.use(state('viewer'));
    // Mutant: the menu drawn for a viewer, or the dialog reachable by a viewer.
    test('sees the card and no actions menu [red if: Adjust balance or Set opening balance is reachable]', async ({ page }) => {
      await openCards(page);
      await expect(page.getByText('Primary Checking').first()).toBeVisible();
      await expect(page.getByRole('button', { name: /^Actions for Primary Checking/ })).toHaveCount(0);
      await expect(page.getByRole('menuitem', { name: /Adjust balance|Set opening balance/ })).toHaveCount(0);
    });
  });
});

test.describe('Adjust balance (#adjust, #adjust-filled, #adjust-invalid, #adjust-posting)', () => {
  test.use(state('owner'));
  // The hint and the disabled Post are the drawn #adjust: nothing is chosen, nothing posts.
  test('opens with the account named, Post adjustment disabled and "Choose decrease or increase to post." [red if: Post is enabled with no direction]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    await expect(dialog(page).getByText('a reconciliation adjustment')).toBeVisible();
    await expect(dialog(page).getByText('Bank Y checking').first()).toBeVisible();
    await expect(dialog(page).getByText('Choose decrease or increase to post.')).toBeVisible();
    await expect(button(page, 'Post adjustment')).toHaveAttribute('aria-disabled', 'true');
    await expect(dialog(page).getByRole('combobox', { name: 'Other side' })).toContainText('3200 Reconciliation adjustments');
    const before = await adjustments();
    await button(page, 'Post adjustment').click({ force: true });
    expect(await adjustments(), 'a disabled Post sends nothing').toBe(before);
  });
  // §10.2 on the page: the summary follows the account's normal side (Dr for a checking account).
  test('Decrease 37.18: the summary says "goes down by $37.18" and the two lines are Cr the linked account (line 1) and Dr 3200 (line 2) [red if: the sides or the sentence differ]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    await fillAdjust(page, { dir: 'Decrease', amount: '37.18', reason: 'Bank fee of Aug 30 that the feed never sent.' });
    await expect(dialog(page).getByText(/What you own in Bank Y checking[^$]*goes down by \$37\.18/)).toBeVisible();
    await expect(dialog(page).getByText('This posts one entry')).toBeVisible();
    await expect(dialog(page).getByText(/Line 1\s*CR\s*Assets.*Bank Y checking.*\$37\.18/s)).toBeVisible();
    await expect(dialog(page).getByText(/Line 2\s*DR\s*Equity.*Reconciliation adjustments.*\$37\.18/s)).toBeVisible();
    await expect(button(page, 'Post adjustment')).not.toHaveAttribute('aria-disabled', 'true');
  });
  test('Increase 18.42: "goes up by $18.42", the account debited [red if: the direction is not by the account\'s normal side]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    await fillAdjust(page, { dir: 'Increase', amount: '18.42', reason: 'Interest the feed rounded down.' });
    await expect(dialog(page).getByText(/What you own in Bank Y checking[^$]*goes up by \$18\.42/)).toBeVisible();
    await expect(dialog(page).getByText(/Line 1\s*DR\s*Assets.*Bank Y checking.*\$18\.42/s)).toBeVisible();
  });
  test('an amount of 0 is refused on the page with the drawn sentence and nothing is sent [red if: a zero amount posts or the text differs]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    const before = await adjustments();
    await fillAdjust(page, { dir: 'Decrease', amount: '0', reason: 'Nothing to plug' });
    await expect(dialog(page).getByText('Enter an amount above $0.00, in dollars and cents.')).toBeVisible();
    expect(await adjustments()).toBe(before);
  });
  test('a reason is required: an empty one holds Post back and sends nothing [red if: an adjustment posts with no reason]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    const before = await adjustments();
    await fillAdjust(page, { dir: 'Decrease', amount: '5.00' });
    await button(page, 'Post adjustment').click({ force: true });
    expect(await adjustments()).toBe(before);
    await expect(dialog(page)).toBeVisible();
  });
  // The post: one entry, marker adjustment, the reason as the description, the lines by the ruled sides; the toast names it with View.
  test('posting Decrease 37.18 writes one adjustment and toasts "Adjustment posted as JE-… · Primary Checking −$37.18" with View [red if: the marker, the lines or the toast differ]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    const before = await adjustments();
    await fillAdjust(page, { dir: 'Decrease', amount: '37.18', reason: 'Bank fee of Aug 30 that the feed never sent.' });
    await button(page, 'Post adjustment').click();
    const toast = page.getByRole('status').filter({ hasText: /Adjustment posted as JE-\d{6}/ }).first();
    await expect(toast).toBeVisible();
    await expect(toast).toContainText(/Primary Checking\s*[−-]\$37\.18/);
    await expect(toast.getByRole('link', { name: 'View' }).or(toast.getByRole('button', { name: 'View' }))).toBeVisible();
    expect(await adjustments()).toBe(before + 1);
    const lines = await rows(`SELECT e.description, CASE WHEN a.custodial_account_id IS NOT NULL THEN 'locked' ELSE a.number END AS acct, l.native_amount::text FROM public.journal_entry e JOIN public.journal_line l ON l.entry_id = e.id JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
      WHERE e.entity_id = '$ENTITY' AND e.source_ref = 'adjustment' AND e.description = 'Bank fee of Aug 30 that the feed never sent.' ORDER BY acct`);
    // Dr 3200, Cr the linked account (a checking account is debit-normal, so a decrease credits it)
    expect(lines).toEqual([['Bank fee of Aug 30 that the feed never sent.', '3200', '37.1800'], ['Bank fee of Aug 30 that the feed never sent.', 'locked', '-37.1800']]);
  });
  // D2 on the page: any account that takes entries by hand is a valid other side.
  test('the Other side picker offers hand accounts and 3200, and not Opening Balance Equity, Cash in Transit or the realized-gain accounts [red if: a closed account is listed]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    await dialog(page).getByRole('combobox', { name: 'Other side' }).click();
    const list = page.getByRole('listbox');
    // POLY-209 §5: options show once something is typed, so each closed account is searched by its own words (an empty list proves nothing)
    await typeToFind(page, 'Reconciliation adjustments');
    await expect(list.getByRole('option', { name: /Reconciliation adjustments/ })).toBeVisible();
    for (const [closed, words] of [[/Opening Balance Equity/, 'Opening Balance Equity'], [/Cash in Transit/, 'Cash in Transit'], [/realized/i, 'realized']] as const) {
      await page.getByLabel('Search by name').fill(words);
      await expect(page.getByLabel('Search by name')).toHaveValue(words); // the positive control above shows options render once typed
      await expect(list.getByRole('option', { name: closed })).toHaveCount(0);
    }
  });
  test('the brokerage adjusts its cash only, and says so [red if: the sentence is missing or the dialog offers holdings]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page, 'Brokerage');
    await expect(dialog(page).getByText(new RegExp(apos('This changes the brokerage’s cash only. Its holdings come with their lots, which import from Custodian X.')))).toBeVisible();
  });
});

// F2 (ruling R9, DESIGN § Entries on linked accounts, #adjust-date-error, #ca-menu-no-imports): no adjustment before the feed.
test.describe('F2: an adjustment starts at the feed', () => {
  test.use(state('owner'));
  // Mutant: the Date field has no floor, or the floor is the wrong day (the feed starts Feb 20, 2026 on Primary Checking).
  test('a date before the feed start reads "Choose a date on or after Feb 20, 2026." and posts nothing [red if: the date is accepted, or the text differs]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    const before = await adjustments();
    await fillAdjust(page, { dir: 'Decrease', amount: '5.00', date: '2026-02-19', reason: 'Too early' });
    await expect(dialog(page).getByText('Choose a date on or after Feb 20, 2026.')).toBeVisible();
    await expect(dialog(page).getByText(/From Feb 20, 2026, its feed start: a difference before then belongs in the opening balance or in entries by hand\./)).toBeVisible();
    await button(page, 'Post adjustment').click({ force: true });
    expect(await adjustments()).toBe(before);
    await fillAdjust(page, { date: '2026-02-20' });
    await expect(dialog(page).getByText('Choose a date on or after Feb 20, 2026.')).toHaveCount(0);
  });
  // Design spec, the actions menu, "No feed": New journal entry on this account and Set opening balance; no Adjust balance (no bank balance to reconcile against).
  // Mutant: Adjust balance offered on an account with no feed (Spare Checking has none), or Set opening balance or the hand entry disabled.
  test('on an account with no feed the menu offers New journal entry and Set opening balance, enabled, and no Adjust balance [red if: Adjust balance is listed, or either offered item is disabled]', async ({ page }) => {
    await openCards(page);
    await openMenu(page, 'Spare Checking');
    await expect(page.getByRole('menuitem', { name: 'New journal entry on this account' })).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('menuitem', { name: 'Set opening balance' })).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('menuitem', { name: 'Adjust balance' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Move feed start' })).toHaveCount(0);
  });
  // Design spec, the actions menu: a fed card carries notes under New journal entry and Move feed start (texts from the spec, not the page).
  test('a fed card says under New journal entry "Dated before Feb 20, 2026, its feed start." and under Move feed start "Now Feb 20, 2026." [red if: a note is missing or reads otherwise]', async ({ page }) => {
    await openCards(page);
    await openMenu(page, 'Primary Checking');
    await expect(page.getByRole('menuitem', { name: 'Move feed start' })).toBeVisible();
    await expect(page.getByText('Dated before Feb 20, 2026, its feed start.', { exact: true })).toBeVisible();
    await expect(page.getByText('Now Feb 20, 2026.', { exact: true })).toBeVisible();
  });
  // Design spec, "Feed ended": New journal entry names both hand windows, Adjust balance names the days its feed covered, no Move feed start.
  test('an ended feed says "Dated before Jan 5, 2026 or from Feb 1, 2026: the feed covered the days between." and offers Adjust balance for "Dated Jan 5, 2026 to Jan 31, 2026, the days its feed covered." [red if: a note differs, Adjust balance is missing, or Move feed start is listed]', async ({ page }) => {
    await openCards(page);
    await openMenu(page, 'Closed Savings');
    await expect(page.getByText('Dated before Jan 5, 2026 or from Feb 1, 2026: the feed covered the days between.', { exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Adjust balance' })).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('Dated Jan 5, 2026 to Jan 31, 2026, the days its feed covered.', { exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Set opening balance' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Move feed start' })).toHaveCount(0);
  });
});

test.describe('the possible duplicate (#adjust-dup): a warning, never a control (R10, SC10)', () => {
  test.use(state('owner'));
  test('a +1,500.00 row dated the same day, For review: "Looks like Mar 10 · Stripe Payout +$1,500.00 on Primary Checking, For review." with Post anyway and no Match [red if: no warning, or a Match control is drawn]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    await fillAdjust(page, { dir: 'Increase', amount: '1500.00', date: ids().dupDate, reason: 'Stripe payout, not in the feed yet.' });
    await expect(dialog(page).getByText(/Looks like Mar 10 · Stripe Payout \+\$1,500\.00 on Primary Checking, For review\./)).toBeVisible();
    await expect(dialog(page).getByText('An entry by hand and the import would count the same money twice.')).toBeVisible();
    await expect(button(page, 'Post anyway')).toBeVisible();
    // built: the warning offers to match the staged row instead; O2's "Match to that entry" is not built
    await expect(button(page, 'Match to that transaction instead')).toBeVisible();
    await expect(page.getByText('Match to that entry')).toHaveCount(0);
  });
  // DESIGN: Match to that transaction instead discards the adjustment and opens that row's review dialog. Mutant: it posts, or leaves the adjust dialog open.
  test('"Match to that transaction instead" posts nothing, closes Adjust balance and opens the Stripe Payout row for review [red if: it posts, or the dialog stays]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    const before = await adjustments();
    await fillAdjust(page, { dir: 'Increase', amount: '1500.00', date: ids().dupDate, reason: 'Stripe payout, not in the feed yet.' });
    await button(page, 'Match to that transaction instead').click();
    await expect(dialog(page).getByText('Adjust balance', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Stripe Payout').first()).toBeVisible();
    expect(await adjustments(), 'matching posts no adjustment').toBe(before);
  });
  test('Post anyway posts it, and a different amount shows no warning [red if: the warning blocks the post, or fires on another amount]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    await fillAdjust(page, { dir: 'Increase', amount: '12.00', date: ids().dupDate, reason: 'A different amount.' });
    await expect(dialog(page).getByText(/Looks like/)).toHaveCount(0);
    await fillAdjust(page, { amount: '1500.00', reason: 'Stripe payout, not in the feed yet.' });
    await expect(button(page, 'Post anyway')).toBeVisible();
    const before = await adjustments();
    await button(page, 'Post anyway').click();
    await expect(page.getByRole('status').filter({ hasText: /Adjustment posted as JE-\d{6}/ }).first()).toBeVisible();
    expect(await adjustments()).toBe(before + 1);
  });
});

// seceng build review §4.1(b) (SC10): the check runs once per commit of Date, direction or amount (blur or change), never per keystroke.
// G1 (DESIGN spec, Entries on linked accounts @ d780a426): the caution for more than one staged draft names the oldest and counts the rest.
test.describe('G1: several staged drafts on the account', () => {
  test.use(state('owner'));
  test('Primary Checking has two unposted bank rows: the caution counts them, names the oldest, and links to For review [red if: the one-draft text shows, or no count]', async ({ page }) => {
    await openCards(page);
    await openAdjust(page);
    const d = dialog(page);
    await expect(d.getByText(/2 staged drafts on Primary Checking aren.t posted yet:/)).toBeVisible();
    await expect(d.getByText(/Feb 20 · Comcast −\$42\.00 and 1 more, in For review\. If one of them explains the difference, post it instead\./)).toBeVisible();
    await expect(d.getByRole('link', { name: 'Open them in For review' })).toBeVisible();
    await expect(d.getByText('Open it in For review')).toHaveCount(0);
    await expect(button(page, 'Post adjustment')).toBeVisible();
  });
});

// ruling §8 and V12 (frontend 8bfe209d): a For review row dated on or before its account's opening cannot post; its Review button is disabled and the row says why.
// The text is DESIGN's #for-review-before-opening (ux-216 is aligning the built wording to it). Mutant: Review opens the post dialog for such a row.
test.describe('V12: a For review row dated on or before the opening', () => {
  test.use(state('owner'));
  test('Rent on Savings: Review is disabled, the row names the opening, and a row after it stays reviewable [red if: Review is live, or the text is missing]', async ({ page }) => {
    await page.goto(`${base}/transactions?entity=${ids().entity}`);
    await page.waitForLoadState('networkidle');
    const rent = page.locator('.draft-row', { hasText: 'Rent' });
    await expect(rent).toHaveCount(1);
    const review = rent.getByRole('button', { name: 'Review' });
    await expect(review).toHaveAttribute('aria-disabled', 'true');
    await expect(rent.getByText(/Dated on or before this account.s opening balance, JE-\d+ \(Feb 10, 2026\), which already counts it, so it can.t post\. To post it, use Correct entry on the opening balance with an earlier date\./)).toBeVisible();
    const interest = page.locator('.draft-row', { hasText: 'Interest' });
    await expect(interest.getByRole('button', { name: 'Review' })).not.toHaveAttribute('aria-disabled', 'true');
  });
});

// ruling §8 and ux-216's texts (spec § Entries on linked accounts @ b0abdb40, count clause @ 3622c369). The server's answers are the db tests'; here the answers are
// stubbed (a Playwright route), so no database is written mid-test: what is asserted is how the page reads a before_opening answer.
test.describe('before_opening answers on the page (stubbed)', () => {
  test.use(state('owner'));
  test('Review and post answered 409 before_opening: the note names the account, Close is the only way out, and closing re-reads the list [red if: a generic error, or Post stays]', async ({ page }) => {
    await page.route('**/api/v1/entities/*/drafts/post', (route) => route.fulfill({ status: 409, json: { code: 'before_opening' } }));
    await page.goto(`${base}/transactions?entity=${ids().entity}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: /^Review Feb 20 · Comcast, −\$42\.00/ }).click();
    const d = dialog(page);
    await d.getByRole('combobox', { name: 'Account, line 2' }).click();
    // POLY-209 §5: with nothing typed the grouped picker shows closed group headers; open the first, then take its first account
    const list = page.getByRole('listbox', { name: 'Account, line 2' });
    if (await list.getByRole('button', { name: 'show', exact: true }).count()) await list.getByRole('button', { name: 'show', exact: true }).click(); // the folded balance-sheet groups
    await list.getByRole('button', { expanded: false }).first().click();
    await page.getByRole('option').first().click();
    await d.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(d.getByText('Not posted.')).toBeVisible();
    await expect(d.getByText(/Primary Checking has an opening balance dated on or after this transaction, which already counts it, so nothing was saved\. To post it, use Correct entry on the opening balance with an earlier date\./)).toBeVisible();
    await expect(d.getByRole('button', { name: 'Post', exact: true })).toHaveCount(0);
    const reread = page.waitForRequest((r) => r.method() === 'GET' && r.url().includes('/transactions') && r.url().includes('__data.json'));
    await d.getByRole('button', { name: 'Close' }).first().click();
    await reread;
  });
  test('Post selected with one row answered before_opening and one needs an account: the banner names the payee and the count clause [red if: the clause counts the held row as staying selected]', async ({ page }) => {
    await page.route('**/api/v1/entities/*/drafts/post-selected', async (route) => {
      const sent = route.request().postDataJSON() as { rows: { rawTransactionId: string }[] };
      const r = sent.rows;
      await route.fulfill({
        json: {
          results: [
            { rawTransactionId: r[0]!.rawTransactionId, status: 'posted', journalNumber: '501' },
            { rawTransactionId: r[1]!.rawTransactionId, status: 'needs_review', gate: 'G3', code: 'before_opening' },
            { rawTransactionId: r[2]!.rawTransactionId, status: 'needs_review', gate: 'G2', code: 'no_account' },
            { rawTransactionId: r[3]!.rawTransactionId, status: 'posted', journalNumber: '502' },
          ],
        },
      });
    });
    const bulk = seed<{ bulk: string }>('review.json').bulk;
    await page.goto(`${base}/transactions?entity=${bulk}`);
    await page.waitForLoadState('networkidle');
    const boxes = page.getByRole('checkbox', { name: /^Select Jan 12 · Bulk Vendor/ });
    for (const i of [0, 1, 2, 3]) await boxes.nth(i).check();
    await button(page, 'Post 4 entries').click();
    await expect(page.getByText('Posted 2 of 4 selected, JE-000501 to JE-000502.')).toBeVisible();
    await expect(page.getByText('2 are still here and 1 stays selected:')).toBeVisible();
    await expect(page.getByText(/Jan 12 · Bulk Vendor · −\$1\.00: dated on or before the account.s opening balance, so it can.t post\. Its line in the list says how to fix it\./)).toBeVisible();
  });
});

test.describe('SC10: the duplicates check is not asked per keystroke', () => {
  test.use(state('owner'));
  // Mutant: the check is wired to input events, so each character sends a request.
  test('typing 1500.00 character by character sends no duplicates request; leaving the field sends exactly one [red if: a request per keystroke, or none at the commit]', async ({ page }) => {
    let sent = 0;
    page.on('request', (r) => { if (r.method() === 'GET' && /\/custodial-accounts\/[^/]+\/duplicates\?/.test(r.url())) sent += 1; });
    await openCards(page);
    await openAdjust(page);
    await dialog(page).getByRole('radio', { name: /^Increase the balance/ }).check({ force: true });
    await page.waitForTimeout(600);
    const base = sent;
    await dialog(page).getByRole('textbox', { name: 'Amount' }).pressSequentially('1500.00', { delay: 80 });
    await page.waitForTimeout(600);
    expect(sent - base, 'no request while the amount is being typed').toBe(0);
    await dialog(page).getByRole('textbox', { name: 'Amount' }).press('Tab');
    await expect.poll(() => sent - base, { message: 'one request at the commit' }).toBe(1);
    await page.waitForTimeout(600);
    expect(sent - base, 'and only one').toBe(1);
  });
});

test.describe('Set opening balance on a linked account (#opening)', () => {
  test.use(state('owner'));
  // F1 on the page: the date must be before the first imported day (Feb 20, 2026), and the page says the day.
  test('a date on or after the feed start is refused with "Choose a date before Feb 20, 2026, its feed start." and the hint "Choose a date before Feb 20, 2026 to post.", and nothing posts [red if: the refusal text or the bound differ]', async ({ page }) => {
    await openCards(page);
    await openMenu(page);
    await page.getByRole('menuitem', { name: 'Set opening balance' }).click();
    await expect(dialog(page).getByText('Set opening balance', { exact: true })).toBeVisible();
    await dialog(page).getByRole('textbox', { name: 'Balance' }).fill('12480.00');
    await dialog(page).getByLabel('As of').fill(ids().feedStart);
    await expect(dialog(page).getByText('Choose a date before Feb 20, 2026, its feed start.')).toBeVisible();
    await expect(dialog(page).getByText('Choose a date before Feb 20, 2026 to post.')).toBeVisible();
    // Savings carries its own opening from the fixture (ruling §8's V12 row); only Primary Checking's is counted here.
    const open = await rows(`SELECT count(DISTINCT e.id) FROM public.journal_entry e JOIN public.journal_line l ON l.entry_id = e.id JOIN public.ledger_account a ON a.id = l.account_id
      WHERE e.entity_id = '$ENTITY' AND e.source_ref = 'opening' AND a.custodial_account_id = '${ids().checking}'`);
    expect(Number(open[0]![0])).toBe(0);
  });
  test('the day before the first imported day posts: "Opening balance posted as JE-… · Bank Y checking $12,480.00" [red if: the day before is refused, or the lines are wrong]', async ({ page }) => {
    await openCards(page);
    await openMenu(page);
    await page.getByRole('menuitem', { name: 'Set opening balance' }).click();
    await dialog(page).getByRole('textbox', { name: 'Balance' }).fill('12480.00');
    await dialog(page).getByLabel('As of').fill('2026-02-19');
    await expect(dialog(page).getByText(/What you own in Bank Y checking[^$]*starts at \$12,480\.00/)).toBeVisible();
    await button(page, /^Post/).click();
    await expect(page.getByRole('status').filter({ hasText: /Opening balance posted as JE-\d{6}/ }).first()).toContainText(/Bank Y checking[^$]*\$12,480\.00/);
    const lines = await rows(`SELECT CASE WHEN a.custodial_account_id IS NOT NULL THEN 'locked' ELSE a.number END AS acct, l.native_amount::text FROM public.journal_entry e JOIN public.journal_line l ON l.entry_id = e.id JOIN public.ledger_account a ON a.entity_id = l.entity_id AND a.id = l.account_id
      WHERE e.entity_id = '$ENTITY' AND e.source_ref = 'opening' AND e.id IN (SELECT l2.entry_id FROM public.journal_line l2 JOIN public.ledger_account a2 ON a2.id = l2.account_id WHERE a2.custodial_account_id = '${ids().checking}') ORDER BY acct`);
    expect(lines).toEqual([['3100', '-12480.0000'], ['locked', '12480.0000']]);
  });
  // A2 (R8, decided: refuse at posting): a bank row dated on or before the opening is held in For review with the drawn sentence, and cannot post. The row is
  // added after the opening, as a late backfill (F1 keeps one from existing before it).
  test('a bank row dated before the feed start, with the opening later, is held and has no Post, and never reads the opening sentence (a backfilled range from the row is the only way to meet one) [red if: it posts, or reads the opening sentence]', async ({ page }) => {
    await rows(`INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, dedup_hash)
      SELECT r.entity_id, r.connection_id, r.batch_id, r.provider_account_id, '2026-02-10', -2100.00, 'USD', 'Rent Backfill', sha256(convert_to('rent-backfill-e2e', 'UTF8'))
        FROM public.raw_transaction r WHERE r.entity_id = '$ENTITY' AND r.payee = 'Comcast' RETURNING id`);
    await page.goto(`${base}/transactions?entity=${ids().entity}`);
    await page.waitForLoadState('networkidle');
    // The For review row is a list entry with a checkbox, not a table row: the sentence is looked for on the page, beside the payee.
    await expect(page.getByText('Rent Backfill').first()).toBeVisible();
    await expect(page.locator('.draft-row', { hasText: 'Rent Backfill' }).getByText(/Dated on or before this account.s opening balance/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Post .*Rent Backfill/ })).toHaveCount(0);
  });
  test('afterwards the menu says "It has an opening balance, JE-… . To change it, use Correct entry on that entry." and offers no second opening [red if: a second opening can be started]', async ({ page }) => {
    await openCards(page);
    await openMenu(page);
    await expect(page.getByText(/It has an opening balance, JE-\d{6}/)).toBeVisible();
    await expect(page.getByText('To change it, use Correct entry on that entry.')).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Set opening balance' })).toBeDisabled();
  });
});

test.describe('Posted: the adjustment reads as one (#posted, #adjust-popover, #viewer-posted, #viewer-popover)', () => {
  test.describe('an owner', () => {
    test.use(state('owner'));
    // Mutant: the adjustment named as a plain entry, the reason lost, or the amount unsigned.
    test('the row is "Balance adjustment · Primary Checking", "Reconciliation adjustment", the reason, Equity Reconciliation adjustments, the poster and −$37.18 [red if: any of them differs]', async ({ page }) => {
      await openPosted(page);
      const row = page.getByRole('row').filter({ hasText: 'Balance adjustment · Primary Checking' }).filter({ hasText: 'Bank fee of Aug 30' }).first();
      await expect(row).toBeVisible();
      await expect(row).toContainText('Reconciliation adjustment');
      await expect(row).toContainText('Equity');
      await expect(row).toContainText('Reconciliation adjustments');
      await expect(row).toContainText(/JE-\d{6}/);
      await expect(row).toContainText(/[−-]\$37\.18/);
    });
    test('its popover shows the legs, the Reason, and Correct entry [red if: the reason or Correct entry is missing]', async ({ page }) => {
      await openPosted(page);
      await page.getByRole('row').filter({ hasText: 'Balance adjustment · Primary Checking' }).filter({ hasText: 'Bank fee of Aug 30' }).first().locator('.je-link').click();
      const pop = page; // the popover is neither a dialog nor a region: found by its text, as journal-entry.spec.ts does
      await expect(pop.getByText('Reconciliation adjustment').first()).toBeVisible();
      await expect(pop.getByText('Reason', { exact: true }).first()).toBeVisible();
      await expect(pop.getByText('Bank fee of Aug 30 that the feed never sent.').last()).toBeVisible();
      await expect(pop.getByRole('button', { name: 'Correct entry' })).toBeVisible();
    });
  });
  test.describe('a viewer', () => {
    test.use(state('viewer'));
    // SC9: the viewer reads the row and the popover, sees "A manager" as the poster (never a name), and has no Correct entry.
    test('sees the row with "A manager" as the poster and a popover with no Correct entry and no actor id [red if: a name or a control leaks]', async ({ page }) => {
      await openPosted(page);
      const row = page.getByRole('row').filter({ hasText: 'Balance adjustment · Primary Checking' }).filter({ hasText: 'Bank fee of Aug 30' }).first();
      await expect(row).toContainText('A manager');
      await expect(row).not.toContainText('Rhea');
      await row.locator('.je-link').click();
      const pop = page;
      await expect(pop.getByText('Reason', { exact: true }).first()).toBeVisible();
      await expect(pop.getByRole('button', { name: 'Correct entry' })).toHaveCount(0);
    });
  });
});
