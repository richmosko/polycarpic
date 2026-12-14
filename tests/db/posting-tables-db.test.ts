// POLY-191f: the rules on draft, draft_line and rule themselves, written by hand with no route in between.
// Texts: ruling §2, §3, addenda 5, 6, 8, 11; seceng D13, D14, D16, D19 amended, D28, D29 amended, D31, D43, D44, tests 7, 11, 29,
// 31, 39, 40, 43, 54, 55, and the two notes on addendum 6 (one case per bump trigger).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cloneMigrated } from './helpers/api';
import { fail, openSuper, failOf, expectRefused } from './helpers/ledger';
import { must, psql } from './helpers/pg';
import { asUser, count, draftOf, handDraft, handPost, legs, one, raw, rowsOf, type Q, type World } from './helpers/posting';
import { fedWorld as world } from './helpers/feeds';
import { connect, disconnect } from './helpers/web-api';

let db: string;
let w: World;
beforeAll(async () => { db = cloneMigrated(); connect(db); w = await world(db); });
afterAll(() => disconnect());

const denied = async (p: Promise<unknown>, code: string, message: string) => {
  const f = await fail(p);
  expect([f.code, f.message]).toEqual([code, message]);
};
const rls = (t: string) => `new row violates row-level security policy for table "${t}"`;
const addLine = (q: Q, draft: string, no: number, o: { account?: string | null; side?: string; amount?: string; memo?: string | null; e?: string } = {}) =>
  q(`INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount, memo) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [o.e ?? w.e, draft, no, o.account === undefined ? w.expenses : o.account, o.side ?? 'debit', o.amount ?? '1.00', o.memo ?? null]);
const addRule = (q: Q, pattern: string, source: string, o: { e?: string; account?: string } = {}) =>
  q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, 'equals', $2, $3, $4) RETURNING id`,
    [o.e ?? w.e, pattern, o.account ?? w.expenses, source]).then((r) => r[0].id as string);
const newDraft = async (): Promise<{ id: string; raw: string }> => {
  const r = raw(w);
  return { id: await asUser(w.manager, (q) => handDraft(q, w, r)), raw: r.id };
};
const version = (draft: string) => Number(one(db, `SELECT version FROM public.draft WHERE id = '${draft}'`));

