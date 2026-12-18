// POLY-110 test seam for the export files. Sources: process/cairn/reviews/POLY-110/arch-ruling.md (R2-R8a), security-conditions.md and
// security-ruling-review.md. Expected texts below come from those files, never from a build's output.
//
// Fixture identities (each `exportWorld()` makes its own Trust with fresh users, so no two specs share state):
//   owner "Olive Owner-<tag>" (stepped up), co-owner "Cleo CoOwner-<tag>", manager, viewer, outsider; a second entity B owned by the
//   same owner, with a row in every exported table, so a missing `entity_id` filter shows (S6).
// Every one of the 14 exported tables holds at least one row for entity A and for entity B (S26). Journal rows go through @poly/ledger.
import { createHash } from 'node:crypto';
import { expect } from 'vitest';
import { clientOf } from '../../../packages/db/src/auth.ts';
import { withSession } from '../../../packages/db/src/index.ts';
import { combineImportEntries, postEntry } from '../../../packages/ledger/src/index.ts';
import { link, seed, type Row } from './chain-encoder';
import { sessionWithHandle } from './handle';
import { acct as acctByKey } from './chart';
import { asUser, categoryOf, entry, handDraft, legs, raw, world, type Raw, type User, type World } from './posting';
import { plantRange } from './feeds';
import { must } from './sql';
import { api, signedIn, type Answer } from './web-api';

// ---------------------------------------------------------------------------- what the ruling fixes
/** R3: the 14 exported tables at 0044, and the six exclusions (the catalog's 20 `entity_id` tables = 14 + 6). */
export const EXPORT_TABLES = [
  'public.journal_entry', 'public.journal_line', 'public.journal_chain', 'public.entity_journal_counter', 'public.ledger_account',
  'public.custodial_account', 'public.raw_transaction', 'public.raw_transaction_payload', 'public.import_batch', 'public.provider_account',
  'public.provider_connection', 'public.draft', 'public.draft_line', 'public.rule', 'public.provider_category_map', 'public.custodial_feed_range',
  'public.journal_entry_original', // POLY-223 §6
  'public.entity_import_settings', // POLY-204: on every list provider_category_map is on (ruling § schema)
] as const;
export const EXCLUDED_TABLES = ['public.audit_event', 'public.membership', 'public.invitation', 'public.notification', 'app.job_grant', 'app.entity_write_seq', 'app.connection_request'] as const;
/** The file's order of `tables` is the builder's; what is pinned is the set. */
export const FORMAT = { name: 'polycarpic.export', version: 1, mime: 'application/x-ndjson', headerMax: 4096 } as const;
/** R2 / S10: the name is built from the entity id and a UTC time only. */
export const fileNameRe = (entity: string): RegExp => new RegExp(`^polycarpic-${entity}-\\d{8}T\\d{6}Z\\.jsonl$`);
export const SAFE_NAME = /^[A-Za-z0-9._-]{1,128}$/;
/** Database refusals: [SQLSTATE, message]. R5.3 and S1/S12/S15/A7. */
export const REFUSE = {
  notFound: ['P0001', 'not_found'], stepUp: ['42501', 'step_up_required'], needsSnapshot: ['42501', 'export_needs_snapshot'],
  inProgress: ['55P03', 'export_in_progress'], begun: ['42501', 'export_begun'], notBegun: ['42501', 'export_not_begun'],
} as const;
/** Web answers (R6, R7). Bodies are `{code}`; a viewer, manager, non-member and unknown id get byte-identical 404 bodies (S1). */
export const WEB = {
  notFound: { status: 404, code: 'not_found' }, stepUp: { status: 403, code: 'step_up_required' }, tooMany: { status: 429, code: 'too_many' },
  tooBig: { status: 422, code: 'export_too_large' }, tooLarge: { status: 413, code: 'too_large' }, invalid: { status: 400, code: 'invalid' },
} as const;
export const CAPS = { bufferBytes: 64 * 1024 * 1024, wallSeconds: 120, perProcess: 2, headerBytes: 4096 } as const;

