// POLY-223 test seam (qa). Source: process/cairn/reviews/POLY-223/seam.md @ d5b42a58, ruling.md @ a320dc0e (§2–§4, §8, Addendum 1) and
// seceng-conditions.md @ f3fe7735 (SC1–SC14). Texts and codes below come from those files, never from a builder's output.
//
//   @poly/ledger   combineImportEntries(tx, entityId, { entryIds, description, lines }) -> ImportCombined   (packages/ledger/src/import-combine.ts)
//   @poly/posting  combineEntries(tx, entityId, body) -> ImportCombined                                    (packages/posting/src/combine.ts)
//   route          POST /api/v1/entities/{id}/journal-entries/combine
//   database       0058_combine_imported.sql: public.journal_entry_original, app.check_entry_original(), chain v2 and its guard.
import { expect } from 'vitest';
import * as ledger from '../../../packages/ledger/src/index.ts';
import * as posting from '../../../packages/posting/src/index.ts';
import { api, type Answer } from './web-api';
import { must } from './pg';
import { asUser, rowsOf, type Line, type Q, type User, type World } from './posting';
import { canonical, link, seed } from './chain-encoder';
import { storedEntry } from './chain';

export const MAX_COMBINE = 200;

// ------------------------------------------------------------------ exact texts (seam.md §5), each with its SQLSTATE
export const C = {
  R_ENTITY: (r: string) => ({ code: '23514', message: `journal entry ${r} is not an entry of this entity` }),
  R_NOT_IMPORT: (r: string) => ({ code: '23514', message: `journal entry ${r} is not an import entry and cannot combine entries` }),
  R_REVERSAL: (r: string) => ({ code: '23514', message: `journal entry ${r} is a reversal and cannot combine entries` }),
  R_REPLACES: (r: string) => ({ code: '23514', message: `journal entry ${r} replaces an entry and cannot combine entries` }),
  R_OLD: (r: string) => ({ code: '23514', message: `journal entry ${r} was not written in this transaction and cannot combine entries` }),
  R_CHAINED: (r: string) => ({ code: '42501', message: `journal entry ${r} is chained` }),
  O_ENTITY: (o: string) => ({ code: '23514', message: `journal entry ${o} is not an entry of this entity` }),
  O_NEW: (o: string) => ({ code: '23514', message: `journal entry ${o} was written in this transaction and cannot be combined` }),
  O_NOT_IMPORT: (o: string) => ({ code: '23514', message: `journal entry ${o} is not an import entry and cannot be combined` }),
  O_REVERSAL: (o: string) => ({ code: '23514', message: `journal entry ${o} is a reversal and cannot be combined` }),
  O_DATE: (o: string) => ({ code: '23514', message: `journal entry ${o} is not dated as the entry that combines it` }),
  O_UNREVERSED: (o: string) => ({ code: '23514', message: `journal entry ${o} is not reversed in this transaction` }),
  O_REPLACED: (o: string) => ({ code: '23514', message: `journal entry ${o} is replaced by another entry and cannot be combined` }),
  FEWER: (r: string) => ({ code: '23514', message: `journal entry ${r} combines fewer than two entries` }),
  RLS: { code: '42501', message: 'new row violates row-level security policy for table "journal_entry_original"' },
  VERSION: { code: '23514', message: 'journal chain rows are written at version 2' },
  MOVER_NOT_OF: (r: string) => ({ code: '42501', message: `a draft named is not a draft of an entry journal entry ${r} combines` }),
} as const;

// ------------------------------------------------------------------ body and result
export type CombineBody = { entryIds: string[]; description: string; lines: Line[] };
export type Ids = { entryId: string; journalNumber: string };
export type Combined = { reversals: Ids[]; entry: Ids; draftCount: number };
export const body = (entryIds: string[], lines: Line[] = [], description = 'Combined by qa'): CombineBody => ({ entryIds, description, lines });

const fnOf = <F>(mod: Record<string, unknown>, name: string, where: string): F => {
  const fn = mod[name];
  expect(typeof fn, `${where} exports ${name} (seam.md §1, §2)`).toBe('function');
  return fn as F;
};
/** @poly/ledger's combineImportEntries as `u` on entity `e` (the world's by default). */
export const combineLedger = (w: World, u: User, b: unknown, e: string = w.e): Promise<Combined> =>
  asUser(u, (_q, tx) => fnOf<(...a: unknown[]) => Promise<Combined>>(ledger as never, 'combineImportEntries', '@poly/ledger')(tx, e, b));
/** @poly/posting's combineEntries as `u` (the route's call). */
export const combinePosting = (w: World, u: User, b: unknown, e: string = w.e): Promise<Combined> =>
  asUser(u, (_q, tx) => fnOf<(...a: unknown[]) => Promise<Combined>>(posting as never, 'combineEntries', '@poly/posting')(tx, e, b));
export const combineRoute = (e: string, u: User | null, b: unknown): Promise<Answer> =>
  api('POST', `/api/v1/entities/${e}/journal-entries/combine`, { handle: u?.handle, body: b });

// ------------------------------------------------------------------ raw link writer (as poly_app in the caller's transaction)
export const linkRaw = (q: Q, e: string, r: string, o: string): Promise<unknown> =>
  q(`INSERT INTO public.journal_entry_original (entity_id, entry_id, original_id) VALUES ($1, $2, $3)`, [e, r, o]);

