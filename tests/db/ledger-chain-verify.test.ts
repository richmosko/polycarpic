// POLY-109c: app.verify_chain (architect-ruling.md §5.1, §5.2, addendum 4; seceng H22, H25–H28, R4, R6). Every fault is a superuser edit
// behind the guards, proved to have landed before the verdict is read, and each asserts its exact code and journal number: "ok on a clean
// ledger" alone would pass a verifier that always says ok (§14.4).
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cloneMigrated, dbEnv } from './helpers/api';
import { ROOT, must } from './helpers/pg';
import { ID, fail, ledgerFixture, postEntry, scratchEntity, seedAccounts, tombstone, type LedgerFx } from './helpers/ledger';
import { link } from './helpers/chain-encoder';
import { chainOf, storedEntry, tamper, triggerStates } from './helpers/chain';

let f: LedgerFx;
const O = ID.owner;
let seq = 0;
beforeAll(async () => { f = await ledgerFixture(); });
afterAll(async () => { await f?.close(); });

const rows = (sql: string) => must(sql, f.db).rows;
const one = (sql: string) => rows(sql)[0]![0]!;
const json = <T = any>(sql: string): T[] => rows(`SELECT row_to_json(q)::text FROM (${sql}) q`).map((r) => JSON.parse(r[0]!) as T);

type Chained = { e: string; ids: string[]; a: { cash: string; sales: string } };
async function chained(postings = 3, text: { description?: string; memo?: string } = {}): Promise<Chained> {
  const e = await scratchEntity(f, O);
  const a = seedAccounts(f.db, e, String(++seq));
  const ids: string[] = [];
  for (let i = 0; i < postings; i++) {
    ids.push(await f.tenant(O, async (tx) => {
      const id = await postEntry(f, tx, e, [{ account: a.cash, amount: `${i + 1}.0000` }, { account: a.sales, amount: `-${i + 1}.0000` }], { description: text.description ?? `posting ${i + 1}` });
      if (text.memo) {
        await f.q(tx, `INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, memo) VALUES ($1, $2, 3, $3, 'USD', 1, 1, $5), ($1, $2, 4, $4, 'USD', -1, -1, NULL)`, [id, e, a.cash, a.sales, text.memo]);
      }
      return id;
    }));
  }
  return { e, ids, a };
}
/** The verdict as the worker reads it: [verdict, journal number or null, entries]. The caller is poly_worker. */
function verify(e: string): [string, number | null, number] {
  const r = must(`SET ROLE poly_worker; SELECT verdict, coalesce(journal_number::text, ''), entries FROM app.verify_chain('${e}'); RESET ROLE`, f.db).rows;
  expect(r).toHaveLength(1);
  return [r[0]![0]!, r[0]![1] ? Number(r[0]![1]) : null, Number(r[0]![2])];
}
const verdict = (e: string) => verify(e).slice(0, 2);
const events = (e: string) => json<{ actor: string; kind: string; payload: any }>(`SELECT actor, kind, payload FROM public.audit_event WHERE entity_id = '${e}' AND kind LIKE 'ledger.%' ORDER BY created_at, id`);
const notices = (e: string) => json<{ recipient_user_id: string; kind: string; payload: any }>(`SELECT recipient_user_id, kind, payload FROM public.notification WHERE entity_id = '${e}' AND kind = 'ledger.chain_break' ORDER BY recipient_user_id, created_at`);
const mails = (e: string) => json<{ user_id: string; kind: string; to_address: string; payload: any }>(`SELECT user_id, kind, to_address, payload FROM app.mail_outbox WHERE payload ->> 'entity_id' = '${e}' ORDER BY user_id, created_at`);
/** Move this entity's ledger events into the past, so the hour and day gates see older records. */
function age(e: string, interval: string): void {
  const moved = tamper(f.db, `UPDATE public.audit_event SET created_at = created_at - interval '${interval}' WHERE entity_id = '${e}' AND kind LIKE 'ledger.%' RETURNING id`, ['public.audit_event']);
  expect(moved.length).toBeGreaterThan(0);
}
const nameOf = (e: string) => one(`SELECT name FROM public.entity WHERE id = '${e}'`);
const editDescription = (id: string) => expect(tamper(f.db, `UPDATE public.journal_entry SET description = description || '!' WHERE id = '${id}' RETURNING description`)[0]![0]).toMatch(/!$/);
/** Delete one entry and its lines; with `link`, its chain row too. */
function drop(c: Chained, n: number, o: { link: boolean }): void {
  const id = c.ids[n - 1]!;
  tamper(f.db, `DELETE FROM public.journal_line WHERE entry_id = '${id}'; DELETE FROM public.journal_entry WHERE id = '${id}'${o.link ? `; DELETE FROM public.journal_chain WHERE entry_id = '${id}'` : ''}`);
  expect(one(`SELECT count(*) FROM public.journal_entry WHERE id = '${id}'`)).toBe('0');
  expect(one(`SELECT count(*) FROM public.journal_chain WHERE entry_id = '${id}'`)).toBe(o.link ? '0' : '1');
}
function fault(sql: string): void {
  expect(tamper(f.db, `${sql} RETURNING 1`).length, 'the fault changed no row').toBeGreaterThan(0);
}

