// POLY-212d K1 (ruling.md @ 58b9e544 §8 Copy, §10 K1; seceng SC12): POLY-209's T3 fidelity check, run on a Trust source after two moves made through
// the product functions (moveAccountPreview, then moveAccount with the preview's expect): a moved subtree (5200 with 5205 and 5210, under 5150) and a
// moved four-digit template account outside the groups (3305, under the equity root 3000, where it takes a P-NNN number). This file is about template
// accounts, so its source names the 'trust' template. Expected rows are the source's own, read back. Red until the build: moveAccount does not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { acct } from './helpers/chart';
import { copyAs, createAs } from './helpers/chart-templates';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const rows = (sql: string) => must(sql, f.db).rows;
const idOf = (e: string, number: string) => rows(`SELECT id FROM public.ledger_account WHERE entity_id = '${e}' AND number = '${number}'`)[0]![0]!;
const as = <T>(fn: (tx: any) => Promise<T>) => f.tenant(O, fn);
const copyable = (e: string) => rows(`SELECT a.number, a.name, p.number, a.class, a.normal_side, a.contra::text, coalesce(a.tax_tag, '')
    FROM public.ledger_account a JOIN public.ledger_account p ON p.id = a.parent_id
    WHERE a.entity_id = '${e}' AND a.system_key IS NULL AND a.custodial_account_id IS NULL AND a.inactive_at IS NULL ORDER BY a.number COLLATE "C"`);
const ownRows = (e: string) => rows(`SELECT a.number, a.name, p.number, a.class, a.normal_side, a.contra::text, coalesce(a.tax_tag, '')
    FROM public.ledger_account a JOIN public.ledger_account p ON p.id = a.parent_id
    WHERE a.entity_id = '${e}' AND a.system_key IS NULL ORDER BY a.number COLLATE "C"`);
/** The product's two steps: preview, then move with the preview's expect. Returns the preview's rows' [from, to]. */
async function moved(e: string, account: string, parent: string): Promise<[string, string][]> {
  const p = await as((tx) => L.moveAccountPreview(tx, e, account, parent));
  await as((tx) => L.moveAccount(tx, e, account, parent, p.expect));
  return p.rows.map((r: any) => [r.from, r.to]);
}

describe('K1: a chart copied after moves matches its source row for row', () => {
  let s: string;
  let t: { id: string };
  let subtree: [string, string][];
  let single: [string, string][];
  beforeAll(async () => {
    s = await createAs(f, O, 'trust');
    subtree = await moved(s, idOf(s, '5200'), idOf(s, '5150'));
    single = await moved(s, idOf(s, '3305'), acct(f.db, s, 'equity').id);
    t = await copyAs(f, O, 'trust', s);
  }, 120_000);

  // §4: 5150's highest child is 5180, so 5200 takes 5181; its children sit under a level-2 category and take P-NNN.
  it('the moves numbered as §4 rules: 5200 -> 5181, 5205 -> 5181-001, 5210 -> 5181-002; 3305 -> 3000-001', () => {
    expect(subtree).toEqual([['5200', '5181'], ['5205', '5181-001'], ['5210', '5181-002']]);
    expect(single).toEqual([['3305', '3000-001']]);
  });
  // Mutants: a moved row's number not P7-shaped (the copy's createAccountAt refuses it: a copy_row); the copy renumbering; a parent not carried.
  it('the target\'s own rows equal the source\'s copyable rows on number, name, parent number, class, side, contra and tag', () => {
    expect(ownRows(t.id)).toEqual(copyable(s));
    expect(ownRows(t.id).filter((r) => ['5181', '5181-001', '5181-002', '3000-001'].includes(r[0]!)).map((r) => [r[0], r[2]]))
      .toEqual([['3000-001', '3000'], ['5181', '5150'], ['5181-001', '5181'], ['5181-002', '5181']]);
  });
});