// ------------------------------------------------------------------ reads (superuser)
export const originalsOf = (db: string, r: string): string[] =>
  rowsOf(db, `SELECT original_id::text FROM public.journal_entry_original WHERE entry_id = '${r}' ORDER BY original_id`).map((x) => x[0]!);
export const algOf = (db: string, entry: string): number => Number(must(`SELECT alg_version FROM public.journal_chain WHERE entry_id = '${entry}'`, db).rows[0]?.[0] ?? NaN);
export const reversalsOf = (db: string, entry: string): string[] =>
  rowsOf(db, `SELECT id FROM public.journal_entry WHERE reverses_entry_id = '${entry}' ORDER BY id`).map((x) => x[0]!);
/** app.verify_chain as poly_worker: [verdict, journal number or null, entries]. */
export function verify(db: string, e: string): [string, number | null, number] {
  const r = must(`SET ROLE poly_worker; SELECT verdict, coalesce(journal_number::text, ''), entries FROM app.verify_chain('${e}')`, db).rows[0]!;
  return [r[0]!, r[1] === '' ? null : Number(r[1]), Number(r[2])];
}

/** The whole chain of `e` recomputed from the stored rows by the reference encoder, each row at its stored version with its stored link rows. */
export function recomputed(db: string, e: string): { number: number; stored: string; expected: string; alg: number }[] {
  const rows = rowsOf(db, `SELECT journal_number::text, entry_id::text, encode(entry_hash, 'hex'), alg_version::text FROM public.journal_chain WHERE entity_id = '${e}' ORDER BY public.journal_chain.journal_number`);
  let prev = seed(e);
  return rows.map(([n, id, stored, alg]) => {
    const { entry, lines } = storedEntry(db, id!);
    const originals = alg === '2' ? originalsOf(db, id!) : [];
    const h = link(prev, entry, lines, alg!, originals);
    prev = Buffer.from(stored!, 'hex');
    return { number: Number(n), stored: stored!, expected: h.toString('hex'), alg: Number(alg) };
  });
}
export const canonicalOf = (db: string, entryId: string, alg: '1' | '2'): string => {
  const { entry, lines } = storedEntry(db, entryId);
  return canonical(entry, lines, alg, alg === '2' ? originalsOf(db, entryId) : []).toString('hex');
};

// ------------------------------------------------------------------ raw combine writers (one statement per table, as the ledger writes)
/** R's header: import, replacing nothing, dated `date`. */
export const combinedHeaderRaw = async (q: Q, e: string, date: string, sourceRef: string | null = 'import'): Promise<string> =>
  (await q(`INSERT INTO public.journal_entry (entity_id, posting_date, description, source_ref) VALUES ($1, $2::date, 'qa combined', $3) RETURNING id`, [e, date, sourceRef]))[0].id as string;
/** R's lines: every original's bank lines in original order, then one balancing line on `offset`. */
export async function combinedLinesRaw(q: Q, w: World, originals: string[], R: string, offset = w.expenses): Promise<void> {
  let n = 0;
  let no = 0;
  for (const o of originals) {
    const bank = await q(`SELECT l.account_id, l.currency, l.native_amount::text AS native, l.base_amount::text AS base, l.fx_rate, l.memo
      FROM public.journal_line l JOIN public.ledger_account a ON a.id = l.account_id WHERE l.entry_id = $1 AND a.custodial_account_id IS NOT NULL ORDER BY l.line_no`, [o]);
    for (const l of bank) {
      await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount, fx_rate, memo) VALUES ($1, $2, $3, $4, $5, $6::numeric, $7::numeric, $8, $9)`,
        [R, w.e, ++no, l.account_id, l.currency, l.native, l.base, l.fx_rate, l.memo]);
      n += Math.round(Number(l.native) * 100);
    }
  }
  if (n !== 0) {
    const c = -n;
    const m = `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`;
    await q(`INSERT INTO public.journal_line (entry_id, entity_id, line_no, account_id, currency, native_amount, base_amount) VALUES ($1, $2, $3, $4, 'USD', $5::numeric, $5::numeric)`, [R, w.e, ++no, offset, m]);
  }
}
/** Every draft of `originals`, ordered by id. */
export const draftsOfRaw = async (q: Q, originals: string[]): Promise<string[]> =>
  (await q(`SELECT id FROM public.draft WHERE entry_id = ANY ($1::uuid[]) ORDER BY id`, [originals])).map((r: { id: string }) => r.id);
/** SELECT app.route_import_drafts(R, drafts). */
export const routeRaw = async (q: Q, R: string, drafts: string[]): Promise<number> =>
  Number((await q(`SELECT app.route_import_drafts($1::uuid, $2::uuid[]) AS n`, [R, drafts]))[0].n);
/** The whole combine in raw SQL as the caller: reverse each original, R with its lines, a link row each, the drafts routed. Returns R. */
export async function combineRaw(q: Q, w: World, originals: string[], date: string, reverse: (q: Q, e: string) => Promise<string>): Promise<string> {
  for (const o of originals) await reverse(q, o);
  const R = await combinedHeaderRaw(q, w.e, date);
  await combinedLinesRaw(q, w, originals, R);
  for (const o of originals) await linkRaw(q, w.e, R, o);
  await routeRaw(q, R, await draftsOfRaw(q, originals));
  return R;
}