// ---------------------------------------------------------------------------- the file
export type Head = { journal_number: string; entry_hash: string; alg_version: number };
export type Header = {
  format: string; format_version: number; entity: { id: string; type: string; name: string }; exported_at: string; marker: string;
  head: Head | null; head_reason: string | null; tables: string[]; counts: Record<string, number>; rows: number;
};
export type ParsedFile = { header: Header; headerLine: string; tables: Map<string, { columns: string[]; rows: (string | null)[][] }>; lines: string[]; bytes: Buffer };
/** Parse an export's bytes by R2: header line, then per table a `{"table","columns"}` line and its `{"t","r"}` lines; LF only, no BOM, no trailer. */
export function parseExport(bytes: Buffer): ParsedFile {
  const text = bytes.toString('utf8');
  expect(text.charCodeAt(0), 'no BOM').not.toBe(0xfeff);
  expect(text.includes('\r'), 'LF line ends only').toBe(false);
  expect(text.endsWith('\n'), 'the last line ends in LF').toBe(true);
  const lines = text.slice(0, -1).split('\n');
  const header = JSON.parse(lines[0]!) as Header;
  const tables = new Map<string, { columns: string[]; rows: (string | null)[][] }>();
  let cur: { columns: string[]; rows: (string | null)[][] } | null = null;
  for (const l of lines.slice(1)) {
    const o = JSON.parse(l) as { table?: string; columns?: string[]; t?: string; r?: (string | null)[] };
    if (o.table !== undefined) { cur = { columns: o.columns!, rows: [] }; tables.set(o.table, cur); }
    else { expect(o.t && tables.get(o.t), `row line before its table line: ${l.slice(0, 60)}`).toBe(cur); cur!.rows.push(o.r!); }
  }
  return { header, headerLine: lines[0]!, tables, lines, bytes };
}
/** A file's rows of one table as column-name → text objects. */
export const rowsOfFile = (f: ParsedFile, table: string): Row[] => {
  const t = f.tables.get(table);
  return (t?.rows ?? []).map((r) => Object.fromEntries(t!.columns.map((c, i) => [c, r[i] ?? null])));
};
/**
 * S22(3): recompute the chain from the file's own rows with the test-only encoder (chain-encoder.ts, written from ENCODING.md): entries
 * in journal_number order from the entity's seed, lines by entry_id. Returns the head the rows give, or null for no entries.
 */
export function headFromRows(f: ParsedFile): { journal_number: string; entry_hash: string; links: number } | null {
  const entries = rowsOfFile(f, 'public.journal_entry').sort((a, b) => Number(a.journal_number) - Number(b.journal_number));
  const lines = rowsOfFile(f, 'public.journal_line');
  // POLY-223 §6: each row at its own chain row's version, a v2 row with its link rows from the file (the file alone rebuilds the head).
  const alg = new Map(rowsOfFile(f, 'public.journal_chain').map((c) => [c.entry_id!, String(c.alg_version)]));
  const links = f.tables.has('public.journal_entry_original') ? rowsOfFile(f, 'public.journal_entry_original') : [];
  let prev = seed(f.header.entity.id);
  let last: string | null = null;
  for (const e of entries) {
    const v = alg.get(e.id!) ?? '1';
    prev = link(prev, e, lines.filter((l) => l.entry_id === e.id), v, v === '2' ? links.filter((o) => o.entry_id === e.id).map((o) => o.original_id!) : []);
    last = e.journal_number!;
  }
  return last === null ? null : { journal_number: last, entry_hash: prev.toString('hex'), links: entries.length };
}
export const sha256hex = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

// ---------------------------------------------------------------------------- the world
export type ExportWorld = {
  w: World;
  /** A second owner of entity A (seated as superuser: the owner gate is not under test here). */
  coOwner: User;
  /** Entity B: owned by `w.owner`, a row in every exported table. */
  b: World;
  /** Planted forbidden-column strings (S7 canaries); none may appear in any export's bytes. */
  canaries: string[];
  /** Strings that must appear (A's own data), so a "nothing found" check has a positive control. */
  present: string[];
};
const q = (v: string) => `'${v.replace(/'/g, "''")}'`;
const one = (db: string, sql: string): string => must(sql, db).rows[0]![0]!;