describe('a clean ledger, and what is not a target', () => {
  it('three postings: ok, no number, 3 entries; an entity with no posting: ok, 0', async () => {
    expect(verify((await chained()).e)).toEqual(['ok', null, 3]);
    expect(verify(await scratchEntity(f, O))).toEqual(['ok', null, 0]);
  });
  it('an unknown id and a tombstoned entity give the same answer and write nothing', async () => {
    const gone = await chained(1);
    tombstone(f.db, gone.e);
    const before = one(`SELECT count(*) FROM public.audit_event WHERE kind LIKE 'ledger.%'`);
    const unknown = verify('00000000-0000-4000-8000-0000000109ff');
    expect(unknown).toEqual(['unknown_entity', null, 0]);
    expect(verify(gone.e)).toEqual(unknown);
    expect(one(`SELECT count(*) FROM public.audit_event WHERE kind LIKE 'ledger.%'`)).toBe(before);
  });
  it('verify_targets returns the ids of live entities and nothing else', async () => {
    const live = await chained(1);
    const gone = await chained(1);
    tombstone(f.db, gone.e);
    const got = must('SET ROLE poly_worker; SELECT * FROM app.verify_targets(); RESET ROLE', f.db).rows;
    expect(got.every((r) => r.length === 1)).toBe(true);
    const want = rows('SELECT id FROM public.entity WHERE purged_at IS NULL').map((r) => r[0]!).sort();
    expect(got.map((r) => r[0]!).sort()).toEqual(want);
    expect(want).toContain(live.e);
    expect(want).not.toContain(gone.e);
  });
});