describe('G6 at the database: a viewer writes nothing, a manager does (D13, tests 7, 29, 39)', () => {
  it('insert of a draft, a line and a rule', async () => {
    const r = raw(w);
    const d = await newDraft();
    await denied(asUser(w.viewer, (q) => q(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ($1, $2)`, [w.e, r.id])), '42501', rls('draft'));
    await denied(asUser(w.viewer, (q) => addLine(q, d.id, 1)), '42501', rls('draft_line'));
    await denied(asUser(w.viewer, (q) => addRule(q, 'viewer rule', r.id)), '42501', rls('rule'));
    expect(draftOf(db, r.id)).toBeNull();
    await asUser(w.manager, async (q) => { await handDraft(q, w, r); await addLine(q, d.id, 1); await addRule(q, 'manager rule', r.id); });
    expect(draftOf(db, r.id)).not.toBeNull();
  });
  it('update, line delete and rule delete touch no row for a viewer and one for a manager', async () => {
    const d = await newDraft();
    const rule = await asUser(w.manager, async (q) => { await addLine(q, d.id, 1); return addRule(q, 'delete me', d.raw); });
    const touched = (u: typeof w.viewer) => asUser(u, async (q) => [
      (await q(`UPDATE public.draft SET memo = 'v' WHERE id = $1 RETURNING id`, [d.id])).length,
      (await q(`DELETE FROM public.draft_line WHERE draft_id = $1 RETURNING id`, [d.id])).length,
      (await q(`DELETE FROM public.rule WHERE id = $1 RETURNING id`, [rule])).length,
    ]);
    expect(await touched(w.viewer)).toEqual([0, 0, 0]);
    expect(await touched(w.manager)).toEqual([1, 1, 1]);
  });
  it('a viewer reads drafts, lines and rules; an outsider reads none (D17, D19)', async () => {
    const d = await newDraft();
    await asUser(w.manager, async (q) => { await addLine(q, d.id, 1); await addRule(q, 'seen rule', d.raw); });
    const seen = (u: typeof w.viewer) => asUser(u, async (q) => [
      (await q(`SELECT id FROM public.draft WHERE id = $1`, [d.id])).length,
      (await q(`SELECT id FROM public.draft_line WHERE draft_id = $1`, [d.id])).length,
      (await q(`SELECT id FROM public.rule WHERE pattern = 'seen rule' AND entity_id = $1`, [w.e])).length,
    ]);
    expect(await seen(w.viewer)).toEqual([1, 1, 1]);
    expect(await seen(w.outsider)).toEqual([0, 0, 0]);
  });
});

// seceng build review F2: that refusal, caught from the database, is what the route answers as G6 (RR5 as amended by addendum 12).
describe('a viewer\'s line insert is the route\'s G6', () => {
  it('the real error maps to gate_failed G6 not_manager and answers 422 with nothing else [red if: draft_line has no row, or database text reaches the body]', async () => {
    const d = await newDraft();
    const error = await asUser(w.viewer, (q) => q(`INSERT INTO public.draft_line (entity_id, draft_id, line_no, side, amount) VALUES ($1, $2, 1, 'debit', 1)`, [w.e, d.id])).then(() => null, (e: unknown) => e);
    expect([(error as any)?.code ?? (error as any)?.cause?.code, (error as any)?.cause?.message ?? (error as any)?.message]).toEqual(['42501', rls('draft_line')]);
    const { refusalOf } = await import('../../packages/posting/src/index.ts');
    const { answerRefusal } = await import('../../apps/web/src/lib/api/posting.ts');
    const refusal = refusalOf(error);
    expect(refusal).toMatchObject({ code: 'gate_failed', gate: 'G6', check: 'not_manager' });
    const answer = answerRefusal(refusal!);
    expect([answer.status, await answer.text()]).toEqual([422, '{"code":"gate_failed","gate":"G6"}']);
  });
});

describe('what poly_app cannot do at all', () => {
  it('UPDATE on rule or draft_line, DELETE on draft: permission denied (D43, D17)', async () => {
    const d = await newDraft();
    await denied(asUser(w.manager, (q) => q(`UPDATE public.rule SET pattern = 'x'`)), '42501', 'permission denied for table rule');
    await denied(asUser(w.manager, (q) => q(`UPDATE public.draft_line SET amount = 2`)), '42501', 'permission denied for table draft_line');
    await denied(asUser(w.manager, (q) => q(`DELETE FROM public.draft WHERE id = $1`, [d.id])), '42501', 'permission denied for table draft');
    await denied(asUser(w.manager, (q) => q(`UPDATE public.raw_transaction SET status = 'posted' WHERE id = $1`, [d.raw])), '42501', 'permission denied for table raw_transaction');
  });
});

describe('the actor is the session, never the caller (D16)', () => {
  it('without a session marker, or under a job marker, a draft and a rule are refused before anything else', async () => {
    const r = raw(w);
    for (const kind of [null, 'system:qa'] as const) { // no marker, and a job's marker
      const c = await openSuper(db, w.manager.id, kind, undefined, w.e);
      const d = await failOf(c.q(`INSERT INTO public.draft (entity_id, raw_transaction_id) VALUES ($1, $2)`, [w.e, r.id]));
      expect([d?.code, d?.message], String(kind)).toEqual(['42501', 'drafts need a signed-in user']);
      await c.end();
      const c2 = await openSuper(db, w.manager.id, kind, undefined, w.e);
      const x = await failOf(c2.q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, 'equals', 'no marker', $2, $3)`, [w.e, w.expenses, r.id]));
      expect([x?.code, x?.message], String(kind)).toEqual(['42501', 'rules need a signed-in user']);
      await c2.end();
    }
  });
  it('a supplied actor_id or created_by is overwritten, even for a role that holds the column', async () => {
    const r = raw(w);
    const c = await openSuper(db, w.manager.id, 'session');
    await c.q(`INSERT INTO public.draft (entity_id, raw_transaction_id, actor_kind, actor_id) VALUES ($1, $2, 'system', $3)`, [w.e, r.id, w.owner.id]);
    await c.q(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id, created_by) VALUES ($1, 'equals', 'forged', $2, $3, $4)`, [w.e, w.expenses, r.id, w.owner.id]);
    await c.commit();
    await c.end();
    expect([draftOf(db, r.id)!.actorKind, draftOf(db, r.id)!.actorId]).toEqual(['user', w.manager.id]);
    expect(one(db, `SELECT created_by FROM public.rule WHERE entity_id = '${w.e}' AND pattern = 'forged'`)).toBe(w.manager.id);
  });
});

describe('the version a stale page is compared with (D44, L5, addendum 8)', () => {
  it('a new draft is version 1', async () => {
    const d = await newDraft();
    expect(version(d.id)).toBe(1);
  });
  it('a multi-row insert of lines raises it by exactly 1 and re-stamps the actor [red if: a row trigger, or no insert trigger]', async () => {
    const d = await newDraft();
    await asUser(w.owner, (q) => q(`INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount) VALUES ($1, $2, 1, $3, 'debit', 1), ($1, $2, 2, $3, 'debit', 2), ($1, $2, 3, $3, 'debit', 3)`, [w.e, d.id, w.expenses]));
    expect([version(d.id), draftOf(db, d.raw)!.actorId]).toEqual([2, w.owner.id]);
  });
  it('deleting one line raises it by exactly 1 [red if: no delete trigger]', async () => {
    const d = await newDraft();
    await asUser(w.manager, async (q) => { await addLine(q, d.id, 1); await addLine(q, d.id, 2); });
    const before = version(d.id);
    await asUser(w.manager, (q) => q(`DELETE FROM public.draft_line WHERE draft_id = $1 AND line_no = 2`, [d.id]));
    expect(version(d.id)).toBe(before + 1);
  });
  it('an update of a line as the owner of the table raises it by exactly 1 [red if: no update trigger]', async () => {
    const d = await newDraft();
    await asUser(w.manager, (q) => addLine(q, d.id, 1));
    const before = version(d.id);
    const c = await openSuper(db, w.manager.id, 'session');
    await c.q(`UPDATE public.draft_line SET amount = 9 WHERE draft_id = $1`, [d.id]);
    await c.commit();
    await c.end();
    expect(version(d.id)).toBe(before + 1);
  });
  it('one transaction that deletes lines, inserts lines and changes the memo raises it by exactly 1 [red if: each statement bumps]', async () => {
    const d = await newDraft();
    await asUser(w.manager, (q) => addLine(q, d.id, 1));
    const before = version(d.id);
    await asUser(w.manager, async (q) => {
      await q(`DELETE FROM public.draft_line WHERE draft_id = $1`, [d.id]);
      await addLine(q, d.id, 1);
      await addLine(q, d.id, 2);
      await q(`UPDATE public.draft SET memo = 'again' WHERE id = $1`, [d.id]);
    });
    expect(version(d.id)).toBe(before + 1);
  });
});

describe('the bump mechanism: the stepping transaction\'s 64-bit id and start time (addendum 11)', () => {
  const marks = (draft: string) => rowsOf(db, `SELECT bumped_xact::text, extract(year FROM bumped_at)::text FROM public.draft WHERE id = '${draft}'`)[0]!;
  const asTx = async (f: (q: (t: string, v?: unknown[]) => Promise<any[]>) => Promise<unknown>) => {
    const c = await openSuper(db, w.manager.id, 'session');
    try { await f(c.q); await c.commit(); } finally { await c.end(); }
  };
  it('values written by hand never survive, whether the write steps or not [red if: the trigger keeps NEW]', async () => {
    const d = await newDraft();
    const forge = `UPDATE public.draft SET bumped_xact = '1'::xid8, bumped_at = '2000-01-01' WHERE id = $1`;
    await asTx((q) => q(forge, [d.id]));
    expect([marks(d.id)[0] === '1', marks(d.id)[1] === '2000', version(d.id)]).toEqual([false, false, 2]);
    await asTx(async (q) => { await q(`UPDATE public.draft SET memo = 'steps' WHERE id = $1`, [d.id]); await q(forge, [d.id]); });
    expect([marks(d.id)[0] === '1', marks(d.id)[1] === '2000', version(d.id)]).toEqual([false, false, 3]);
  });
  it('a post (an UPDATE of entry_id) with hand values keeps the OLD values (seceng, on addendum 11) [red if: the link path keeps NEW]', async () => {
    const d = await newDraft();
    const row = `SELECT bumped_xact::text AS x, bumped_at::text AS t, version FROM public.draft WHERE id = $1`;
    const c = await openSuper(db, w.manager.id, 'session');
    try {
      const before = (await c.q(row, [d.id]))[0];
      const entry = (await c.q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, '2026-01-12', 'hand', 'import') RETURNING id`, [w.e]))[0].id;
      const set = await c.q(`UPDATE public.draft SET entry_id = $1, bumped_xact = '1'::xid8, bumped_at = '2000-01-01' WHERE id = $2 RETURNING entry_id`, [entry, d.id]);
      expect(set.length, 'the link was written').toBe(1);
      expect((await c.q(row, [d.id]))[0]).toEqual(before);
    } finally {
      await c.end(); // rolled back: the commit checks are not the subject
    }
  });
  it('a restored cluster: the same transaction id with an earlier start time still steps [red if: only the id is compared]', async () => {
    const d = await newDraft();
    await asTx(async (q) => {
      await q(`ALTER TABLE public.draft DISABLE TRIGGER draft_10_stamp`);
      await q(`UPDATE public.draft SET bumped_xact = pg_current_xact_id(), bumped_at = transaction_timestamp() - interval '1 day' WHERE id = $1`, [d.id]);
      await q(`ALTER TABLE public.draft ENABLE ALWAYS TRIGGER draft_10_stamp`);
      await q(`UPDATE public.draft SET memo = 'restored' WHERE id = $1`, [d.id]);
    });
    expect(version(d.id)).toBe(2);
  });
  it('a write inside a savepoint and one outside it step once [red if: the subtransaction id is used]', async () => {
    const d = await newDraft();
    await asTx(async (q) => {
      await q('SAVEPOINT s');
      await q(`UPDATE public.draft SET memo = 'inside' WHERE id = $1`, [d.id]);
      await q('RELEASE SAVEPOINT s');
      await q(`UPDATE public.draft SET memo = 'outside' WHERE id = $1`, [d.id]);
    });
    expect(version(d.id)).toBe(2);
  });
});