/** Seed one entity with a row in each of the 14 tables: accounts and custodial through the routes, two posted entries, a draft with lines, a rule, raw imports with payloads. */
async function fill(w: World, tag: string): Promise<void> {
  const r1: Raw = raw(w, { payee: `Payee ${tag} 1`, memo: `memo ${tag} 1`, payload: { source: 'qa', tag } });
  const r2: Raw = raw(w, { amount: '-20.00', payee: `Payee ${tag} 2`, memo: null });
  plantRange(w.db, w, { custodial: w.custodial, kind: 'started', start: '2000-01-01' }); // POLY-220: the rows are posted below, so a feed covers them; this is also the row of the sixteenth table
  // two postings through @poly/ledger (bank transaction r1 and r2), drafts made by hand then linked
  await asUser(w.owner, async (qq, tx) => {
    for (const r of [r1, r2]) {
      const d = await handDraft(qq, w, r);
      const made = await postEntry(tx, { entityId: w.e, postingDate: r.date, description: `Entry ${tag} ${r.payee}`, sourceRef: 'import',
        lines: legs(w, r).map((l) => ({ accountId: l.account, currency: 'USD', nativeAmount: l.amount, baseAmount: l.amount, memo: `line ${tag}` })) });
      await qq(`UPDATE public.draft SET entry_id = $1 WHERE id = $2`, [made.id, d]);
    }
  });
  // a draft that is not posted has lines (draft_line) and a rule (rule): written as the owner through the real session (the tables stamp the actor)
  const r3 = raw(w, { amount: '-5.00', payee: `Unposted ${tag}` });
  await asUser(w.owner, async (qq) => {
    const d = await handDraft(qq, w, r3);
    await qq(`INSERT INTO public.draft_line (draft_id, entity_id, line_no, account_id, side, amount) VALUES ($1, $2, 1, $3, 'debit', 5)`, [d, w.e, w.expenses]);
    await qq(`INSERT INTO public.rule (entity_id, match_kind, pattern, offset_account_id, source_raw_transaction_id) VALUES ($1, 'equals', $2, $3, $4)`, [w.e, `Rule ${tag}`, w.expenses, r3.id]);
    await qq(`INSERT INTO public.provider_category_map (entity_id, provider, provider_category, account_id) VALUES ($1, 'fake', $2, $3)`, [w.e, `CATEGORY_${tag}`.toUpperCase(), w.expenses]);
    await qq(`INSERT INTO public.entity_import_settings (entity_id, schedule) VALUES ($1, 'daily')`, [w.e]); // POLY-204: an exported table, written in the owner's session (SC3)
  });
}

export async function exportWorld(db: string): Promise<ExportWorld> {
  const w = await world(db);
  const tag = w.e.slice(0, 8);
  await fill(w, `A${tag}`);
  // POLY-223 (SC6, S26): the two postings of A are combined, so the seventeenth table (journal_entry_original) holds rows for the file to carry
  await asUser(w.owner, async (_qq, tx) => {
    const ids = must(`SELECT id FROM public.journal_entry WHERE entity_id = '${w.e}' AND source_ref = 'import' ORDER BY journal_number`, db).rows.map((r) => r[0]!);
    await combineImportEntries(tx, w.e, { entryIds: ids, description: `Combined A${tag}`, lines: [{ accountId: w.expenses, side: 'debit', amount: '104.20', memo: null }] });
  });
  const coOwner = signedIn(db, { name: `Cleo CoOwner-${tag}` });
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${coOwner.id}', 'owner')`, db);
  // entity B: same owner, own custodial account / connection / account / batch
  // POLY-209: bare keeps this fixture's chart as before 0060
  const made = await api('POST', '/api/v1/entities', { handle: w.owner.handle, body: { name: `Trust B ${tag}`, type: 'trust', taxClassification: 'trust_grantor', chartTemplate: 'bare' } });
  expect(made.status, made.text).toBe(201);
  const e2: string = made.body.id;
  const chk = await api('POST', `/api/v1/entities/${e2}/custodial-accounts`, { handle: w.owner.handle, body: { name: 'checking B', institution: 'Bank B', accountType: 'checking' } });
  expect(chk.status, chk.text).toBe(201);
  const connection = one(db, `INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${e2}', 'fake', 'aggregator', '${w.owner.id}') RETURNING id`);
  const providerAccount = one(db, `INSERT INTO public.provider_account (entity_id, connection_id, provider_account_ref, name, custodial_account_id, tracked) VALUES ('${e2}', '${connection}', 'fake-b-001', 'Acct B', '${chk.body.id}', true) RETURNING id`);
  const batch = one(db, `INSERT INTO public.import_batch (entity_id, connection_id, status, range_from, range_to, finished_at) VALUES ('${e2}', '${connection}', 'done', DATE '2026-01-01', DATE '2026-01-31', now()) RETURNING id`);
  const cash = one(db, `SELECT id FROM public.ledger_account WHERE entity_id = '${e2}' AND custodial_account_id = '${chk.body.id}'`);
  const b: World = { ...w, e: e2, custodial: chk.body.id, cash, income: await categoryOf(db, e2, w.owner.handle, 'income', 'Wages', 'ordinary_income'), expenses: await categoryOf(db, e2, w.owner.handle, 'living_expense', 'Groceries', 'not_deductible'), suspense: acctByKey(db, e2, 'suspense').id, connection, providerAccount, batch };
  await fill(b, `B${tag}`);
  // S7 canaries: strings in every forbidden column the superuser can reach. NOT a secret form: plain marker words.
  const canaries = [`canary-invitee-${tag}@canary.test`, `canary-audit-${tag}`, `canary-notice-${tag}`, `canary-session-${tag}`];
  must(`INSERT INTO public.invitation (entity_id, email, role, inviter_user_id, token_hash, expires_at) VALUES ('${w.e}', '${canaries[0]}', 'viewer', '${w.owner.id}', sha256(convert_to('canary-${w.e}', 'UTF8')), now() + interval '1 day')`, db);
  must(`INSERT INTO public.notification (entity_id, recipient_user_id, kind, payload) VALUES ('${w.e}', '${w.owner.id}', 'qa.canary', jsonb_build_object('c', '${canaries[2]}'))`, db);
  return { w, coOwner, b, canaries, present: [`Payee A${tag} 1`, `memo A${tag} 1`, `Entry A${tag}`, `Rule A${tag}`] };
}