describe('each break has its code and its journal number (H22, H26)', () => {
  it('the tamper helper puts every trigger back', async () => {
    const before = triggerStates(f.db);
    editDescription((await chained(1)).ids[0]!);
    expect(triggerStates(f.db)).toEqual(before);
  });
  it("an entry's description edited: hash_mismatch at 2", async () => {
    const c = await chained();
    editDescription(c.ids[1]!);
    expect(verify(c.e)).toEqual(['hash_mismatch', 2, 3]);
  });
  const EDITS: [string, (c: Chained) => string][] = [
    ["a line's amounts edited", (c) => `UPDATE public.journal_line SET base_amount = base_amount * 2, native_amount = native_amount * 2 WHERE entry_id = '${c.ids[1]}'`],
    ["a line's memo edited from NULL to empty", (c) => `UPDATE public.journal_line SET memo = '' WHERE entry_id = '${c.ids[1]}' AND line_no = 1`],
    ["a line's account swapped", (c) => `UPDATE public.journal_line SET account_id = '${c.a.sales}' WHERE entry_id = '${c.ids[1]}' AND line_no = 1`],
    ['the posting date moved a day', (c) => `UPDATE public.journal_entry SET posting_date = posting_date + 1 WHERE id = '${c.ids[1]}'`],
    ['created_at moved a microsecond', (c) => `UPDATE public.journal_entry SET created_at = created_at + interval '1 microsecond' WHERE id = '${c.ids[1]}'`],
    ['the actor changed', (c) => `UPDATE public.journal_entry SET actor_id = '${ID.manager}' WHERE id = '${c.ids[1]}'`],
    ['a line removed', (c) => `DELETE FROM public.journal_line WHERE entry_id = '${c.ids[1]}' AND line_no = 2`],
    ['the stored entry_hash replaced', (c) => `UPDATE public.journal_chain SET entry_hash = decode(repeat('ab', 32), 'hex') WHERE entry_id = '${c.ids[1]}'`],
  ];
  for (const [label, sql] of EDITS) {
    it(`${label}: hash_mismatch at 2`, async () => {
      const c = await chained();
      fault(sql(c));
      expect(verdict(c.e)).toEqual(['hash_mismatch', 2]);
    });
  }
  it("two entries' numbers swapped: chain_orphan at the lower", async () => {
    const c = await chained();
    fault(`UPDATE public.journal_entry SET journal_number = 1000 WHERE id = '${c.ids[1]}'`);
    fault(`UPDATE public.journal_entry SET journal_number = 2 WHERE id = '${c.ids[2]}'`);
    fault(`UPDATE public.journal_entry SET journal_number = 3 WHERE id = '${c.ids[1]}'`);
    expect(verdict(c.e)).toEqual(['chain_orphan', 2]);
  });
  it('an entry and its lines deleted, the chain row left: chain_orphan at 2', async () => {
    const c = await chained();
    drop(c, 2, { link: false });
    expect(verdict(c.e)).toEqual(['chain_orphan', 2]);
  });
  it("a chain row naming another entity's entry: chain_orphan at 2", async () => {
    const c = await chained();
    const other = await chained(1);
    drop(c, 2, { link: false });
    fault(`DELETE FROM public.journal_chain WHERE entry_id = '${other.ids[0]}'`); // entry_id is unique across the chain
    fault(`UPDATE public.journal_chain SET entry_id = '${other.ids[0]}' WHERE entity_id = '${c.e}' AND journal_number = 2`);
    expect(verdict(c.e)).toEqual(['chain_orphan', 2]);
  });
  it('an entry whose chain row is deleted: entry_unchained at 2', async () => {
    const c = await chained();
    fault(`DELETE FROM public.journal_chain WHERE entry_id = '${c.ids[1]}'`);
    expect(verdict(c.e)).toEqual(['entry_unchained', 2]);
  });
  it('a middle entry and its chain row deleted: number_gap at 2', async () => {
    const c = await chained();
    drop(c, 2, { link: true });
    expect(verdict(c.e)).toEqual(['number_gap', 2]);
  });
  it('the first entry and its chain row deleted: number_gap at 1', async () => {
    const c = await chained();
    drop(c, 1, { link: true });
    expect(verdict(c.e)).toEqual(['number_gap', 1]);
  });
  it('a link relabelled to another version: unknown_alg at 2, never skipped (POLY-223: 2 is known now, so the fault is 3, the CHECK dropped for it)', async () => {
    const c = await chained();
    must(`ALTER TABLE public.journal_chain DROP CONSTRAINT IF EXISTS journal_chain_alg_version_check`, f.db);
    fault(`UPDATE public.journal_chain SET alg_version = 3 WHERE entry_id = '${c.ids[1]}'`);
    expect(verdict(c.e)).toEqual(['unknown_alg', 2]);
  });
  // The link is consistent with its own (wrong) prev_hash, so only the comparison with the link before can see it.
  it('a link rewritten onto a wrong prev_hash, its hash recomputed to match: prev_mismatch at 2', async () => {
    const c = await chained();
    const forged = Buffer.alloc(32, 7);
    const { entry, lines } = storedEntry(f.db, c.ids[1]!);
    const hash = link(forged, entry, lines, '2').toString('hex'); // POLY-223: the rows are version 2
    fault(`UPDATE public.journal_chain SET prev_hash = decode('${forged.toString('hex')}', 'hex'), entry_hash = decode('${hash}', 'hex') WHERE entry_id = '${c.ids[1]}'`);
    expect(verdict(c.e)).toEqual(['prev_mismatch', 2]);
  });
  it('the first link built on something other than the seed: prev_mismatch at 1', async () => {
    const c = await chained(1);
    const forged = Buffer.alloc(32, 9);
    const { entry, lines } = storedEntry(f.db, c.ids[0]!);
    const hash = link(forged, entry, lines, '2').toString('hex'); // POLY-223: the rows are version 2
    fault(`UPDATE public.journal_chain SET prev_hash = decode('${forged.toString('hex')}', 'hex'), entry_hash = decode('${hash}', 'hex') WHERE entry_id = '${c.ids[0]}'`);
    fault(`UPDATE public.entity_journal_counter SET head_hash = decode('${hash}', 'hex') WHERE entity_id = '${c.e}'`);
    expect(verdict(c.e)).toEqual(['prev_mismatch', 1]);
  });
  it('the last entry and its chain row deleted, the counter left: head_mismatch at the old head', async () => {
    const c = await chained();
    drop(c, 3, { link: true });
    expect(verdict(c.e)).toEqual(['head_mismatch', 3]);
  });
  const HEADS: [string, string, number][] = [
    ['head_hash replaced', `head_hash = decode(repeat('cd', 32), 'hex')`, 3],
    ['head_number wound back', 'head_number = 2', 2],
    ['last_number moved on', 'last_number = 4', 3],
  ];
  for (const [label, set, at] of HEADS) {
    it(`${label}: head_mismatch at ${at}`, async () => {
      const c = await chained();
      fault(`UPDATE public.entity_journal_counter SET ${set} WHERE entity_id = '${c.e}'`);
      expect(verdict(c.e)).toEqual(['head_mismatch', at]);
    });
  }
  it('an entity with no posting and a head that is not its seed: head_mismatch at 0', async () => {
    const e = await scratchEntity(f, O);
    fault(`UPDATE public.entity_journal_counter SET head_hash = decode(repeat('cd', 32), 'hex') WHERE entity_id = '${e}'`);
    expect(verdict(e)).toEqual(['head_mismatch', 0]);
  });
  it('a live entity with no counter row: no_counter', async () => {
    const c = await chained();
    fault(`DELETE FROM public.entity_journal_counter WHERE entity_id = '${c.e}'`);
    expect(verdict(c.e)).toEqual(['no_counter', null]);
  });
  it('two breaks: the lowest journal number is the verdict', async () => {
    const c = await chained(4);
    editDescription(c.ids[2]!);
    fault(`DELETE FROM public.journal_chain WHERE entry_id = '${c.ids[3]}'`);
    expect(verdict(c.e)).toEqual(['hash_mismatch', 3]);
  });
});