describe('the actor does not depend on the skipped bump (seceng, on addendum 8)', () => {
  it('two writes in one transaction: version +1, and the actor of the second write [red if: the skip also skips the stamp]', async () => {
    const d = await newDraft();
    const before = version(d.id);
    const c = await openSuper(db, w.manager.id, 'session');
    await c.q(`UPDATE public.draft SET memo = 'first' WHERE id = $1`, [d.id]);
    await c.q(`UPDATE app.tx_identity SET user_id = $1 WHERE xid = pg_current_xact_id()`, [w.owner.id]);
    await c.q(`UPDATE public.draft SET memo = 'second' WHERE id = $1`, [d.id]);
    await c.commit();
    await c.end();
    expect([version(d.id), draftOf(db, d.raw)!.actorId]).toEqual([before + 1, w.owner.id]);
  });
});

describe('a posted draft is frozen, its lines included (D14, test 54)', () => {
  it('a manager can neither change it nor add a line; both work before the post', async () => {
    const r = raw(w);
    const d = await asUser(w.manager, async (q) => { const x = await handDraft(q, w, r); await q(`UPDATE public.draft SET memo = 'before' WHERE id = $1`, [x]); await addLine(q, x, 1); return x; });
    await handPost(w, w.manager, [r], legs(w, r));
    await denied(asUser(w.manager, (q) => q(`UPDATE public.draft SET memo = 'after' WHERE id = $1`, [d])), '42501', 'a posted draft is frozen');
    await denied(asUser(w.manager, (q) => addLine(q, d, 1)), '42501', 'a posted draft is frozen');
    expectRefused(psql(`BEGIN; DELETE FROM public.draft WHERE id = '${d}'; ROLLBACK;`, db), '42501', 'a posted draft is frozen', 'owner delete');
    // the lines are gone, so an owner's UPDATE or DELETE has no row; plant one with the trigger off, then try with it on
    must(`BEGIN; ALTER TABLE public.draft_line DISABLE TRIGGER draft_line_90_frozen;
      INSERT INTO public.draft_line (entity_id, draft_id, line_no, account_id, side, amount) VALUES ('${w.e}', '${d}', 5, '${w.expenses}', 'debit', 1);
      ALTER TABLE public.draft_line ENABLE ALWAYS TRIGGER draft_line_90_frozen; COMMIT;`, db);
    for (const sql of [`UPDATE public.draft_line SET amount = 2 WHERE draft_id = '${d}'`, `DELETE FROM public.draft_line WHERE draft_id = '${d}'`]) {
      expectRefused(psql(`BEGIN; ${sql}; ROLLBACK;`, db), '42501', 'a posted draft is frozen', sql);
    }
    await denied(asUser(w.manager, (q) => q(`DELETE FROM public.draft_line WHERE draft_id = $1`, [d])), '42501', 'a posted draft is frozen');
  });
});

