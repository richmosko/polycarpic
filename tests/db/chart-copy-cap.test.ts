// POLY-209d: the copy's row cap and its timing (ruling §4). A 500-row source copies; one more row is refused `copy_too_large` before anything is
// written. The ruling's gate is "at most 2 s, measured locally": this file prints the measured time on one line (`POLY-209 copy timing`) for the
// gate to read, and asserts a 10x margin (20 s) so a slow shared CI runner does not turn a timing into a flake.
// The source rows are a superuser fixture (one INSERT … generate_series under 1000 Assets, numbers 1000-001…, the P-NNN form P7 admits); the
// copy under test is copyChart as poly_app. Titles end [red if: <wrong build>].
// Red before the build: copyChart and COPY_ROW_CAP do not exist.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { must } from './helpers/pg';
import { ID, ledgerFixture, type LedgerFx } from './helpers/ledger';
import { acct } from './helpers/chart';
import { copyAs, createAs, ledgerRefusal, tplName } from './helpers/chart-templates';

let f: LedgerFx;
let L: any;
beforeAll(async () => { f = await ledgerFixture(); L = await import('../../packages/ledger/src/index.ts'); });
afterAll(async () => { await f?.close(); });

const O = ID.owner;
const val = (sql: string) => must(sql, f.db).rows[0]![0]!;
const RUNNER_MARGIN_MS = 20_000; // 10x the ruling's 2 s gate
/** Superuser fixture: `n` plain asset accounts under 1000 Assets, numbered from 1000-<from>. */
const plantAssets = (e: string, from: number, n: number) => must(`INSERT INTO public.ledger_account (entity_id, number, name, class, normal_side, currency, parent_id)
  SELECT '${e}', '1000-' || lpad(i::text, 3, '0'), 'Holding asset ' || translate(lpad(i::text, 3, '0'), '0123456789', 'abcdefghij'), 'asset', 'debit', 'USD', '${acct(f.db, e, 'assets').id}'
  FROM generate_series(${from}, ${from + n - 1}) i`, f.db);
const copyableCount = (e: string) => Number(val(`SELECT count(*) FROM public.ledger_account WHERE entity_id = '${e}' AND system_key IS NULL AND custodial_account_id IS NULL AND inactive_at IS NULL`));

describe('§4: the cap is 500 copyable rows', () => {
  let s: string;
  beforeAll(async () => {
    s = await createAs(f, O, 'holding'); // bare: no copyable row of its own
    plantAssets(s, 1, 500);
  });

  it('COPY_ROW_CAP is 500 [red if: the constant is another number before an addendum]', () => {
    expect(L.COPY_ROW_CAP).toBe(500);
  });
  it('a 500-row source copies every row, within the runner margin; the measured time is printed for the gate [red if: the copy refuses at the cap, or drops a row]', async () => {
    expect(copyableCount(s), 'fixture: 500 copyable rows').toBe(500);
    const t0 = performance.now();
    const t = await copyAs(f, O, 'holding', s);
    const ms = Math.round(performance.now() - t0);
    console.log(`POLY-209 copy timing: 500 rows in ${ms} ms (gate: at most 2000 ms, read locally)`);
    expect(copyableCount(t.id)).toBe(500);
    expect([t.categories, t.others]).toEqual([0, 500]);
    expect(ms).toBeLessThan(RUNNER_MARGIN_MS);
  });
  it('501 rows: copy_too_large, and nothing is written [red if: the count is checked after the INSERT, or the cap is off by one]', async () => {
    plantAssets(s, 501, 1);
    expect(copyableCount(s)).toBe(501);
    const before = [val(`SELECT count(*) FROM public.entity`), val(`SELECT count(*) FROM public.ledger_account`), val(`SELECT count(*) FROM public.membership`)];
    const name = tplName('qa-too-large');
    expect(await ledgerRefusal(copyAs(f, O, 'holding', s, name))).toEqual({ code: 'copy_too_large' });
    expect([val(`SELECT count(*) FROM public.entity`), val(`SELECT count(*) FROM public.ledger_account`), val(`SELECT count(*) FROM public.membership`)]).toEqual(before);
  });
  it('inactive rows do not count toward the cap: 501 rows with one made inactive copy [red if: the count includes rows the copy skips]', async () => {
    const last = val(`SELECT id FROM public.ledger_account WHERE entity_id = '${s}' AND number = '1000-501'`);
    await f.tenant(O, (tx) => L.setAccountInactive(tx, s, last, true));
    const t = await copyAs(f, O, 'holding', s);
    expect(copyableCount(t.id)).toBe(500);
  });
});