describe('what a call records (§5.2)', () => {
  it('ok: one ledger.chain_verified by system with the counts, no notification, no mail', async () => {
    const c = await chained(2);
    expect(verify(c.e)).toEqual(['ok', null, 2]);
    expect(events(c.e)).toEqual([{ actor: 'system', kind: 'ledger.chain_verified', payload: { entries: 2, head_number: 2 } }]);
    expect([notices(c.e), mails(c.e)]).toEqual([[], []]);
  });
  it('ok again within the hour writes nothing more; over an hour later it writes one more (R6)', async () => {
    const c = await chained(1);
    verify(c.e);
    expect(verify(c.e)).toEqual(['ok', null, 1]);
    expect(events(c.e)).toHaveLength(1);
    age(c.e, '61 minutes');
    verify(c.e);
    expect(events(c.e)).toHaveLength(2);
  });
  it('a break: one ledger.chain_break, and one notification and one mail per owner, nobody else', async () => {
    const c = await chained(2);
    must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${c.e}', '${ID.owner2}', 'owner'), ('${c.e}', '${ID.manager}', 'manager'), ('${c.e}', '${ID.viewer}', 'viewer')`, f.db);
    editDescription(c.ids[1]!);
    expect(verify(c.e)).toEqual(['hash_mismatch', 2, 2]);
    expect(events(c.e)).toEqual([{ actor: 'system', kind: 'ledger.chain_break', payload: { code: 'hash_mismatch', journal_number: 2, entries: 2 } }]);
    const note = { entity_id: c.e, code: 'hash_mismatch', journal_number: 2 };
    expect(notices(c.e)).toEqual([O, ID.owner2].sort().map((u) => ({ recipient_user_id: u, kind: 'ledger.chain_break', payload: note })));
    const payload = { ...note, entity_name: nameOf(c.e) };
    expect(mails(c.e)).toEqual([[O, 'o@qa.test'], [ID.owner2, 'o2@qa.test']].sort().map(([u, to]) => ({ user_id: u, kind: 'ledger_chain_break', to_address: to, payload })));
  });
  it('a second call within the hour returns the break and writes nothing more', async () => {
    const c = await chained(1);
    editDescription(c.ids[0]!);
    verify(c.e);
    expect(verify(c.e)).toEqual(['hash_mismatch', 1, 1]);
    expect([events(c.e).length, notices(c.e).length, mails(c.e).length]).toEqual([1, 1, 1]);
  });
  // §14.15, R4: the 24 h mail gate is read before this call's own event, so the first break mails and a second within the day does not.
  it('a second run two hours later records a second event and sends no second mail; after a day it mails again', async () => {
    const c = await chained(1);
    editDescription(c.ids[0]!);
    verify(c.e);
    age(c.e, '2 hours');
    verify(c.e);
    expect([events(c.e).length, notices(c.e).length, mails(c.e).length]).toEqual([2, 1, 1]);
    age(c.e, '25 hours');
    verify(c.e);
    expect([events(c.e).length, notices(c.e).length, mails(c.e).length]).toEqual([3, 2, 2]);
  });
  // The cap is per kind: a pass recorded a minute ago does not swallow the break (seceng's confirmation, R6).
  it('a break found just after an ok is recorded and mailed', async () => {
    const c = await chained(1);
    expect(verify(c.e)[0]).toBe('ok');
    editDescription(c.ids[0]!);
    expect(verify(c.e)[0]).toBe('hash_mismatch');
    expect(events(c.e).map((x) => x.kind)).toEqual(['ledger.chain_verified', 'ledger.chain_break']);
    expect(mails(c.e)).toHaveLength(1);
  });
  it('a break changes rows in audit_event, notification and the outbox only (§14.14)', async () => {
    const c = await chained(1);
    editDescription(c.ids[0]!);
    const tables = rows(`SELECT format('%I.%I', schemaname, tablename) FROM pg_tables WHERE schemaname IN ('public', 'app') ORDER BY 1`).map((r) => r[0]!);
    const digest = () => Object.fromEntries(rows(tables.map((t) => `SELECT '${t}', count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') FROM ${t} x`).join(' UNION ALL ')).map((r) => [r[0]!, r[1]!]));
    const before = digest();
    verify(c.e);
    const after = digest();
    expect(tables.filter((t) => before[t] !== after[t]).sort()).toEqual(['app.mail_outbox', 'public.audit_event', 'public.notification']);
  });
});