describe('column bounds (addendum 5, D31, tests 31 and 55)', () => {
  const bad = async (fn: (q: Q) => Promise<unknown>, code: string, constraint: string, label: string) => {
    const f = await fail(asUser(w.manager, fn));
    expect([f.code, f.constraint], `${label}: ${f.message}`).toEqual([code, constraint]);
  };
  it('a line: number 1 to 50, side debit or credit, amount above 0, in cents, not NaN', async () => {
    const d = await newDraft();
    await bad((q) => addLine(q, d.id, 0), '23514', 'draft_line_line_no_check', 'line 0');
    await bad((q) => addLine(q, d.id, 51), '23514', 'draft_line_line_no_check', 'line 51');
    await bad((q) => addLine(q, d.id, 1, { side: 'both' }), '23514', 'draft_line_side_check', 'side');
    await bad((q) => addLine(q, d.id, 1, { amount: '0' }), '23514', 'draft_line_amount_check', 'zero');
    await bad((q) => addLine(q, d.id, 1, { amount: '-1' }), '23514', 'draft_line_amount_check', 'negative');
    await bad((q) => addLine(q, d.id, 1, { amount: '0.001' }), '23514', 'draft_line_amount_cents_check', 'three decimals');
    await bad((q) => addLine(q, d.id, 1, { amount: 'NaN' }), '23514', 'draft_line_amount_nan_check', 'NaN');
    await asUser(w.manager, async (q) => { await addLine(q, d.id, 1, { amount: '0.01' }); await addLine(q, d.id, 50, { account: null }); });
    expect(count(db, `SELECT count(*) FROM public.draft_line WHERE draft_id = '${d.id}'`)).toBe(2);
  });
  it("another entity's account is refused by the line's own foreign key (G2 in the database)", async () => {
    const other = await world(db);
    const d = await newDraft();
    await bad((q) => addLine(q, d.id, 1, { account: other.expenses }), '23503', 'draft_line_account_fk', 'foreign account');
    const r = raw(w);
    await bad((q) => addRule(q, 'foreign', r.id, { account: other.expenses }), '23503', 'rule_offset_account_fk', 'rule account');
    await bad((q) => addRule(q, 'foreign source', raw(other).id), '23503', 'rule_source_raw_fk', 'rule source');
  });
  it('hidden characters are refused in every new text column, one point per range', async () => {
    const d = await newDraft();
    for (const p of ['\u0007', '\u0085', '\u061c', '\u200e', '\u200f', '\u202a', '\u202e', '\u2066', '\u2069']) {
      const label = `U+${p.codePointAt(0)!.toString(16)}`;
      await bad((q) => addLine(q, d.id, 1, { memo: `a${p}b` }), '23514', 'draft_line_memo_text_check', label);
      await bad((q) => q(`UPDATE public.draft SET memo = $1 WHERE id = $2`, [`a${p}b`, d.id]), '23514', 'draft_memo_text_check', label);
      await bad((q) => addRule(q, `a${p}b`, d.raw), '23514', 'rule_pattern_text_check', label);
    }
    await bad((q) => q(`UPDATE public.draft SET memo = $1 WHERE id = $2`, ['x'.repeat(501), d.id]), '23514', 'draft_memo_check', 'memo 501');
    await bad((q) => addRule(q, 'x'.repeat(101), d.raw), '23514', 'rule_pattern_check', 'pattern 101');
    await bad((q) => addRule(q, '', d.raw), '23514', 'rule_pattern_check', 'empty pattern');
    await asUser(w.manager, async (q) => { await q(`UPDATE public.draft SET memo = $1 WHERE id = $2`, [`Café ${'x'.repeat(495)}`, d.id]); await addRule(q, 'x'.repeat(100), d.raw); });
  });
});

