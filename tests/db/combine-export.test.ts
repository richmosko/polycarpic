// POLY-223: the export fingerprint over a chain holding both versions (ruling §6, §8.11; seceng SC6; AC 6). The file's own rows (journal_entry,
// journal_line, journal_entry_original, each row at its journal_chain row's version) rebuild the header's head through the reference encoder;
// a post-cut-over export rechecks through the route as 200 unchanged. Titles end [red if: <wrong build>].
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { connect, disconnect } from './helpers/web-api';
import { fedWorld as world } from './helpers/feeds';
import { debit, type World } from './helpers/posting';
import { exportBytes, freshOwner, headFromRows, postRecheck, rowsOfFile } from './helpers/export';
import { asMixedChain, chainOf } from './helpers/chain';
import { grouped } from './helpers/import-ungroup';
import { body, combineLedger, verify } from './helpers/import-combine';

let db: string;
beforeAll(() => { db = cloneMigrated(); connect(db); });
afterAll(async () => { await disconnect(); });

/** A world: two plain imports, then a combine of two more (R last), so the head is R. */
async function withCombine(): Promise<{ w: World; R: string }> {
  const w = await world(db);
  await grouped(w, [{ amount: '-1.00' }]);
  await grouped(w, [{ amount: '-2.00' }]);
  const A = await grouped(w, [{ amount: '-3.00' }]);
  const B = await grouped(w, [{ amount: '-4.00' }]);
  const out = await combineLedger(w, w.manager, body([A.entry, B.entry], [debit(w.expenses, '7.00')]));
  return { w, R: out.entry.entryId };
}
const recheckOk = async (w: World, header: unknown) => {
  const a = await postRecheck(w.e, freshOwner(w), header);
  expect(a.status, a.text).toBe(200);
  return a.body as { result: string; journal_number: string | null; code: string | null };
};

describe('the export over a chain holding both versions (SC6; §8.11)', () => {
  it('after a combine: the file carries R\'s two link rows; its rows rebuild the head; the head is version 2  [red if: the link table left out of lists.json]', async () => {
    const { w, R } = await withCombine();
    const { file } = await exportBytes(w.e, freshOwner(w));
    expect(rowsOfFile(file, 'public.journal_entry_original').filter((r) => r.entry_id === R)).toHaveLength(2);
    const h = file.header.head!;
    expect(h.alg_version).toBe(2);
    const got = headFromRows(file)!;
    expect({ journal_number: got.journal_number, entry_hash: got.entry_hash }).toEqual({ journal_number: h.journal_number, entry_hash: h.entry_hash });
  });
  it('a mixed chain (rows 1–3 at version 1, the rest at 2): verify ok; the file rebuilds the head with each row at its own version  [red if: the rebuild needs one version for the whole file]', async () => {
    const { w } = await withCombine();
    asMixedChain(db, w.e, 3);
    expect(chainOf(db, w.e).map((r) => r.algVersion).slice(0, 4)).toEqual([1, 1, 1, 2]);
    expect(verify(db, w.e)[0]).toBe('ok');
    const { file } = await exportBytes(w.e, freshOwner(w));
    const got = headFromRows(file)!;
    expect({ journal_number: got.journal_number, entry_hash: got.entry_hash }).toEqual({ journal_number: file.header.head!.journal_number, entry_hash: file.header.head!.entry_hash });
  });
  it('the rebuild is not vacuous: without the file\'s link rows the head does not rebuild', async () => {
    const { w } = await withCombine();
    const { file } = await exportBytes(w.e, freshOwner(w));
    file.tables.delete('public.journal_entry_original');
    expect(headFromRows(file)!.entry_hash).not.toBe(file.header.head!.entry_hash);
  });
  it('a post-cut-over export (head alg_version 2) rechecks through the route: 200 unchanged  [red if: recheckBody still z.literal(1)]', async () => {
    const { w } = await withCombine();
    const { file } = await exportBytes(w.e, freshOwner(w));
    expect(file.header.head!.alg_version).toBe(2);
    expect(await recheckOk(w, file.header)).toEqual({ result: 'unchanged', journal_number: file.header.head!.journal_number, code: null });
  });
  it('an export whose head is version 1 (all rows before the cut-over) still rechecks unchanged', async () => {
    const w = await world(db);
    await grouped(w, [{ amount: '-1.00' }]);
    await grouped(w, [{ amount: '-2.00' }]);
    asMixedChain(db, w.e, 2);
    const { file } = await exportBytes(w.e, freshOwner(w));
    expect(file.header.head!.alg_version).toBe(1);
    expect((await recheckOk(w, file.header)).result).toBe('unchanged');
  });
  it('a combine after the export: the old export still rechecks unchanged through its own head', async () => {
    const w = await world(db);
    await grouped(w, [{ amount: '-1.00' }]);
    const { file } = await exportBytes(w.e, freshOwner(w));
    const A = await grouped(w, [{ amount: '-2.00' }]);
    const B = await grouped(w, [{ amount: '-3.00' }]);
    await combineLedger(w, w.manager, body([A.entry, B.entry], [debit(w.expenses, '5.00')]));
    expect((await recheckOk(w, file.header)).result).toBe('unchanged');
  });
});
