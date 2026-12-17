// POLY-190 C14 (ruling §0): a replacement entry needs a matching reversal, for every source. One table over the four sources: each a committed original,
// then a replacement of it with no reversal, as the manager through a real session. The hand sources are refused by check_manual_entry R1 (0055:587,
// deferred, run here with SET CONSTRAINTS … IMMEDIATE so no other deferred check answers first); an import replacement is refused at its insert by
// repoint_import_drafts (0057:21). Each row has a passing twin: the same replacement after its reversal. Green today (C14 is met in the database);
// shown red on a copy of check_manual_entry with R1's branch removed. Titles end [red if: <fault>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { postedImport } from './helpers/import-correct';
import { asUser, handAccounts, rawEntry, rawLine, refusedAt, type HandAccounts, type Q } from './helpers/manual';
import { raw, rowsOf, world, type World } from './helpers/posting';
import { connect, disconnect } from './helpers/web-api';

let db: string;
let w: World;
let h: HandAccounts;
beforeAll(async () => {
  db = cloneMigrated();
  connect(db);
  w = await world(db);
  raw(w, { date: '2020-01-01' }); // an adjustment needs a feed start on or before its date (as manual-entry-guards.test.ts)
  h = await handAccounts(w);
});
afterAll(() => disconnect());

const D = '10.0000';
const neg = (a: string) => (a.startsWith('-') ? a.slice(1) : `-${a}`);
let freshN = 0;
const fresh = (): string => rowsOf(db, `INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
  SELECT entity_id, '${1700 + ++freshN}', 'Replace asset ${freshN}', 'asset', 'debit', 'USD', id FROM public.ledger_account WHERE entity_id = '${w.e}' AND system_key = 'assets' RETURNING id`)[0]![0]!;
const acct3200 = () => rowsOf(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${w.e}' AND number = '3200'`)[0]![0]!;

type Src = 'manual' | 'opening' | 'adjustment' | 'import';
/** Two lines per source that its own rules accept. */
const linesFor = (src: Exclude<Src, 'import'>): [string, string][] =>
  src === 'manual' ? [[w.expenses, D], [w.income, neg(D)]] : src === 'opening' ? [[fresh(), D], [h.obe, neg(D)]] : [[h.custodialCash, D], [acct3200(), neg(D)]];
const entryOf = async (q: Q, src: Exclude<Src, 'import'>, lines: [string, string][], o: { replaces?: string; reverses?: string } = {}) => {
  const id = await rawEntry(q, w, o.reverses ? null : src, o);
  for (const [i, [a, amt]] of lines.entries()) await rawLine(q, w, id, i + 1, a, o.reverses ? neg(amt) : amt);
  return id;
};
/** A committed original of `src`, and the lines it holds. */
async function original(src: Src): Promise<{ id: string; lines: [string, string][] }> {
  if (src === 'import') {
    const e = await postedImport(w, 1);
    return { id: e.entry, lines: rowsOf(db, `SELECT account_id, native_amount::text FROM public.journal_line WHERE entry_id = '${e.entry}' ORDER BY line_no`) as [string, string][] };
  }
  const lines = linesFor(src);
  return { id: await asUser(w.manager, (q) => entryOf(q, src, lines)), lines };
}
/** The replacement statement alone, so the refusal is the replacement's own. */
const replace = async (q: Q, src: Src, o: { id: string; lines: [string, string][] }) => {
  const id = await rawEntry(q, w, src, { replaces: o.id });
  if (src !== 'import') await q('SET CONSTRAINTS public.journal_entry_45_manual IMMEDIATE');
  return id;
};
const UUID = '[0-9a-f-]{36}';
const TEXT: Record<Src, RegExp> = {
  manual: new RegExp(`^journal entry ${UUID} replaces an entry that is not reversed$`),
  opening: new RegExp(`^journal entry ${UUID} replaces an entry that is not reversed$`),
  adjustment: new RegExp(`^journal entry ${UUID} replaces an entry that is not reversed$`),
  import: new RegExp(`^journal entry ${UUID} replaces an entry that is not reversed in this transaction$`),
};

describe('C14: every source\'s replacement needs a reversal', () => {
  it.each(['manual', 'opening', 'adjustment', 'import'] as const)('%s: a replacement with no reversal is refused 23514 with the source\'s own text  [red if: the source\'s rule is removed (R1 in check_manual_entry, or repoint_import_drafts)]', async (src) => {
    const o = await original(src);
    const f = await refusedAt(w.manager, (q) => replace(q, src, o));
    expect(f.code).toBe('23514');
    expect(f.message).toMatch(TEXT[src]);
    expect(rowsOf(db, `SELECT count(*) FROM public.journal_entry WHERE replaces_entry_id = '${o.id}'`)).toEqual([['0']]);
  });
  it.each(['manual', 'opening', 'adjustment'] as const)('%s, the passing twin: reversed first in the same transaction, the replacement\'s R1 holds  [red if: R1 refuses a reversed original]', async (src) => {
    const o = await original(src);
    await asUser(w.manager, async (q) => {
      await entryOf(q, src, o.lines, { reverses: o.id });
      await entryOf(q, src, o.lines, { replaces: o.id });
      await q('SET CONSTRAINTS ALL IMMEDIATE'); // every deferred check of the three entries runs now, R1 among them
      throw new Error('qa: rolled back on purpose');
    }).catch((e: any) => expect(String(e?.message ?? e)).toContain('qa: rolled back on purpose'));
  });
});