// §5.4 step 2, H23: the wrapper the worker calls opens a REPEATABLE READ transaction with a 60 s statement timeout. The definer is replaced
// by a probe in a database of its own, which raises with what the caller's transaction is set to.
describe('@poly/db/jobs verifyChain(): its own transaction', () => {
  it('REPEATABLE READ, statement_timeout 60 s', async () => {
    const db = cloneMigrated();
    must(`CREATE OR REPLACE FUNCTION app.verify_chain(p_entity uuid) RETURNS TABLE (verdict text, journal_number bigint, entries bigint)
      LANGUAGE plpgsql AS $fn$ BEGIN RAISE EXCEPTION 'probe % %', current_setting('transaction_isolation'), current_setting('statement_timeout'); END $fn$`, db);
    vi.resetModules();
    const st: any = await import('../../packages/db/src/startup.ts');
    await st.close();
    st.configure({ worker: dbEnv('poly_worker', db), max: 2 });
    try {
      const jobs: any = await import('../../packages/db/src/jobs.ts');
      const r = await fail(jobs.verifyChain('00000000-0000-4000-8000-0000000109aa'));
      expect(r.message).toBe('probe repeatable read 1min');
    } finally { await st.close(); }
  });
});

// §5.4 step 1: the one line that joins the weekly job to app.verify_targets(). The job's own tests mock it.
describe('@poly/db/jobs verifyTargets(): the list the weekly job walks', () => {
  it('as poly_worker: every live entity id as a plain string, the tombstoned one left out', async () => {
    const live = await scratchEntity(f, O);
    const gone = await scratchEntity(f, O);
    tombstone(f.db, gone);
    const want = rows('SELECT id FROM public.entity WHERE purged_at IS NULL ORDER BY id').map((r) => r[0]!);
    expect(want).toContain(live);
    expect(one(`SELECT count(*) FROM public.entity WHERE id = '${gone}' AND purged_at IS NOT NULL`)).toBe('1');
    vi.resetModules();
    const st: any = await import('../../packages/db/src/startup.ts');
    await st.close();
    st.configure({ worker: dbEnv('poly_worker', f.db), max: 2 });
    try {
      const jobs: any = await import('../../packages/db/src/jobs.ts');
      const got: string[] = await jobs.verifyTargets();
      expect([...got].sort()).toEqual([...want].sort());
      expect(got).not.toContain(gone);
    } finally { await st.close(); }
  });
});

