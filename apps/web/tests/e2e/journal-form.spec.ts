// POLY-242: the journal form on the read-only views of a posted entry, on the running server (ruling.md K8, K9 @ fdeb90acd; design.md "Journal form").
// One entry typed D1 C1 D2 C2 in New journal entry, then read on Posted's Journal ID popover (ManualPopover) and on General Ledger's Journal entries
// card (EntryDetail): debits first, credits after and indented, each side in its typed order, amounts in their own column with no sign. The
// function and its callers are pinned in register.test.ts and debit-first.static.test.ts. Books: journal-fixtures.ts's Journal Trust, as its owner.
// Titles end [red if: <mutation>].
import { expect, type Locator, type Page } from '@playwright/test';
import { base, seed, test } from './support.ts';
import type { SeededJournal } from './journal-fixtures.ts';

const ids = () => seed<SeededJournal>('journal.json');
const dialog = (p: Page) => p.getByRole('dialog');
const DESCRIPTION = 'Dock fees and loan payment, mixed order';
/** Typed order: D1 Office supplies 30.00, C1 Consulting income 45.00, D2 Sailboat 20.00, C2 Boat loan 5.00. */
const TYPED: [RegExp, 'Debit' | 'Credit', string][] = [
  [/Office supplies/, 'Debit', '30.00'],
  [/Consulting income/, 'Credit', '45.00'],
  [/Sailboat/, 'Debit', '20.00'],
  [/Boat loan/, 'Credit', '5.00'],
];
const SHOWN = [['Office supplies', 'dr', '$30.00'], ['Sailboat', 'dr', '$20.00'], ['Consulting income', 'cr', '$45.00'], ['Boat loan', 'cr', '$5.00']];

async function entryOf(description: string): Promise<{ id: string; number: string }> {
  const s = seed<{ testServer: unknown }>('seeds.json');
  process.env.POLY_TEST_SERVER = JSON.stringify(s.testServer);
  const { must } = await import('../../../../tests/db/helpers/sql.ts');
  const r = must(`SELECT id, journal_number::text FROM public.journal_entry WHERE entity_id = '${ids().entity}' AND description = '${description.replace(/'/g, "''")}' ORDER BY journal_number DESC LIMIT 1`, ids().db).rows;
  return { id: r[0]![0]!, number: r[0]![1]! };
}
/** Each drawn leg of a block: its account text, which amount column holds a figure, the figure, and whether it is the indented credit row. */
async function legs(scope: Locator): Promise<{ text: string; col: string; amount: string; cr: boolean; x: number }[]> {
  return scope.locator('.trail-row').evaluateAll((rows) =>
    rows.map((r) => {
      const dr = r.querySelector('.trail-dr')?.textContent?.trim() ?? '';
      const cr = r.querySelector('.trail-cr')?.textContent?.trim() ?? '';
      const acct = r.querySelector('[data-testid="leg-acct"]');
      return { text: r.textContent ?? '', col: dr ? 'dr' : cr ? 'cr' : '', amount: dr || cr, cr: r.classList.contains('trail-row-cr'), x: acct ? acct.getBoundingClientRect().x : NaN };
    }),
  );
}
function expectForm(got: Awaited<ReturnType<typeof legs>>, step: number, where: string): void {
  expect(got.map((g) => SHOWN.findIndex(([name]) => g.text.includes(name!))), `${where}: debits first, each side in typed order`).toEqual([0, 1, 2, 3]);
  expect(got.map((g) => [g.col, g.amount]), `${where}: each amount in its own column, no sign`).toEqual(SHOWN.map(([, col, amount]) => [col, amount]));
  expect(got.map((g) => g.cr), `${where}: the credit rows are the indented ones`).toEqual([false, false, true, true]);
  expect(got.some((g) => /−|-\$/.test(g.amount)), `${where}: no minus`).toBe(false);
  expect(Math.round(got[2]!.x - got[0]!.x), `${where}: a credit is one step in`).toBe(step);
  expect(Math.round(got[3]!.x - got[1]!.x), `${where}: a credit is one step in`).toBe(step);
}

test.describe('POLY-262: the journal form on posted entries', () => {
  test.use({ storageState: 'tests/e2e/.auth/rev-owner.json' });
  test.describe.configure({ mode: 'serial' });

  test('an entry typed D1 C1 D2 C2 posts in the order typed  [red if: the form reorders the lines]', async ({ page }) => {
    await page.goto(`${base}/transactions?entity=${ids().entity}`);
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'New journal entry', exact: true }).click();
    await dialog(page).getByRole('textbox', { name: 'Description' }).fill(DESCRIPTION);
    for (const [i, [acct, side, amount]] of TYPED.entries()) {
      if (i >= 2) await page.getByRole('button', { name: 'Add line', exact: true }).click();
      await dialog(page).getByRole('combobox', { name: `Account, line ${i + 1}` }).click();
      await page.keyboard.type(acct.source);
      await page.getByRole('treeitem', { name: acct }).first().click();
      await dialog(page).getByRole('textbox', { name: `${side}, line ${i + 1}` }).fill(amount);
    }
    for (const [i, [acct]] of TYPED.entries()) await expect(dialog(page).getByRole('combobox', { name: `Account, line ${i + 1}` })).toContainText(acct);
    await page.getByRole('button', { name: 'Post entry', exact: true }).click();
    await expect(page.getByText(new RegExp(`Posted as JE-\\d{6} · ${DESCRIPTION}`))).toBeVisible();
  });

  for (const vp of [{ width: 1280, height: 800, step: 24 }, { width: 390, height: 844, step: 16 }]) {
    test(`at ${vp.width}: the Journal ID popover and the Journal entries card read debits first, credits indented  [red if: a view keeps the stored order, or signs a credit]`, async ({ page }) => {
      await page.setViewportSize(vp);
      const e = await entryOf(DESCRIPTION);
      const jid = `JE-${e.number.padStart(6, '0')}`;
      await page.goto(`${base}/transactions?entity=${ids().entity}`);
      await page.waitForLoadState('networkidle');
      await page.getByRole('tab', { name: /^Posted/ }).click();
      await page.getByRole('button', { name: jid, exact: true }).first().click();
      const pop = page.getByRole('dialog', { name: new RegExp(`^Journal entry ${jid}`) });
      await expect(pop).toContainText('Boat loan');
      expectForm(await legs(pop), vp.step, 'popover');
      await page.goto(`${base}/general-ledger?entity=${ids().entity}&focus=${e.id}#je-${e.number.padStart(6, '0')}`);
      await page.waitForLoadState('networkidle');
      const card = page.getByTestId('entry-detail');
      await expect(card).toContainText('Boat loan'); // waits out "Loading this entry"
      expectForm(await legs(card), vp.step, 'Journal entries card');
    });
  }
});
