// POLY-211: journal entries by hand on the running server (DESIGN § Journal entries by hand, styled-screens/journal-entry.html at 9672e39a; ruling
// Addenda 1 and 2; seceng SC7, SC10). The drawn texts and accessible names are the contract; apostrophes are matched with `.` so a straight or a
// typographic one both pass. The books are journal-fixtures.ts's (Journal Trust: the review owner's, the review viewer a viewer). Cases run in file order.
import { expect, type Page } from '@playwright/test';
import { base, seed, test, typeToFind } from './support.ts';
import type { SeededJournal } from './journal-fixtures.ts';

const state = (who: 'owner' | 'viewer') => ({ storageState: `tests/e2e/.auth/rev-${who}.json` });
const ids = () => seed<SeededJournal>('journal.json');
const dialog = (page: Page) => page.getByRole('dialog');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const tab = (page: Page, name: 'For review' | 'Posted') => page.getByRole('tab', { name: new RegExp(`^${name}`) });
async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${base}${path}entity=${ids().entity}`);
  await page.waitForLoadState('networkidle');
}
const transactions = (page: Page) => open(page, '/transactions?');
/** The toast is laid out: its icon is small and its text lies inside the viewport (an unstyled toast drew a page-sized icon and no text). */
async function expectToastLaidOut(page: Page): Promise<void> {
  const toast = page.getByRole('status').filter({ hasText: /JE-\d{6}/ }).first();
  await expect(toast).toBeVisible();
  const size = page.viewportSize()!;
  const text = await toast.boundingBox();
  expect(text, 'the toast has a box').not.toBeNull();
  expect(text!.width, 'the toast is not wider than the viewport').toBeLessThanOrEqual(size.width);
  expect(text!.x, 'inside on the left').toBeGreaterThanOrEqual(0);
  expect(text!.y, 'inside at the top').toBeGreaterThanOrEqual(0);
  expect(text!.x + text!.width, 'inside on the right').toBeLessThanOrEqual(size.width);
  expect(text!.y + text!.height, 'inside at the bottom').toBeLessThanOrEqual(size.height);
  const icons = toast.locator('svg');
  for (let i = 0; i < (await icons.count()); i++) {
    const box = await icons.nth(i).boundingBox();
    if (box) expect(box.width, `toast icon ${i} is at most 32px wide`).toBeLessThanOrEqual(32);
  }
}

/** Hand entries in the database with this description, whatever the page shows (SC7: a page that hides a duplicate must not pass). */
async function entriesNamed(description: string): Promise<number> {
  const s = seed<{ testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  const q = description.replace(/'/g, "''");
  return Number(must(`SELECT count(*) FROM public.journal_entry WHERE entity_id = '${ids().entity}' AND description = '${q}'`, ids().db).rows[0]![0]);
}
const chooseAccount = async (page: Page, line: number, option: RegExp) => {
  await dialog(page).getByRole('combobox', { name: `Account, line ${line}` }).click();
  await typeToFind(page, option); // POLY-209 §5: the grouped picker shows options once something is typed
  await page.getByRole('option', { name: option }).click();
};
/** Fill New journal entry with a three-line entry: expense debited 30.00, asset debited 20.00, income credited 50.00. */
async function fillThree(page: Page, description: string): Promise<void> {
  await dialog(page).getByRole('textbox', { name: 'Description' }).fill(description);
  await chooseAccount(page, 1, /Office supplies/);
  await dialog(page).getByRole('textbox', { name: 'Debit, line 1' }).fill('30.00');
  await chooseAccount(page, 2, /Sailboat/);
  await dialog(page).getByRole('textbox', { name: 'Debit, line 2' }).fill('20.00');
  await button(page, 'Add line').click();
  await chooseAccount(page, 3, /Consulting income/);
  await dialog(page).getByRole('textbox', { name: 'Credit, line 3' }).fill('50.00');
}

test.describe.configure({ mode: 'default' });

test.describe('a viewer sees no post control', () => {
  test.use(state('viewer'));
  test('no New journal entry on Transactions, no menu item on the chart, and no Correct entry  [red if: a control is offered to a viewer]', async ({ page }) => {
    await transactions(page);
    await expect(button(page, 'New journal entry')).toHaveCount(0);
    await tab(page, 'Posted').click();
    await expect(button(page, 'Correct entry')).toHaveCount(0);
    await open(page, '/general-ledger?');
    await expect(page.getByRole('menuitem', { name: /New journal entry|Set opening balance/ })).toHaveCount(0);
  });
});

test.describe('an owner posts, sees, corrects and opens', () => {
  test.use(state('owner'));

  test('New journal entry: a three-line entry balances live, posts, and shows on Posted with a Journal ID toast and a Manual journal entry source line', async ({ page }) => {
    await transactions(page);
    await button(page, 'New journal entry').click();
    await expect(dialog(page).getByText('New journal entry', { exact: true })).toBeVisible();
    await expect(button(page, 'Post entry')).toHaveAttribute('aria-disabled', 'true');
    await fillThree(page, 'Marina fees and dock repair');
    await expect(dialog(page).getByText(/Balanced · \$50\.00/)).toBeVisible();
    await expect(button(page, 'Post entry')).not.toHaveAttribute('aria-disabled', 'true');
    await button(page, 'Post entry').click();
    await expect(page.getByText(/Posted as JE-\d{6} · Marina fees and dock repair/)).toBeVisible();
    await expectToastLaidOut(page);
    await tab(page, 'Posted').click();
    const row = page.getByText('Marina fees and dock repair').first();
    await expect(row).toBeVisible();
    await expect(page.getByText('Manual journal entry').first()).toBeVisible();
    await expect(page.getByText('3 lines').first()).toBeVisible();
  });

  test('the picker options read Dr on an asset and Cr on a liability, and the chosen line reads Normal balance (Addendum 2, design db0c8505)', async ({ page }) => {
    await transactions(page);
    await button(page, 'New journal entry').click();
    await dialog(page).getByRole('combobox', { name: 'Account, line 1' }).click();
    await typeToFind(page, 'Boat loan'); // POLY-209 §5; "Sailboat" is no word start of "boat", so each is found by its own words
    await expect(page.getByRole('option', { name: /Boat loan/ })).toContainText('Cr');
    await page.getByLabel('Search by name').fill('Sailboat');
    await expect(page.getByRole('option', { name: /Sailboat/ })).toContainText('Dr');
    // POLY-218: the picker's Dr/Cr is plain mono text with its meaning in the title, never the browser's dotted abbr underline
    expect(await page.getByRole('option', { name: /Sailboat/ }).locator('abbr').evaluate((a) => getComputedStyle(a).textDecorationLine), 'no underline on the picker tag').toBe('none');
    await page.getByRole('option', { name: /Sailboat/ }).click();
    await expect(dialog(page).getByText('Normal balance Dr')).toBeVisible();
  });

  test('POLY-235: the account list says more follow with a shadow at its foot, then under its header once scrolled; "Not listed" is one closed line that opens  [red if: a list that scrolls shows no cue, or the foot takes the list\'s room]', async ({ page }) => {
    await transactions(page);
    await button(page, 'New journal entry').click();
    await dialog(page).getByRole('combobox', { name: 'Account, line 1' }).click();
    const list = page.getByTestId('combo-list');
    const box = page.getByRole('listbox', { name: 'Accounts' });
    // Every group open, so the list is longer than its room.
    await box.getByRole('button', { name: 'show' }).click();
    for (const h of await box.locator('button[aria-expanded="false"]').all()) await h.click();
    expect(await box.evaluate((u) => u.scrollHeight > u.clientHeight), 'the open list scrolls').toBe(true);
    await expect(list).toHaveClass(/combo-list--more-below/);
    await expect(list).not.toHaveClass(/combo-list--more-above/);
    await box.evaluate((u) => u.scrollTo({ top: u.scrollHeight }));
    await expect(list).toHaveClass(/combo-list--more-above/);
    await expect(list).not.toHaveClass(/combo-list--more-below/);
    const why = page.getByTestId('picker-why');
    await expect(why.locator('summary')).toHaveText(/Why some accounts aren.t listed/);
    await expect(why.getByText(/Not listed: bank, brokerage and card accounts/)).toBeHidden();
    expect((await why.boundingBox())!.height, 'closed, the foot is one line').toBeLessThan(40);
    await why.locator('summary').click();
    await expect(why.getByText(/Not listed: bank, brokerage and card accounts/)).toBeVisible();
  });
  test('POLY-218: "Debit and credit, in plain words" opens its own popover over the lines; the dialog does not move, and a press outside closes it; its label is one line  [red if: it expands in place and pushes the lines down, or the label wraps]', async ({ page }) => {
    await transactions(page);
    await button(page, 'New journal entry').click();
    const d = page.getByRole('dialog', { name: 'New journal entry' });
    const table = d.getByRole('table');
    const before = (await table.boundingBox())!.y;
    const open = d.getByRole('button', { name: 'Debit and credit, in plain words' });
    // its label is one line at desktop and at 390 (it once took the 24px icon-button size and wrapped a word per line)
    const oneLine = () => open.evaluate((b) => { const tops = new Set<number>(); const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); for (let n = w.nextNode(); n; n = w.nextNode()) { const r = document.createRange(); r.selectNodeContents(n); for (const x of r.getClientRects()) if (x.width > 0) tops.add(Math.round(x.top)); } return tops.size; });
    expect(await oneLine(), 'the label is one line at desktop').toBe(1);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await oneLine(), 'the label is one line at 390').toBe(1);
    await page.setViewportSize({ width: 1280, height: 720 });
    await open.click();
    await expect(open).toHaveAttribute('aria-expanded', 'true');
    const pop = page.getByRole('dialog', { name: 'Debit and credit, in plain words' });
    await expect(pop).toContainText('Each account carries its normal balance, Dr or Cr');
    expect((await table.boundingBox())!.y, 'the lines stay where they were').toBe(before);
    await d.getByText('Lines', { exact: true }).click();
    await expect(pop).toHaveCount(0);
  });

  test('the Journal ID popover lists the legs and offers Correct entry; correcting rolls into one Corrected row with the original and its reversal in the trail', async ({ page }) => {
    await transactions(page);
    await tab(page, 'Posted').click();
    await page.getByRole('button', { name: /^JE-\d{6}$/ }).first().click();
    await expect(page.getByText(/Sailboat/).first()).toBeVisible();
    await button(page, 'Correct entry').click();
    await expect(dialog(page).getByText(/Manual journal entry · .* · posted by Rhea Owner · Corrects JE-\d{6}/)).toBeVisible();
    await expect(button(page, 'Post correction')).toHaveAttribute('aria-disabled', 'true');
    await dialog(page).getByRole('textbox', { name: 'Description' }).fill('Marina fees and dock repair, corrected');
    await expect(button(page, 'Post correction')).not.toHaveAttribute('aria-disabled', 'true');
    await button(page, 'Post correction').click();
    await expect(page.getByText(/Corrected JE-\d{6}: reversed by JE-\d{6}, replaced by JE-\d{6}/)).toBeVisible();
    await expectToastLaidOut(page);
    await tab(page, 'Posted').click();
    await expect(page.getByText('Marina fees and dock repair, corrected').first()).toBeVisible();
    await expect(page.getByText('Corrected', { exact: true }).first()).toBeVisible();
    expect(await page.getByText('Corrected', { exact: true }).first().evaluate((el) => { const c = getComputedStyle(el); return `${c.borderTopWidth} ${c.borderTopColor}`; }), 'the Corrected badge has a border').not.toMatch(/^0px|rgba\(0, 0, 0, 0\)/);
    await page.getByRole('button', { name: /^JE-\d{6}$/ }).first().click();
    await expect(page.getByText(/Reversal of JE-\d{6}/)).toBeVisible();
  });

  test('Set opening balance from the chart menu: an asset reads "Normal balance Dr · What you own in … starts at …"; Post opening balance posts one row; the menu then keeps it, aria-disabled, with the reason', async ({ page }) => {
    await open(page, '/general-ledger?');
    await page.getByRole('button', { name: /^Actions for .*Sailboat$/ }).click();
    await page.getByRole('menuitem', { name: 'Set opening balance' }).click();
    await dialog(page).getByRole('textbox', { name: 'Balance' }).fill('12500.00');
    await expect(dialog(page).getByText(/Normal balance Dr · What you own in Sailboat starts at \$12,500\.00\./)).toBeVisible();
    await button(page, 'Post opening balance').click();
    await expect(page.getByText(/Opening balance posted as JE-\d{6} · Sailboat \$12,500\.00/)).toBeVisible();
    await page.getByRole('button', { name: /^Actions for .*Sailboat$/ }).click();
    const item = page.getByRole('menuitem', { name: /Set opening balance/ });
    await expect(item).toHaveAttribute('aria-disabled', 'true');
    await expect(item).toHaveAccessibleDescription(/It has an opening balance, JE-\d{6}\. To change it, use Correct entry on that entry\./);
  });

  test('a liability reads "Normal balance Cr · What you owe on … starts at …"', async ({ page }) => {
    await open(page, '/general-ledger?');
    await page.getByRole('button', { name: /^Actions for .*Boat loan$/ }).click();
    await page.getByRole('menuitem', { name: 'Set opening balance' }).click();
    await dialog(page).getByRole('textbox', { name: 'Balance' }).fill('9000.00');
    await expect(dialog(page).getByText(/Normal balance Cr · What you owe on Boat loan starts at \$9,000\.00\./)).toBeVisible();
    await button(page, 'Cancel').click();
  });

  // SC7: Post is disabled synchronously on the first activation, before any await, for Enter as well as a click.
  test('a double click on Post entry leaves exactly one new entry (SC7)', async ({ page }) => {
    await transactions(page);
    await tab(page, 'Posted').click();
    const before = await page.getByRole('button', { name: /^JE-\d{6}$/ }).count();
    await button(page, 'New journal entry').click();
    await fillThree(page, 'Double click once');
    await button(page, 'Post entry').dblclick();
    await expect(page.getByText(/Posted as JE-\d{6} · Double click once/)).toBeVisible();
    await page.reload();
    await page.waitForLoadState('networkidle');
    await tab(page, 'Posted').click();
    await expect(page.getByText('Double click once')).toHaveCount(1);
    expect(await page.getByRole('button', { name: /^JE-\d{6}$/ }).count()).toBe(before + 1);
    expect(await entriesNamed('Double click once'), 'one entry in the database').toBe(1);
  });

  test('a double Enter on the focused Post entry leaves exactly one new entry (SC7)', async ({ page }) => {
    await transactions(page);
    await button(page, 'New journal entry').click();
    await fillThree(page, 'Double enter once');
    await button(page, 'Post entry').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(page.getByText(/Posted as JE-\d{6} · Double enter once/)).toBeVisible();
    await page.reload();
    await page.waitForLoadState('networkidle');
    await tab(page, 'Posted').click();
    await expect(page.getByText('Double enter once')).toHaveCount(1);
    expect(await entriesNamed('Double enter once'), 'one entry in the database').toBe(1);
  });

  // SC7 part 2: the three no-answer texts do not claim nothing was saved; the fields stay and the button comes back.
  test('no answer on New journal entry: the Addendum 1 text, fields kept, Post entry back', async ({ page }) => {
    await transactions(page);
    await page.route('**/api/v1/entities/*/journal-entries', (route) => route.abort());
    await button(page, 'New journal entry').click();
    await fillThree(page, 'Lost in transit');
    await button(page, 'Post entry').click();
    await expect(page.getByText(/No answer\./)).toBeVisible();
    await expect(dialog(page).getByText(/The server didn.t answer, so we can.t tell whether it was posted\. Check Posted before you try again\./)).toBeVisible();
    await expect(dialog(page).getByRole('textbox', { name: 'Description' })).toHaveValue('Lost in transit');
    await expect(button(page, 'Post entry')).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText(/nothing was saved/)).toHaveCount(0);
  });

  test('no answer on Set opening balance: its own Addendum 1 text, the balance kept, Post opening balance back', async ({ page }) => {
    await open(page, '/general-ledger?');
    await page.route('**/api/v1/entities/*/journal-entries', (route) => route.abort());
    await page.getByRole('button', { name: /^Actions for .*Boat loan$/ }).click();
    await page.getByRole('menuitem', { name: 'Set opening balance' }).click();
    await dialog(page).getByRole('textbox', { name: 'Balance' }).fill('9000.00');
    await button(page, 'Post opening balance').click();
    await expect(dialog(page).getByText(/The server didn.t answer, so we can.t tell whether the opening balance was posted\. Check Posted before you try again\./)).toBeVisible();
    await expect(dialog(page).getByRole('textbox', { name: 'Balance' })).toHaveValue('9000.00');
    await expect(button(page, 'Post opening balance')).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText(/nothing was saved/)).toHaveCount(0);
  });

  test('no answer on Correct entry: its own Addendum 1 text, the description kept, Post correction back', async ({ page }) => {
    await page.route('**/api/v1/entities/*/journal-entries/*/correct', (route) => route.abort());
    await transactions(page);
    await tab(page, 'Posted').click();
    await page.getByRole('button', { name: /^JE-\d{6}$/ }).first().click();
    await button(page, 'Correct entry').click();
    await dialog(page).getByRole('textbox', { name: 'Description' }).fill('never lands');
    await button(page, 'Post correction').click();
    await expect(dialog(page).getByText(/The server didn.t answer, so we can.t tell whether the correction was posted\. Check Posted before you try again\./)).toBeVisible();
    await expect(dialog(page).getByRole('textbox', { name: 'Description' })).toHaveValue('never lands');
    await expect(button(page, 'Post correction')).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText(/nothing was saved/)).toHaveCount(0);
  });

  test('a server refusal shows its exact text: 422 not_postable names the account and the line, and nothing is posted', async ({ page }) => {
    await transactions(page);
    await page.route('**/api/v1/entities/*/journal-entries', (route) => route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ code: 'not_postable', line: 2 }) }));
    await button(page, 'New journal entry').click();
    await fillThree(page, 'Refused once');
    await button(page, 'Post entry').click();
    await expect(dialog(page).getByText(/Not posted\./)).toBeVisible();
    await expect(dialog(page).getByText(/can.t take entries by hand, so nothing was saved\. Choose another account for line 2\./)).toBeVisible();
    await expect(dialog(page).getByText(/Can.t take entries by hand\. Choose another account\./)).toBeVisible();
  });

  // Design check P4 (spec line @ 7b711ade): after in_feed_range, Post entry is aria-disabled with the footer hint until the date or the account changes.
  test('after an in_feed_range refusal Post entry is disabled with "Choose a date before Sep 11, 2026, or another account for line 2, to post." until the date changes [red if: Post stays live, the hint differs, or it stays disabled after an edit]', async ({ page }) => {
    await transactions(page);
    await page.route('**/api/v1/entities/*/journal-entries', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'in_feed_range', line: 2, feedStart: '2026-09-11' }) }));
    await button(page, 'New journal entry').click();
    await fillThree(page, 'Refused by a feed');
    await button(page, 'Post entry').click();
    await expect(dialog(page).getByText(/Not posted\./)).toBeVisible();
    await expect(button(page, 'Post entry')).toHaveAttribute('aria-disabled', 'true');
    await expect(dialog(page).getByText('Choose a date before Sep 11, 2026, or another account for line 2, to post.', { exact: true })).toBeVisible();
    await dialog(page).getByLabel('Date').fill('2026-09-01');
    await expect(dialog(page).getByText(/or another account for line 2, to post/)).toHaveCount(0);
    await expect(button(page, 'Post entry')).not.toHaveAttribute('aria-disabled', 'true');
  });

  // Design db0c8505 / 7704d9da: an account made inactive since the entry was posted. The popover leg reads "(inactive)" after the account (no badge); the
  // Correct entry dialog keeps the line and shows the inactive error under it ("Inactive: it takes no new entries. Choose another account."), and Post correction waits.
  test('an account made inactive after posting: the popover leg reads "(inactive)" after the account, and Correct entry shows the inactive error on that line', async ({ page }) => {
    const s = seed<{ testServer: unknown }>('seeds.json');
    process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
    const { must } = await import('../../../../tests/db/helpers/sql.ts');
    const mk = (parentKey: string, number: string, name: string, cls: string, side: string) =>
      must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
        SELECT entity_id, '${number}', '${name}', '${cls}', '${side}', 'USD', id FROM public.ledger_account WHERE entity_id = '${ids().entity}' AND system_key = '${parentKey}'`, ids().db);
    mk('assets', '1470', 'Dormant asset', 'asset', 'debit');
    mk('equity', '3470', 'Dormant capital', 'equity', 'credit');
    await transactions(page);
    for (const [description, first, second] of [['Dormant out', ['Debit', 'Dormant asset'], ['Credit', 'Dormant capital']], ['Dormant back', ['Credit', 'Dormant asset'], ['Debit', 'Dormant capital']]] as const) {
      await button(page, 'New journal entry').click();
      await dialog(page).getByRole('textbox', { name: 'Description' }).fill(description);
      await chooseAccount(page, 1, new RegExp(first[1]));
      await dialog(page).getByRole('textbox', { name: `${first[0]}, line 1` }).fill('5.00');
      await chooseAccount(page, 2, new RegExp(second[1]));
      await dialog(page).getByRole('textbox', { name: `${second[0]}, line 2` }).fill('5.00');
      await button(page, 'Post entry').click();
      await expect(page.getByText(new RegExp(`Posted as JE-\\d{6} · ${description}`))).toBeVisible();
    }
    // its balance is zero again, so it may go inactive (0052's L3 refuses a balance)
    must(`UPDATE public.ledger_account SET inactive_at = now() WHERE entity_id = '${ids().entity}' AND number = '1470'`, ids().db);
    await transactions(page);
    await tab(page, 'Posted').click();
    await page.getByRole('row').filter({ hasText: 'Dormant out' }).getByRole('button', { name: /^JE-\d{6}$/ }).click();
    const leg = page.locator('.leg-acct').filter({ hasText: 'Dormant asset' });
    await expect(leg).toContainText(/Dormant asset\s*\(inactive\)/);
    await expect(leg.locator('.leg-inactive')).toHaveText('(inactive)');
    await button(page, 'Correct entry').click();
    await expect(dialog(page).getByText('Inactive: it takes no new entries. Choose another account.')).toBeVisible();
    await expect(button(page, 'Post correction')).toHaveAttribute('aria-disabled', 'true');
  });
});