// §9, addendum 3(c), H29: the query `polycarpic-ops status` reads, run as it is against a database. One line `<live>|<stale>|<broken>|<oldest>`.
describe('infra/ops/status/10_ledger.py: SQL', () => {
  let db: string;
  let sql: string;
  beforeAll(() => {
    db = cloneMigrated();
    sql = execFileSync('python3', ['-c', 'import sys, importlib; sys.path.insert(0, "infra/ops"); print(importlib.import_module("status.10_ledger").SQL)'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  });
  const T = `date_trunc('second', now())`;
  const id = (n: number) => `00000000-0000-4000-8000-00000010901${n}`;
  const FOUNDER = '00000000-0000-4000-8000-000000109020';
  const entity = (n: number, daysOld: number) => `INSERT INTO public."user" (id, name, email) VALUES ('${FOUNDER}', 'status', 'status@qa.test') ON CONFLICT DO NOTHING;
    -- POLY-209: bare keeps this fixture's chart as before 0060
    INSERT INTO public.entity (id, created_at, type_id, name, tax_classification, founding_owner_user_id, chart_template)
    VALUES ('${id(n)}', ${T} - interval '${daysOld} days', (SELECT id FROM public.entity_type WHERE system_key = 'business'), 'status ${n}', 'business_pass_through', '${FOUNDER}', 'bare');`;
  const event = (n: number, kind: string, daysAgo: number) => `INSERT INTO public.audit_event (created_at, entity_id, actor, kind) VALUES (${T} - interval '${daysAgo} days', '${id(n)}', 'system', '${kind}');`;
  const ok = (n: number, d: number) => event(n, 'ledger.chain_verified', d);
  const broke = (n: number, d: number) => event(n, 'ledger.chain_break', d);
  /** The query's one line after `setup`, and the epoch of the second `daysAgo` before now, from the same transaction. */
  function read(setup: string, daysAgo = 0): [string, string] {
    const r = must(`BEGIN; ALTER TABLE public.entity DISABLE TRIGGER USER; ALTER TABLE public.audit_event DISABLE TRIGGER USER; ${setup}
      SELECT 'epoch:' || extract(epoch FROM ${T} - interval '${daysAgo} days')::bigint; ${sql}; ROLLBACK;`, db).rows.map((x) => x.join('|'));
    expect(r, 'the epoch row and one line').toHaveLength(2);
    return [r[1]!, r[0]!.slice('epoch:'.length)];
  }

  it('it starts by making the session read-only, and no entity is `0|0|0|`', () => {
    expect(sql.startsWith('SET default_transaction_read_only = on;')).toBe(true);
    expect(read('')[0]).toBe('0|0|0|');
  });
  it('an entity younger than 8 days with no record is not stale; an older one is, and reads `never`', () => {
    expect(read(entity(1, 7) + entity(2, 0))[0]).toBe('2|0|0|');
    expect(read(entity(1, 7) + entity(2, 9))[0]).toBe('2|1|0|never');
  });
  it('the newest ledger.chain_verified per entity is judged: 9 days old is stale, 7 days is not', () => {
    const [stale, nine] = read(entity(1, 40) + ok(1, 30) + ok(1, 9), 9);
    expect(stale).toBe(`1|1|0|${nine}`);
    const [fresh, seven] = read(entity(1, 40) + ok(1, 30) + ok(1, 7), 7);
    expect(fresh).toBe(`1|0|0|${seven}`);
  });
  it('oldest is the oldest of the newest records, and other audit kinds do not count', () => {
    const [line, three] = read(entity(1, 40) + entity(2, 40) + ok(1, 1) + ok(2, 3) + ok(2, 30) + event(1, 'ledger.chain_verified_x', 0), 3);
    expect(line).toBe(`2|0|0|${three}`);
    expect(read(entity(1, 40) + event(1, 'entity.created', 0))[0]).toBe('1|1|0|never');
  });
  it('broken counts entities whose newest chain event is a break, not those verified since', () => {
    expect(read(entity(1, 1) + entity(2, 1) + ok(1, 1) + broke(1, 0) + broke(2, 1) + ok(2, 0))[0].split('|').slice(0, 3)).toEqual(['2', '0', '1']);
  });
  it('a tombstoned entity is not counted', () => {
    const [line, one_] = read(entity(1, 40) + ok(1, 1) + entity(2, 40) + broke(2, 0)
      + `UPDATE public.entity SET purged_at = now(), name = NULL, type_id = NULL, tax_classification = NULL, founding_owner_user_id = NULL WHERE id = '${id(2)}';`, 1);
    expect(line).toBe(`1|0|0|${one_}`);
  });
});

// H27: nothing from the ledger leaves in a record. The positive control shows the same capture finds the canary where it does live.
describe('no ledger content in any record of a break (H27)', () => {
  it('canaries in the description, a memo and the account names appear in no audit, notification or outbox row', async () => {
    const CANARY = 'qacanary109';
    const c = await chained(1, { description: `${CANARY} description`, memo: `${CANARY} memo` });
    must(`UPDATE public.ledger_account SET name = '${CANARY} account' WHERE entity_id = '${c.e}'`, f.db);
    fault(`UPDATE public.journal_line SET base_amount = 987654.3210, native_amount = 987654.3210 WHERE entry_id = '${c.ids[0]}' AND line_no = 1`);
    expect(verify(c.e)[0]).toBe('hash_mismatch');
    const capture = (sql: string) => rows(sql).map((r) => r[0]!).join('\n');
    expect(capture(`SELECT x::text FROM public.journal_entry x WHERE entity_id = '${c.e}'`)).toContain(CANARY);
    const records = [
      capture(`SELECT x::text FROM public.audit_event x WHERE entity_id = '${c.e}'`),
      capture(`SELECT x::text FROM public.notification x WHERE entity_id = '${c.e}'`),
      capture(`SELECT x.to_address || x.payload::text || x.kind FROM app.mail_outbox x WHERE payload ->> 'entity_id' = '${c.e}'`),
    ];
    const hash = chainOf(f.db, c.e)[0]!.entryHash;
    for (const r of records) {
      expect(r.length).toBeGreaterThan(0);
      for (const leak of [CANARY, '987654', hash.slice(0, 16)]) expect(r).not.toContain(leak);
    }
    // The entity's name travels in the owners' mail alone.
    expect(records[2]).toContain(nameOf(c.e));
    expect(records[0] + records[1]).not.toContain(nameOf(c.e));
  });
});