/** A second session for `user` whose step-up stamp is `ageSeconds` old (null: no stamp). Returns the handle. */
export const sessionAged = (db: string, user: User, ageSeconds: number | null): string =>
  sessionWithHandle(db, user.id, ageSeconds === null ? {} : { recentSecondsAgo: ageSeconds }).handle;

// ---------------------------------------------------------------------------- the routes (R6, R7)
export const exportPath = (e: string): string => `/api/v1/entities/${e}/export`;
export const recheckPath = (e: string): string => `${exportPath(e)}/recheck`;
export const postExport = (e: string, handle: string, headers: Record<string, string | null> = {}): Promise<Answer> => api('POST', exportPath(e), { handle, body: {}, headers }) // the hooks refuse a POST without a JSON content type (415); the page sends {} too;
export const postRecheck = (e: string, handle: string, header: unknown): Promise<Answer> => api('POST', recheckPath(e), { handle, body: header });
/** A successful export's bytes. `api()` returns text; the bytes are rebuilt as UTF-8 (the file is UTF-8). */
export async function exportBytes(e: string, handle: string): Promise<{ answer: Answer; file: ParsedFile }> {
  const answer = await postExport(e, handle);
  expect(answer.status, answer.text.slice(0, 300)).toBe(200);
  return { answer, file: parseExport(Buffer.from(answer.text, 'utf8')) };
}

// ---------------------------------------------------------------------------- reads (superuser)
export type ExportEvent = { id: string; actor_user_id: string; payload: any; created_at: string };
export const exportEvents = (db: string, e: string): ExportEvent[] =>
  must(`SELECT row_to_json(q)::text FROM (SELECT id, actor_user_id, payload, created_at FROM public.audit_event WHERE entity_id = '${e}' AND kind = 'export.completed' ORDER BY created_at, id) q`, db).rows.map((r) => JSON.parse(r[0]!));
export const exportMails = (db: string, e: string): { user_id: string; kind: string; payload: any }[] =>
  must(`SELECT row_to_json(q)::text FROM (SELECT user_id, kind, payload FROM app.mail_outbox WHERE kind = 'export_completed' AND payload ->> 'entity_name' = (SELECT name FROM public.entity WHERE id = '${e}') ORDER BY user_id) q`, db).rows.map((r) => JSON.parse(r[0]!));
/** The entity's write sequence (R4). */
export const writeSeq = (db: string, e: string): string => one(db, `SELECT seq::text FROM app.entity_write_seq WHERE entity_id = '${e}'`);
/** The chain head the verifier's own counter holds, as the three fields (compare with a file's header). */
export const storedHead = (db: string, e: string): Head | null => {
  const r = must(`SELECT c.head_number::text, encode(l.entry_hash, 'hex'), l.alg_version FROM public.entity_journal_counter c JOIN public.journal_chain l ON l.entity_id = c.entity_id AND l.journal_number = c.head_number WHERE c.entity_id = '${e}'`, db).rows[0];
  return r ? { journal_number: r[0]!, entry_hash: r[1]!, alg_version: Number(r[2]) } : null;
};
export { entry, withSession, clientOf };