describe('rules: cap, version and audit', () => {
  it('the 201st rule of an entity is refused; another entity is not affected (D28)', async () => {
    const full = await world(db);
    const r = raw(full);
    await asUser(full.manager, async (q) => { for (let i = 1; i <= 200; i++) await addRule(q, `p${i}`, r.id, { e: full.e, account: full.expenses }); });
    await denied(asUser(full.manager, (q) => addRule(q, 'p201', r.id, { e: full.e, account: full.expenses })), '54000', 'rule limit reached');
    expect(count(db, `SELECT count(*) FROM public.rule WHERE entity_id = '${full.e}'`)).toBe(200);
    await asUser(w.manager, (q) => addRule(q, 'p201', raw(w).id));
  });
  it('an update by the table owner raises the version (rule_20_version)', async () => {
    const id = await asUser(w.manager, (q) => addRule(q, 'versioned', raw(w).id));
    const v = () => Number(one(db, `SELECT version FROM public.rule WHERE id = '${id}'`));
    expect(v()).toBe(1);
    must(`UPDATE public.rule SET pattern = 'versioned two', version = 40 WHERE id = '${id}'`, db);
    expect(v()).toBe(2);
  });
  it('creating and deleting write one audit event each, with exactly the ruled keys and no pattern text (D29, tests 11, 40)', async () => {
    const r = raw(w, { payee: 'SECRETPAYEE Ltd' });
    const id = await asUser(w.manager, (q) => addRule(q, 'secretpayee ltd', r.id));
    await asUser(w.owner, (q) => q(`DELETE FROM public.rule WHERE id = $1`, [id]));
    const events = rowsOf(db, `SELECT kind, actor_user_id, entity_id, (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(payload) k), payload->>'rule_id', payload->>'offset_account_id', payload::text
      FROM public.audit_event WHERE payload->>'rule_id' = '${id}' ORDER BY created_at, kind`);
    expect(events.map((e) => e.slice(0, 6))).toEqual([
      ['rule.created', w.manager.id, w.e, 'offset_account_id,rule_id,source_raw_transaction_id', id, w.expenses],
      ['rule.deleted', w.owner.id, w.e, 'offset_account_id,rule_id', id, w.expenses],
    ]);
    for (const e of events) expect(e[6]!.toLowerCase()).not.toContain('secretpayee');
    expect(one(db, `SELECT payload->>'source_raw_transaction_id' FROM public.audit_event WHERE kind = 'rule.created' AND payload->>'rule_id' = '${id}'`)).toBe(r.id);
  });
});
