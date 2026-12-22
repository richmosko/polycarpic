// POLY-196 (ruling.md @ 954a64fd §1 C3/C4/C6/C7/Q3/Q5, §3, §5): ingest through a parser socket, on a real database. No container: the parser
// is either the real server (apps/parser serve(), real children) or @poly/parse's startFakeParser, on a socket in a temp dir.
//  - every row is validated before any write: a batch whose LAST row is bad attempts no INSERT at all (counted by a non-transactional sequence,
//    so a rollback cannot hide a partial write);
//  - a refusal is an ImportFailure with its code and count, and recordFailedBatch stores both;
//  - the writer's caps are at or under the database's CHECKs, and a payload at the writer's cap passes the database's;
//  - the fakes through the real parser land the same counts as main's direct path.
// Titles end [red if: <wrong build>]. Red today: ingest takes no transport, and writer.ts, failure.ts and packages/parse do not exist.
// Seam @ 6bb8dc495: startFakeParser({ path, behaviour, rows | bytes }). ASSUMED: serve(path) from apps/parser/src/main.ts resolves to { close() }.
// Addendum 1: a repeated id in one answer is row_duplicate. seceng SC9: no parser text reaches a message, a log or a column.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Opener } from '@poly/secrets';
import { dbEnv } from './helpers/api';
import { seedGrant } from './helpers/job';
import { ID, importFixture, must, seedAccount, seedConnection, type ImportFx } from './helpers/import';
import { gateFile, socketRefusal } from './helpers/sandbox-gate';
const gate = gateFile(await socketRefusal()); // POLY-224 E1: a Unix socket bind refused by the shell sandbox skips locally only

const M = ID.manager;
const RANGE = { from: '2026-01-01', to: '2026-01-31' };
const NEVER_OPEN = { use: async () => { throw new Error('the fakes open nothing'); } } as unknown as Opener;
const ROW = (over: Record<string, unknown> = {}) => ({ providerAccountRef: 'acct-1', postedDate: '2026-01-15', amount: '-12.34', currency: 'USD', payee: 'Corner Cafe', memo: '', providerTxnId: null, payload: { source: 'qa' }, ...over });

let f: ImportFx;
let db: string;
let st: any; let dbm: any; let imp: any; let lim: any; let testing: any; let client: any; let failure: any;
let realParser: { close(): Promise<void> };
let REAL_SOCK: string;
const dir = mkdtempSync(join(tmpdir(), 'poly196-db-'));
let k = 0;
const fakes: { close(): Promise<void> }[] = [];
const count = (sql: string) => Number(must(sql, db).rows[0]![0]);
const inserts = () => count(`SELECT last_value - 1 + (CASE WHEN is_called THEN 1 ELSE 0 END) FROM qa196.raw_insert_seq`);

/** A connection with tracked accounts under the scratch entity, and its grant. */
function target(provider: string, refs: string[]) {
  const connectionId = seedConnection(db, f.S.entity, M, { provider });
  const accounts = Object.fromEntries(refs.map((r) => [r, seedAccount(db, f.S.entity, connectionId, r)]));
  return { t: { entityId: f.S.entity, connectionId }, grant: seedGrant(db, f.S.entity, connectionId), accounts };
}
async function fakeWith(rows: unknown[]): Promise<string> {
  const path = join(dir, `f${k++}.sock`);
  fakes.push(await testing.startFakeParser({ path, behaviour: 'rows', rows }));
  return path;
}
const run = (x: { t: any; grant: Buffer }, sock: string) =>
  dbm.withSystem('import_poll', x.t, new Uint8Array(x.grant), (tx: any) => imp.ingest(tx, NEVER_OPEN, client.socketTransport(sock), x.t, RANGE));
/** Runs ingest expecting an ImportFailure; returns it. */
async function refused(x: { t: any; grant: Buffer }, sock: string) {
  let err: any = null;
  await run(x, sock).catch((e: unknown) => { err = e; });
  expect(err, 'ingest must refuse').not.toBeNull();
  expect(err).toBeInstanceOf(failure.ImportFailure);
  return err as { code: string; rows: number | null };
}

