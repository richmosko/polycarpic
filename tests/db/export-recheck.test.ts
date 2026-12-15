// POLY-110 R5.5 (arch-ruling.md; Addendum 1 RV1; security-conditions S19-S21, A9, O5): app.recheck_export(entity, number, hash) as poly_app.
// It RECOMPUTES the chain (the embedded verifier), so each wrong build that compares stored hashes passes the "untouched ledger" case and fails the
// edits below. Results: unchanged | changed (verifier code, first breaking number <= n; head_differs with number null) | not_reached | no_head.
// The owner needs no step-up (O5, A9, recheck-books); a viewer, manager, non-member, unknown id and locked owner get not_found / P0001.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { must as sql } from './helpers/sql';
import { api, connect, disconnect } from './helpers/web-api';
import { asUser, categoryOf, legs, raw, rowsOf } from './helpers/posting';
import { postEntry } from '../../packages/ledger/src/index.ts';
import { chainOf, expectedChain, tamper } from './helpers/chain';
import { lockOnly, sharedEntity, type Shared } from './helpers/locked';
import { sessionWithHandle } from './helpers/handle';
import { RECHECK_SQL, REFUSE, appTx, exportWorld, sessionAged, type ExportWorld } from './helpers/export';

let db: string;
let x: ExportWorld;
let sh: Shared;
beforeAll(async () => { db = cloneMigrated(); connect(db); x = await exportWorld(db); sh = await sharedEntity(db); });
afterAll(() => disconnect());