// ---------------------------------------------------------------------------- a raw poly_app transaction (the definers' own tests)
import { ENTER_SESSION } from './handle';
import { pgmod } from './second-step';
import { url } from './pg';
export type AppTx = { q: (text: string, values?: unknown[]) => Promise<any[]>; fail: (text: string, values?: unknown[]) => Promise<{ code: string; message: string } | null>; commit: () => Promise<void>; end: () => Promise<void> };
/** poly_app on its own connection in an open transaction at `iso` (default REPEATABLE READ, as begin_export needs), entered by `handle`. */
export async function appTx(db: string, handle: string, iso: 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE' = 'REPEATABLE READ'): Promise<AppTx> {
  const c = new pgmod.Client({ connectionString: url('poly_app', db) });
  await c.connect();
  const q = async (text: string, values?: unknown[]) => (await c.query({ text, values, queryMode: 'extended' })).rows as any[];
  await c.query(`BEGIN ISOLATION LEVEL ${iso}`);
  await q(ENTER_SESSION, [handle]);
  return {
    q,
    // a refused statement aborts the transaction in Postgres: use a savepoint so a test can read the SQLSTATE and carry on
    fail: async (text, values) => {
      await c.query('SAVEPOINT qa_fail');
      try { await q(text, values); await c.query('RELEASE SAVEPOINT qa_fail'); return null; } catch (e: any) { await c.query('ROLLBACK TO SAVEPOINT qa_fail'); return { code: String(e.code), message: String(e.message) }; }
    },
    commit: async () => { await c.query('COMMIT'); },
    end: async () => { await c.query('ROLLBACK').catch(() => {}); await c.end(); },
  };
}
/** Addendum I3: no begun export outlives its transaction. Superuser count, the whole table. */
export const begunRows = (db: string): number => Number(must(`SELECT count(*) FROM app.export_begun`, db).rows[0]![0]);
export const BEGIN_SQL = 'SELECT * FROM app.begin_export($1)';
export const COMPLETE_SQL = 'SELECT app.complete_export($1, $2, $3) AS id';
export const RECHECK_SQL = 'SELECT * FROM app.recheck_export($1, $2, $3)';

// ---------------------------------------------------------------------------- rate limits, size and faults
/** A fresh owner of `w`'s entity (superuser seat) with a stepped-up session: the `export` action limits 2 a minute per account, so a loop of exports uses one each. */
export function freshOwner(w: World, name = 'Fresh Owner'): string {
  const u = signedIn(w.db, { name });
  must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'owner')`, w.db);
  return u.handle;
}
/**
 * Imported bank transactions whose payloads total about `bytes` (a payload is capped at 64 KiB by raw_transaction_payload_size_check, measured
 * uncompressed, so it is many rows of incompressible text built SQL-side; nothing large crosses the harness). The export carries them as stored.
 */
export function bigRaw(w: World, bytes: number): number {
  const n = Math.ceil(bytes / 58_000);
  must(`WITH r AS (INSERT INTO public.raw_transaction (entity_id, connection_id, batch_id, provider_account_id, posted_date, amount, currency, payee, memo, provider_txn_id, dedup_hash)
      SELECT '${w.e}', '${w.connection}', '${w.batch}', '${w.providerAccount}', DATE '2026-01-20', -1, 'USD', 'big', NULL, NULL, sha256(convert_to(gen_random_uuid()::text, 'UTF8')) FROM generate_series(1, ${n}) RETURNING id)
    INSERT INTO public.raw_transaction_payload (raw_transaction_id, entity_id, payload)
      SELECT r.id, '${w.e}', jsonb_build_object('pad', (SELECT string_agg(md5(random()::text || r.id::text || k::text), '') FROM generate_series(1, 1700) k)) FROM r`, w.db);
  return n;
}
/** Wait until `cond` holds (polling, 20 s), for a fact that settles after a stream is cancelled. */
export async function eventually(cond: () => boolean, label: string, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`timed out: ${label}`);
}