beforeAll(async () => { if (gate.skip) return;
  f = await importFixture();
  db = f.db;
  st = await import('../../packages/db/src/startup.ts');
  await st.close();
  st.configure({ app: dbEnv('poly_app', db), auth: dbEnv('poly_auth', db), worker: dbEnv('poly_worker', db), operator: dbEnv('poly_operator', db) });
  dbm = await import('../../packages/db/src/index.ts');
  imp = await import('../../packages/import/src/ingest.ts');
  client = await import('../../packages/import/src/parser-client.ts');
  failure = await import('../../packages/import/src/failure.ts');
  lim = await import('../../packages/parse/src/limits.ts');
  testing = await import('../../packages/parse/src/testing.ts');
  // A counter of INSERT attempts on raw_transaction that a rollback cannot undo (sequences are not transactional). This file's own database only.
  must(`CREATE SCHEMA qa196; CREATE SEQUENCE qa196.raw_insert_seq;
    CREATE FUNCTION qa196.count_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$ BEGIN PERFORM nextval('qa196.raw_insert_seq'); RETURN NEW; END $$;
    CREATE TRIGGER qa196_count_insert BEFORE INSERT ON public.raw_transaction FOR EACH ROW EXECUTE FUNCTION qa196.count_insert();
    GRANT USAGE ON SCHEMA qa196 TO poly_worker; GRANT EXECUTE ON FUNCTION qa196.count_insert() TO poly_worker;`, db);
  const { serve } = await import('../../apps/parser/src/main.ts');
  // its own directory: the real server treats any other entry beside its socket as residue (SC5) and exits 70
  REAL_SOCK = join(mkdtempSync(join(dir, 'real-')), 'parser.sock');
  realParser = await (serve as any)(REAL_SOCK);
}, 60_000);
afterAll(async () => { if (gate.skip) return;
  for (const x of fakes) await x.close().catch(() => undefined);
  await realParser?.close().catch(() => undefined);
  if (db) must(`DROP TRIGGER IF EXISTS qa196_count_insert ON public.raw_transaction; DROP SCHEMA IF EXISTS qa196 CASCADE;`, db);
  await st?.close?.(); await f?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(gate.skip)('the counter sees inserts (positive control for C3)', () => {
  it('a good one-row batch is one INSERT attempt and one row [red if: the counter is blind, making the C3 test vacuous]', async () => {
    const x = target('fake', ['acct-1']);
    const before = inserts();
    const r = await run(x, await fakeWith([ROW({ providerTxnId: 'ctl-1' })]));
    expect(r.inserted).toBe(1);
    expect(inserts() - before).toBe(1);
  });
});

describe.skipIf(gate.skip)('C3: every row is validated before any write', () => {
  it('four good rows then one bad: no INSERT is attempted, nothing is kept, and the failure is row_field with 1 row [red if: validation runs inside the insert loop]', async () => {
    const x = target('fake', ['acct-1']);
    const before = inserts();
    const rows = [1, 2, 3, 4].map((i) => ROW({ providerTxnId: `ok-${i}` })).concat([ROW({ amount: '1e400' })]);
    const e = await refused(x, await fakeWith(rows));
    expect({ code: e.code, rows: e.rows }).toEqual({ code: 'row_field', rows: 1 });
    expect(inserts() - before, 'no INSERT attempt at all').toBe(0);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${x.t.connectionId}'`)).toBe(0);
  });
  it('the refused count is every bad row of the answer, not the first [red if: the writer stops at the first refusal]', async () => {
    const x = target('fake', ['acct-1']);
    const e = await refused(x, await fakeWith([ROW({ payee: 'a'.repeat(201) }), ROW(), ROW({ currency: 'usd' }), ROW({ postedDate: '2026-02-30' })]));
    expect({ code: e.code, rows: e.rows }).toEqual({ code: 'row_field', rows: 3 });
  });
});

describe.skipIf(gate.skip)('the refusal is the writer\'s, never the database\'s', () => {
  const CASES: [string, Record<string, unknown>, string][] = [
    ['a payee of 201 code points (the DB would say 23514)', { payee: 'p'.repeat(201) }, 'row_field'],
    ['a memo of 501 (23514)', { memo: 'm'.repeat(501) }, 'row_field'],
    ['17 integer digits (22003)', { amount: '12345678901234567' }, 'row_field'],
    ['a lower-case currency (23514)', { currency: 'usd' }, 'row_field'],
    ['a txn id of 201 (23514)', { providerTxnId: 't'.repeat(201) }, 'row_field'],
    ['NUL inside the payload (22P05)', { payload: { a: 'x\u0000' } }, 'row_field'],
    ['a day outside the range', { postedDate: '2026-02-01' }, 'row_range'],
    ['an extra entity key', { entityId: '00000000-0000-4000-8000-000000000001' }, 'row_shape'],
  ];
  for (const [name, over, code] of CASES) {
    it(`${name} is ${code} [red if: that writer check is removed and the database refuses instead]`, async () => {
      const x = target('fake', ['acct-1']);
      const e = await refused(x, await fakeWith([ROW(over)]));
      expect(e.code).toBe(code);
    });
  }
});

describe.skipIf(gate.skip)('row_account', () => {
  it('rows naming the connection\'s other account are refused, and neither account gains a row [red if: rows are filed under the asked account, as today]', async () => {
    const x = target('fake', ['acct-1', 'acct-2']);
    const e = await refused(x, await fakeWith([ROW({ providerAccountRef: 'acct-2' })]));
    expect({ code: e.code, rows: e.rows }).toEqual({ code: 'row_account', rows: 1 });
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${x.t.connectionId}'`)).toBe(0);
  });
});

describe.skipIf(gate.skip)('what the writer keeps', () => {
  it('control and bidi characters are removed from payee and memo before the INSERT, and NUL never reaches the database [red if: payee goes in raw]', async () => {
    const x = target('fake', ['acct-1']);
    await run(x, await fakeWith([ROW({ payee: 'A\u202EB\u0000C', memo: 'm\u2066e\u0007mo', providerTxnId: 'clean-1' })]));
    expect(must(`SELECT payee, memo FROM public.raw_transaction WHERE connection_id = '${x.t.connectionId}'`, db).rows).toEqual([['ABC', 'memo']]);
  });
  it('a repeated providerTxnId in one answer is row_duplicate and nothing is written (Addendum 1) [red if: the repeat reaches ON CONFLICT and is counted]', async () => {
    const x = target('fake', ['acct-1']);
    const before = inserts();
    const e = await refused(x, await fakeWith([ROW({ providerTxnId: 'dup' }), ROW({ providerTxnId: 'dup', amount: '-1.00' })]));
    expect({ code: e.code, rows: e.rows }).toEqual({ code: 'row_duplicate', rows: 1 });
    expect(inserts() - before).toBe(0);
  });
  it('the same id on a later run is still a counted duplicate, not a refusal [red if: the cross-run path is refused]', async () => {
    const x = target('fake', ['acct-1']);
    const sock = await fakeWith([ROW({ providerTxnId: 'again' })]);
    expect((await run(x, sock)).inserted).toBe(1);
    const r = await run(x, sock);
    expect([r.inserted, r.duplicate]).toEqual([0, 1]);
  });
  it('a payload at the writer\'s 32,768-byte cap, as many small keys, passes the database\'s 65,536 pg_column_size CHECK (Q5, unmeasured in the ruling) [red if: jsonb\'s binary form outgrows the margin]', async () => {
    const payload: Record<string, number> = {};
    for (let i = 0; JSON.stringify(payload).length < lim.PAYLOAD_MAX_BYTES - 12; i++) payload[`k${i}`] = i;
    while (Buffer.byteLength(JSON.stringify(payload)) > lim.PAYLOAD_MAX_BYTES) delete payload[Object.keys(payload).at(-1)!];
    expect(Buffer.byteLength(JSON.stringify(payload))).toBeGreaterThan(lim.PAYLOAD_MAX_BYTES - 16);
    const x = target('fake', ['acct-1']);
    const r = await run(x, await fakeWith([ROW({ providerTxnId: 'big-payload', payload })]));
    expect(r.inserted).toBe(1);
    const size = count(`SELECT pg_column_size(p.payload) FROM public.raw_transaction_payload p JOIN public.raw_transaction t ON t.id = p.raw_transaction_id WHERE t.connection_id = '${x.t.connectionId}'`);
    expect(size).toBeLessThanOrEqual(65_536);
  });
});

describe.skipIf(gate.skip)('C6: the writer\'s caps are at or under the database\'s CHECKs', () => {
  const def = (table: string, name: string) => must(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.${table}'::regclass AND conname = '${name}'`, db).rows[0]?.[0] ?? '';
  const num = (s: string) => { const m = /<=\s*(\d+)|BETWEEN\s+\d+\s+AND\s+(\d+)/i.exec(s); return Number(m?.[1] ?? m?.[2]); };
  it('payee, memo, txn id, category and payload [red if: a CHECK or a writer constant moves alone]', () => {
    expect(lim.PAYEE_MAX).toBeLessThanOrEqual(num(def('raw_transaction', 'raw_transaction_payee_check')));
    expect(lim.MEMO_MAX).toBeLessThanOrEqual(num(def('raw_transaction', 'raw_transaction_memo_check')));
    expect(lim.TXN_ID_MAX).toBeLessThanOrEqual(num(def('raw_transaction', 'raw_transaction_provider_txn_id_check')));
    expect(lim.CATEGORY_MAX).toBeLessThanOrEqual(num(def('raw_transaction', 'raw_transaction_provider_category_check')));
    const payloadCheck = must(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.raw_transaction_payload'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%pg_column_size%'`, db).rows[0]?.[0] ?? '';
    expect(lim.PAYLOAD_MAX_BYTES).toBeLessThanOrEqual(num(payloadCheck));
    expect([lim.PAYEE_MAX, lim.MEMO_MAX, lim.TXN_ID_MAX, lim.CATEGORY_MAX], 'and equal, as ruled').toEqual([200, 500, 200, 100]);
  });
  it('the account ref cap equals provider_account\'s', () => {
    const d = must(`SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.provider_account'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%provider_account_ref%'`, db).rows.map((r) => r[0]).join(' ');
    expect(lim.ACCOUNT_REF_MAX).toBeLessThanOrEqual(num(d));
  });
});

describe.skipIf(gate.skip)('SC9: a failure record leaks nothing', () => {
  const MARKER = 'QA196MARKERzq';
  const allText = (connectionId: string) => must(`SELECT coalesce(string_agg(b::text, '|'), '') FROM public.import_batch b WHERE connection_id = '${connectionId}'`, db).rows[0]![0]!;
  it('an answer that is not JSON and holds a marker: answer_invalid, and the marker is in no message and no column [red if: a JSON.parse message is carried]', async () => {
    const x = target('fake', ['acct-1']);
    const path = join(dir, `m${k++}.sock`);
    const body = Buffer.from(`{"v":1,"id":"${MARKER}`);
    const framed = Buffer.concat([Buffer.from([0, 0, 0, body.length]), body]);
    fakes.push(await testing.startFakeParser({ path, behaviour: 'bytes', bytes: new Uint8Array(framed) }));
    const e = await refused(x, path);
    expect(e.code).toBe('answer_invalid');
    expect(String((e as unknown as Error).message) + JSON.stringify(e)).not.toContain(MARKER);
    await dbm.withSystem('import_poll', x.t, new Uint8Array(x.grant), (tx: any) => imp.recordFailedBatch(tx, x.t, RANGE, e));
    expect(allText(x.t.connectionId)).not.toContain(MARKER);
  });
  it('a refused row holding the marker: row_field, and the marker is in no message and no column', async () => {
    const x = target('fake', ['acct-1']);
    const e = await refused(x, await fakeWith([ROW({ payee: MARKER + 'p'.repeat(200) })]));
    expect(e.code).toBe('row_field');
    expect(String((e as unknown as Error).message) + JSON.stringify(e)).not.toContain(MARKER);
    await dbm.withSystem('import_poll', x.t, new Uint8Array(x.grant), (tx: any) => imp.recordFailedBatch(tx, x.t, RANGE, e));
    expect(allText(x.t.connectionId)).not.toContain(MARKER);
  });
});

describe.skipIf(gate.skip)('the failure record', () => {
  it('recordFailedBatch stores the code and the count [red if: the failure is recorded without them]', async () => {
    const x = target('fake', ['acct-1']);
    const id = await dbm.withSystem('import_poll', x.t, new Uint8Array(x.grant), (tx: any) => imp.recordFailedBatch(tx, x.t, RANGE, { code: 'row_field', rows: 3 }));
    expect(must(`SELECT status, failure_code, failure_rows::text FROM public.import_batch WHERE id = '${id}'`, db).rows).toEqual([['failed', 'row_field', '3']]);
  });
  it('no parser at the socket path is parser_unavailable, and is recorded as such [red if: a missing parser throws something uncoded]', async () => {
    const x = target('fake', ['acct-1']);
    const e = await refused(x, join(dir, 'absent.sock'));
    expect({ code: e.code, rows: e.rows }).toEqual({ code: 'parser_unavailable', rows: null });
    const id = await dbm.withSystem('import_poll', x.t, new Uint8Array(x.grant), (tx: any) => imp.recordFailedBatch(tx, x.t, RANGE, e));
    expect(must(`SELECT failure_code, coalesce(failure_rows::text, '-') FROM public.import_batch WHERE id = '${id}'`, db).rows).toEqual([['parser_unavailable', '-']]);
  });
});

describe.skipIf(gate.skip)('S4: the fakes through the real parser land what main landed', () => {
  it('fake: 60 rows on the first run, 60 duplicates on the second (main e20e5f33d) [red if: routing loses, adds or re-hashes a row]', async () => {
    const x = target('fake', ['fake-chk-001', 'fake-sav-002', 'fake-crd-003']);
    const a = await run(x, REAL_SOCK);
    expect([a.inserted, a.duplicate]).toEqual([60, 0]);
    const b = await run(x, REAL_SOCK);
    expect([b.inserted, b.duplicate]).toEqual([0, 60]);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${x.t.connectionId}' AND payee = 'Coffee Shop' AND posted_date = '2026-01-15'`), 'both twins on each structural account').toBe(4);
  });
  it('fake-persona-1: 50 rows, then 50 duplicates [red if: a persona row is lost through the parser]', async () => {
    const { persona1 } = await import('../../packages/import/src/personas/persona-1.ts');
    const x = target('fake-persona-1', persona1.accounts.map((a: { ref: string }) => a.ref));
    const a = await run(x, REAL_SOCK);
    expect([a.inserted, a.duplicate]).toEqual([50, 0]);
    const b = await run(x, REAL_SOCK);
    expect([b.inserted, b.duplicate]).toEqual([0, 50]);
  });
});

// SC8 (security-conditions.md @ 6b0bcd02b; Addendum 3): nothing reaches the database before `end` is read, counted and matched. A raw parser
// written here sends the head and N good rows, then pauses until the test releases it: zero INSERT attempts while paused; then either a refusal
// frame (zero ever) or end (the rows go in). Plant: insert each row as it arrives → INSERTs seen while paused, and left after a refusal.
describe.skipIf(gate.skip)('SC8: no row reaches the database before end', () => {
  async function paused(n: number) {
    const { createServer } = await import('node:net');
    const path = join(mkdtempSync(join(dir, 'pause-')), 'p.sock');
    let release!: (how: 'end' | 'refuse') => void;
    const gate = new Promise<'end' | 'refuse'>((r) => { release = r; });
    let sent!: () => void;
    const rowsSent = new Promise<void>((r) => { sent = r; });
    const fr = (o: unknown) => { const b = Buffer.from(JSON.stringify(o)); const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, b]); };
    const srv = createServer((c) => {
      let buf = Buffer.alloc(0);
      let started = false;
      c.on('error', () => undefined);
      c.on('data', async (d) => {
        buf = Buffer.concat([buf, d]);
        if (started || buf.length < 4) return;
        const hl = buf.readUInt32BE(0);
        if (buf.length < 4 + hl + 4 || buf.length < 8 + hl + buf.readUInt32BE(4 + hl)) return;
        started = true;
        const id = JSON.parse(buf.subarray(4, 4 + hl).toString()).id;
        c.write(Buffer.concat([fr({ v: 1, id, ok: true }), ...Array.from({ length: n }, (_, i) => fr(ROW({ providerTxnId: `sc8-${i}-${k}` })))]), () => sent());
        const how = await gate;
        c.end(how === 'end' ? fr({ v: 1, id, end: true, rows: n }) : fr({ v: 1, id, ok: false, code: 'parse_failed' }));
      });
    });
    await new Promise<void>((r) => srv.listen(path, r));
    fakes.push({ close: () => new Promise<void>((r) => srv.close(() => r())) });
    return { path, release, rowsSent };
  }
  it('N rows then a pause: zero INSERT attempts while paused; then a refusal frame: zero ever, and the code is the refusal\'s [red if: rows are inserted as they arrive]', async () => {
    const x = target('fake', ['acct-1']);
    const p = await paused(5);
    const before = inserts();
    const ran = refused(x, p.path);
    await p.rowsSent;
    await new Promise((r) => setTimeout(r, 750)); // the worker has had the rows for a while
    expect(inserts() - before, 'no INSERT before end').toBe(0);
    p.release('refuse');
    const e = await ran;
    expect(e.code).toBe('parse_failed');
    expect(inserts() - before, 'none after the refusal either').toBe(0);
    expect(count(`SELECT count(*) FROM public.raw_transaction WHERE connection_id = '${x.t.connectionId}'`)).toBe(0);
  }, 30_000);
  it('control: the same pause then end: zero while paused, then the N rows go in [red if: the pause test is vacuous]', async () => {
    const x = target('fake', ['acct-1']);
    const p = await paused(5);
    const before = inserts();
    const ran = run(x, p.path);
    await p.rowsSent;
    await new Promise((r) => setTimeout(r, 750));
    expect(inserts() - before).toBe(0);
    p.release('end');
    expect((await ran).inserted).toBe(5);
    expect(inserts() - before).toBe(5);
  }, 30_000);
});