type Verdict = { result: string; journal_number: string | null; code: string | null };
async function recheck(handle: string, e: string, n: number | string | null, hash: string | null): Promise<Verdict> {
  const t = await appTx(db, handle, 'READ COMMITTED');
  try {
    const r = await t.q(RECHECK_SQL, [e, n, hash]);
    expect(r).toHaveLength(1);
    return { result: r[0].result, journal_number: r[0].journal_number === null ? null : String(r[0].journal_number), code: r[0].code };
  } finally { await t.end(); }
}
let tag = 0;
/** A new entity of x.w.owner's with `n` posted entries (through @poly/ledger); returns its id and chain. */
async function chained(n: number): Promise<{ e: string; chain: ReturnType<typeof chainOf> }> {
  // POLY-209: bare keeps this fixture's chart as before 0060
  const made = await api('POST', '/api/v1/entities', { handle: x.w.owner.handle, body: { name: `recheck ${++tag}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
  expect(made.status, made.text).toBe(201);
  const e: string = made.body.id;
  const expense = await categoryOf(db, e, x.w.owner.handle, 'living_expense', 'Groceries', 'not_deductible');
  const income = await categoryOf(db, e, x.w.owner.handle, 'income', 'Wages', 'ordinary_income');
  for (let i = 0; i < n; i++) {
    await asUser(x.w.owner, (_q, tx) => postEntry(tx, { sourceRef: 'manual', entityId: e, postingDate: '2026-02-04', description: `recheck ${tag} entry ${i + 1}`,
      lines: [{ accountId: expense, currency: 'USD', nativeAmount: `${i + 1}.0000`, baseAmount: `${i + 1}.0000` }, { accountId: income, currency: 'USD', nativeAmount: `-${i + 1}.0000`, baseAmount: `-${i + 1}.0000` }] }));
  }
  const chain = chainOf(db, e);
  expect(chain).toHaveLength(n);
  return { e, chain };
}
const O = () => x.w.owner.handle;
const entryAt = (e: string, k: number) => rowsOf(db, `SELECT id FROM public.journal_entry WHERE entity_id = '${e}' AND journal_number = ${k}`)[0]![0]!;
const editDescription = (e: string, k: number) => expect(tamper(db, `UPDATE public.journal_entry SET description = description || '!' WHERE id = '${entryAt(e, k)}' RETURNING description`)[0]![0]).toMatch(/!$/);
const flip = (h: string) => (h[0] === 'a' ? 'b' : 'a') + h.slice(1);

describe('S21 the answers on a clean ledger', () => {
  it('the file\'s head: unchanged, with the file\'s n and no code', async () => {
    const { e, chain } = await chained(4);
    expect(await recheck(O(), e, 4, chain[3]!.entryHash)).toEqual({ result: 'unchanged', journal_number: '4', code: null });
    expect(await recheck(O(), e, 2, chain[1]!.entryHash), 'an older head of the same chain is still unchanged').toEqual({ result: 'unchanged', journal_number: '2', code: null });
  });
  it('no head in the file: no_head, nothing else', async () => {
    const { e } = await chained(2);
    expect(await recheck(O(), e, null, null)).toEqual({ result: 'no_head', journal_number: null, code: null });
  });
  it('the file\'s n above the ledger\'s link count: not_reached with the current link count (a wound-back tail is a failure, never not_found or unchanged)  [red: not_reached answered as unchanged or not_found]', async () => {
    const { e, chain } = await chained(3);
    expect(await recheck(O(), e, 5, chain[2]!.entryHash)).toEqual({ result: 'not_reached', journal_number: '3', code: null });
  });
  it('a hash at n that is not the ledger\'s: changed / head_differs with a NULL journal number', async () => {
    const { e, chain } = await chained(3);
    expect(await recheck(O(), e, 3, flip(chain[2]!.entryHash))).toEqual({ result: 'changed', journal_number: null, code: 'head_differs' });
  });
});

describe('S21 / RV1 it recomputes: edits made behind the triggers are found  [red: the definer compares journal_chain.entry_hash at n only]', () => {
  it('an entry edited at k < n with the triggers off and no recompute: changed at k, hash_mismatch (the stored hash at n is untouched, so a stored-hash comparison says unchanged)', async () => {
    const { e, chain } = await chained(5);
    editDescription(e, 2);
    expect(chainOf(db, e)[4]!.entryHash, 'the fault landed without moving the stored head').toBe(chain[4]!.entryHash);
    expect(await recheck(O(), e, 5, chain[4]!.entryHash)).toEqual({ result: 'changed', journal_number: '2', code: 'hash_mismatch' });
  });
  it('a full rewrite (entry edited AND every later link recomputed, counter head moved): the chain recomputes clean, so changed / head_differs, number null', async () => {
    const { e, chain } = await chained(4);
    editDescription(e, 2);
    const ids = chain.map((c) => c.entryId);
    const rewritten = expectedChain(db, e, ids);
    for (const r of rewritten) tamper(db, `UPDATE public.journal_chain SET prev_hash = decode('${r.prevHash}', 'hex'), entry_hash = decode('${r.entryHash}', 'hex') WHERE entry_id = '${r.entryId}' RETURNING 1`);
    tamper(db, `UPDATE public.entity_journal_counter SET head_hash = decode('${rewritten.at(-1)!.entryHash}', 'hex') WHERE entity_id = '${e}' RETURNING 1`);
    expect(rewritten.at(-1)!.entryHash).not.toBe(chain.at(-1)!.entryHash);
    expect(await recheck(O(), e, 4, chain.at(-1)!.entryHash)).toEqual({ result: 'changed', journal_number: null, code: 'head_differs' });
    expect(await recheck(O(), e, 1, chain[0]!.entryHash), 'entry 1 was not touched: still unchanged').toEqual({ result: 'unchanged', journal_number: '1', code: null });
  });
  it('RV1: a break at k <= n plus a higher-ranked break above n (the counter head moved) answers changed at k, not unchanged  [red: only the verifier\'s top-ranked finding is read]', async () => {
    const { e, chain } = await chained(5);
    editDescription(e, 2);
    tamper(db, `UPDATE public.entity_journal_counter SET head_hash = decode(repeat('00', 32), 'hex') WHERE entity_id = '${e}' RETURNING 1`);
    expect(await recheck(O(), e, 3, chain[2]!.entryHash)).toEqual({ result: 'changed', journal_number: '2', code: 'hash_mismatch' });
  });
  it('a break only above n does not change the answer through n (the weekly verifier reports it)', async () => {
    const { e, chain } = await chained(5);
    editDescription(e, 5);
    expect(await recheck(O(), e, 3, chain[2]!.entryHash)).toEqual({ result: 'unchanged', journal_number: '3', code: null });
    expect(await recheck(O(), e, 5, chain[4]!.entryHash), 'through the broken entry itself').toEqual({ result: 'changed', journal_number: '5', code: 'hash_mismatch' });
  });
  it('an entry with no chain row at k <= n: changed at k, entry_unchained', async () => {
    const { e, chain } = await chained(4);
    tamper(db, `DELETE FROM public.journal_chain WHERE entry_id = '${chain[1]!.entryId}' RETURNING 1`);
    const r = await recheck(O(), e, 4, chain[3]!.entryHash);
    expect([r.result, r.journal_number]).toEqual(['changed', '2']);
    expect(['entry_unchained', 'number_gap', 'chain_orphan', 'prev_mismatch']).toContain(r.code);
  });
});

describe('A2.1 malformed arguments: recheck_bad_head / 22023, after the lock and owner checks', () => {
  it('p_number <= 0, or a number with a null or malformed hash, is refused; a stranger gets not_found first', async () => {
    const { e, chain } = await chained(2);
    const good = chain[1]!.entryHash;
    const c = await appTx(db, O(), 'READ COMMITTED');
    try {
      for (const [n, h] of [[0, good], [-3, good], [2, null], [2, 'A'.repeat(64)], [2, 'a'.repeat(63)], [2, '']] as const)
        expect(await c.fail(RECHECK_SQL, [e, n, h]), `${n} ${h?.slice(0, 4)}`).toEqual({ code: '22023', message: 'recheck_bad_head' });
    } finally { await c.end(); }
    const s = await appTx(db, sessionWithHandle(db, x.w.outsider.id, { fresh: true }).handle, 'READ COMMITTED');
    try { expect(await s.fail(RECHECK_SQL, [e, 0, null])).toEqual({ code: 'P0001', message: 'not_found' }); } finally { await s.end(); }
  });
});

describe('A9 / O5 who may re-check, and what it writes', () => {
  const t = async () => (await chained(2));
  it('a viewer, manager, non-member and unknown entity id get not_found / P0001 (the same as a missing entity)', async () => {
    const { e, chain } = await t();
    sql(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${e}', '${x.w.viewer.id}', 'viewer'), ('${e}', '${x.w.manager.id}', 'manager')`, db);
    for (const [who, ent] of [[x.w.viewer, e], [x.w.manager, e], [x.w.outsider, e], [x.w.owner, crypto.randomUUID()]] as const) {
      const c = await appTx(db, sessionWithHandle(db, who.id, { fresh: true }).handle, 'READ COMMITTED');
      try { expect(await c.fail(RECHECK_SQL, [ent, 2, chain[1]!.entryHash]), who.name).toEqual({ code: REFUSE.notFound[0], message: REFUSE.notFound[1] }); } finally { await c.end(); }
    }
  });
  it('a locked owner gets not_found / P0001', async () => {
    lockOnly(db, sh.locked.owner.id);
    const c = await appTx(db, sessionWithHandle(db, sh.locked.owner.id, { fresh: true }).handle, 'READ COMMITTED');
    try { expect(await c.fail(RECHECK_SQL, [sh.entity, null, null])).toEqual({ code: 'P0001', message: 'not_found' }); } finally { await c.end(); }
  });
  it('an owner with NO step-up stamp, and one with a 301 s stamp, are allowed  [red: the definer calls recent_auth_ok()]', async () => {
    const { e, chain } = await t();
    for (const age of [null, 301]) expect((await recheck(sessionAged(db, x.w.owner, age), e, 2, chain[1]!.entryHash)).result, `stamp ${age}`).toBe('unchanged');
  });
  it('it writes nothing: no audit_event, notification, outbox or sequence change', async () => {
    const { e, chain } = await t();
    const snap = () => sql(`SELECT (SELECT count(*) FROM public.audit_event), (SELECT count(*) FROM public.notification), (SELECT count(*) FROM app.mail_outbox), (SELECT seq FROM app.entity_write_seq WHERE entity_id = '${e}')`, db).rows[0]!.join(',');
    const before = snap();
    await recheck(O(), e, 2, chain[1]!.entryHash);
    await recheck(O(), e, 9, chain[1]!.entryHash);
    expect(snap()).toBe(before);
  });
  it('a world with raw imports still re-checks (the fixture posts through @poly/ledger; positive control for the helpers)', async () => {
    const r = raw(x.w, { payee: 'control' });
    expect(r.id).toBeTruthy();
    const head = chainOf(db, x.w.e).at(-1)!;
    expect(legs(x.w, r)).toHaveLength(2);
    expect((await recheck(O(), x.w.e, head.number, head.entryHash)).result).toBe('unchanged');
  });
});
