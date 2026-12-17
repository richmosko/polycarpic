// POLY-190 C7 (ruling §3 C7): every non-reversal journal line is in its account's currency, whatever the entry's source, held by
// app.check_manual_line (journal_line_13_manual, BEFORE INSERT) as L2a. Hand sources keep L2 (base = native, no rate); an import line may carry a
// rate, only the currency is tied. Each case inserts in a transaction it rolls back, so the deferred entry checks never run.
// Titles end [red if: <fault>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { plant } from './helpers/account';
import { acct } from './helpers/chart';
import { failOf, openSuper } from './helpers/ledger';
import { world, type World } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(() => disconnect());

const OUTSIDE = (entry: string) => `journal entry ${entry} has a line outside its account's currency`;
/** One entry of `source` by the manager, then `lines` inserted one by one; returns the first refusal (or null) and the entry id. Rolled back. */
async function attempt(source: string, lines: { account: string; currency: string; native: string; base: string; rate?: string }[]) {
  const tx = await openSuper(db, w.manager.id);
  try {
    const id: string = (await tx.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-15', 'currency probe', $2) RETURNING id`, [w.e, source]))[0].id;
    for (const [i, l] of lines.entries()) {
      const x = await failOf(tx.q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [id, w.e, i + 1, l.account, l.currency, l.native, l.base, l.rate ?? null]));
      if (x) return { id, x };
    }
    return { id, x: null };
  } finally { await tx.end(); }
}

describe('C7: a line in its account\'s currency, for every source', () => {
  it('an import entry\'s line in EUR on a USD account is refused 23514 at the insert, with L2\'s text  [red if: L2a is missing, so only hand sources are held (the line goes in today)]', async () => {
    const { id, x } = await attempt('import', [{ account: w.cash, currency: 'EUR', native: '-10.0000', base: '-11.0000', rate: '1.1' }]);
    expect([x?.code, x?.message]).toEqual(['23514', OUTSIDE(id)]);
  });
  it('an import entry\'s USD lines on USD accounts go in  [red if: L2a refuses a line in its own currency]', async () => {
    const { x } = await attempt('import', [{ account: w.cash, currency: 'USD', native: '-10.0000', base: '-10.0000' }, { account: w.expenses, currency: 'USD', native: '10.0000', base: '10.0000' }]);
    expect(x).toBeNull();
  });
  it('an import line in EUR with a rate on an EUR account goes in: only the currency is tied for an import, not base = native  [red if: L2a applies the hand rule (base = native, no rate) to imports]', async () => {
    const eur = plant(db, w.e, { number: '1000-901', parent: acct(db, w.e, 'assets').id, cls: 'asset', currency: 'EUR' });
    const { x } = await attempt('import', [{ account: eur, currency: 'EUR', native: '10.0000', base: '11.0000', rate: '1.1' }]);
    expect(x).toBeNull();
  });
  it('a hand entry\'s line in EUR on a USD account is still refused with the same text (L2 kept)  [red if: the replaced body drops L2]', async () => {
    const { id, x } = await attempt('manual', [{ account: w.expenses, currency: 'EUR', native: '10.0000', base: '10.0000' }]);
    expect([x?.code, x?.message]).toEqual(['23514', OUTSIDE(id)]);
  });
});
