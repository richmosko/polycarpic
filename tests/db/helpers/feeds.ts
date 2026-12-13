// POLY-220 test seam (qa, first commit). Source: process/cairn/reviews/POLY-220/ruling.md @ 130e9662 (§3, §4, §5) and seceng-conditions.md @ b5174fbf.
// Builders build to the NAMES, SHAPES and TEXTS below and to the ruling; they design no seam of their own. Texts are copied from the ruling,
// never from a builder's output; a wording gap goes to architect-220.
//
// What the build must export (ruling §4):
//   @poly/ledger   mapProviderAccount(tx, entityId, providerAccountId, {custodialAccountId: string | null, feedStart?: string}) -> void
//                  moveFeedStart(tx, entityId, custodialId, {date, reason}) -> {feedStart}
//                  feedPreview(tx, entityId, custodialId, date) -> FeedPreview
//                  heldRows(tx, entityId, custodialId, {before?}) -> HeldRow[]  (at most 25, newest first)
//                  LedgerInputError.code gains hand_entry_after | feed_open | feed_overlap | import_posted | future_date | link_unavailable | in_feed_range
//   routes         PATCH …/provider-accounts/{pa}  body {custodialAccountId, feedStart?} (strict)
//                  POST …/custodial-accounts/{ca}/feed-start {date, reason}; GET …/feed-start?date=; GET …/held?before=
//   database       migration 0055: public.custodial_feed_range, view custodial_feed_current, app.feed_start_at, the guard, five definers.
// Fixtures: every feed is opened through app.map_provider_account (the route or the definer), never by a superuser raw row (ruling §8).
// A range the product cannot reach (a corrupt or backfill-shaped one) is planted ONLY by plantRange: a superuser transaction that runs
// SET LOCAL ROLE poly_journal, because the guard admits no other writer (SC2). Logged in qa-fixture-changes.md.
import { expect } from 'vitest';
import { api, signedIn, type Answer } from './web-api';
import { must } from './sql';
import { seedGrant } from './job';
import { custodialOf, one, providerAccountOf, rowsOf, world, type User, type World } from './posting';

// ------------------------------------------------------------------ DTOs (ruling §4)
export type FeedProvider = { name: string; mask: string | null; institution: string | null; unlinkedAt: string | null };
export type FeedRange = { id: string; start: string; end: string | null; provider: FeedProvider | null };
export type FeedMove = { from: string; to: string; by: string; at: string; reason: string };
/** The card read's feed part (ruling §4 "Card read"). `held.count` is visible to every member. */
export type FeedCard = {
  ranges: FeedRange[];
  latestHand: { date: string; journalNumber: string } | null;
  handCount: number;
  firstPostedImport: string | null;
  held: { count: number };
  moves: FeedMove[];
  canMove: boolean;
};
export type HeldRow = { rawTransactionId: string; date: string; payee: string; amount: string };
export type FeedPreview = { offered: HeldRow[]; stopped: HeldRow[] };
export type FeedRangeRow = {
  id: string; feedId: string; supersedesId: string | null; kind: 'backfilled' | 'started' | 'moved' | 'ended';
  startsOn: string; endsOn: string | null; movedFrom: string | null; providerAccountId: string | null; reason: string | null; actorUserId: string | null;
};
/** entryAccounts' locked-account row (ruling §4 "Reads"): takes 'yes' and the ranges. */
export type EntryAccountFeed = { takes: 'yes'; feedRanges: { start: string; end: string | null }[] };

// ------------------------------------------------------------------ exact texts (ruling §1, §3.4, §3.5, §3.6; SQLSTATE in the second field)
export const T220 = {
  /** §3.4 guard. */
  GUARD_UPDATE: ['42501', 'feed ranges are append-only'],
  GUARD_WRITER: ['42501', 'feed ranges are written by their definers'],
  NO_SEQ: (entity: string) => ['XX000', `entity ${entity} has no write sequence`],
  VERSION: (custodial: string) => ['23514', `custodial account ${custodial} feed version is not valid`],
  OVERLAP: (custodial: string) => ['23514', `custodial account ${custodial} feed ranges overlap`],
  /** §3.5 refusals. */
  HAND_AFTER: (custodial: string, date: string) => ['23514', `custodial account ${custodial} has an entry by hand dated on or after ${date}`],
  FEED_OPEN: (custodial: string) => ['23514', `custodial account ${custodial} already has an open feed`],
  FEED_OVERLAP: (custodial: string) => ['23514', `custodial account ${custodial} feed start reaches into an earlier feed`],
  IMPORT_POSTED: (custodial: string, date: string) => ['23514', `custodial account ${custodial} has an import or adjustment dated before ${date}`],
  BAD_REASON: ['22023', 'feed move reason is not valid'],
  START_REQUIRED: ['22023', 'feed start is required'],
  FUTURE: (date: string) => ['23514', `feed start ${date} is after today`],
  NOT_LINKED: (pa: string) => ['23514', `provider account ${pa} is not on a linked connection`],
  STEP_UP: ['42501', 'step_up_required'],
  NOT_FOUND: ['P0001', 'not_found'],
  /** §3.6 and §3.5 H4. */
  LINE_COVERED: (account: string) => ['23514', `journal line posts to account ${account} on a day its feed covers`],
  IMPORT_HELD: (raw: string) => ['23514', `raw transaction ${raw} is dated on a day its account keeps by hand`],
  BACKFILL: (n: number) => `POLY-220: backfill check ${n} failed`,
} as const;
/** Database objects 0055 adds (ruling §3.9), for the catalog pins. */
export const FEED_TABLE = 'public.custodial_feed_range';
export const FEED_VIEW = 'public.custodial_feed_current';
export const FEED_FN = 'app.feed_start_at(uuid,uuid,date)';
export const FEED_GUARD = 'app.guard_feed_range()';
export const FEED_DEFINERS = ['app.map_provider_account(uuid,uuid,uuid,date)', 'app.move_feed_start(uuid,uuid,date,text)', 'app.end_connection_feeds()', 'app.check_import_feed()', 'app.audit_feed_range()'] as const;
export const FEED_TRIGGERS = [
  'public.custodial_feed_range:custodial_feed_range_10_guard', 'public.custodial_feed_range:custodial_feed_range_50_audit', 'public.custodial_feed_range:custodial_feed_range_91_no_truncate',
  'public.custodial_feed_range:custodial_feed_range_95_write_seq_ins', 'public.custodial_feed_range:custodial_feed_range_95_write_seq_upd', 'public.custodial_feed_range:custodial_feed_range_95_write_seq_del',
  'public.provider_connection:provider_connection_46_feed_end', 'public.journal_entry:journal_entry_48_import_feed', 'public.draft:draft_48_import_feed',
] as const;

// ------------------------------------------------------------------ route answers (ruling §5): status and body, compared whole
export const R220 = {
  notFound: { status: 404, body: { code: 'not_found' } },
  forbidden: { status: 403, body: { code: 'forbidden' } },
  stepUp: { status: 403, body: { code: 'step_up_required' } },
  invalid: { status: 400, body: { code: 'invalid' } },
  feedOpen: { status: 409, body: { code: 'feed_open' } },
  feedOverlap: { status: 409, body: { code: 'feed_overlap' } },
  linkUnavailable: { status: 409, body: { code: 'link_unavailable' } },
  futureDate: { status: 422, body: { code: 'future_date' } },
  handAfter: (date: string, journalNumber: string) => ({ status: 409, body: { code: 'hand_entry_after', date, journalNumber } }),
  importPosted: (date: string) => ({ status: 409, body: { code: 'import_posted', date } }),
  inFeedRange: (feedStart: string) => ({ status: 409, body: { code: 'in_feed_range', feedStart } }),
  inHandRangeStart: (feedStart: string) => ({ status: 409, body: { code: 'in_hand_range', feedStart } }),
  inHandRangeEnd: (feedEnd: string) => ({ status: 409, body: { code: 'in_hand_range', feedEnd } }),
  /** Single-draft post only; the bulk route puts the row in its result instead (see BULK_HELD). */
  notAdjustable: { status: 422, body: { code: 'not_adjustable' } },
} as const;
/** post-selected's refused row (ruling §5). */
export const BULK_HELD = { status: 'needs_review', gate: 'G3', code: 'in_hand_range' } as const;
/** The exact key set of the audit payload (SC9): no reason, no amounts. */
export const AUDIT_KEYS = ['custodial_account_id', 'from', 'range_id', 'to'] as const;
export const AUDIT_KINDS = ['custodial_feed.started', 'custodial_feed.moved', 'custodial_feed.ended'] as const;

// ------------------------------------------------------------------ routes
const ent = (w: World) => `/api/v1/entities/${w.e}`;
export const mapRoute = (w: World, handle: string | undefined, pa: string, body: unknown): Promise<Answer> =>
  api('PATCH', `${ent(w)}/provider-accounts/${pa}`, { handle, body });
export const moveRoute = (w: World, handle: string | undefined, custodial: string, body: unknown): Promise<Answer> =>
  api('POST', `${ent(w)}/custodial-accounts/${custodial}/feed-start`, { handle, body });
export const previewRoute = (w: World, handle: string | undefined, custodial: string, date: string): Promise<Answer> =>
  api('GET', `${ent(w)}/custodial-accounts/${custodial}/feed-start?date=${encodeURIComponent(date)}`, { handle });
export const heldRoute = (w: World, handle: string | undefined, custodial: string, before?: string): Promise<Answer> =>
  api('GET', `${ent(w)}/custodial-accounts/${custodial}/held${before ? `?before=${encodeURIComponent(before)}` : ''}`, { handle });
/** Map a provider account through the product route and fail the test on anything but 200. `handle` must carry a fresh step-up (a signedIn user's does). */
export async function mapped(w: World, u: User, pa: string, custodial: string, feedStart: string): Promise<void> {
  const r = await mapRoute(w, u.handle, pa, { custodialAccountId: custodial, feedStart });
  expect(r.status, r.text).toBe(200);
}
export async function unmapped(w: World, u: User, pa: string): Promise<void> {
  const r = await mapRoute(w, u.handle, pa, { custodialAccountId: null });
  expect(r.status, r.text).toBe(200);
}

// ------------------------------------------------------------------ reads (superuser)
const ROW_COLS = `id, feed_id, supersedes_id, kind, starts_on::text, ends_on::text, provider_account_id, reason, actor_user_id, moved_from::text`;
const toRow = (r: string[]): FeedRangeRow => ({
  id: r[0]!, feedId: r[1]!, supersedesId: r[2] || null, kind: r[3] as FeedRangeRow['kind'], startsOn: r[4]!, endsOn: r[5] || null,
  providerAccountId: r[6] || null, reason: r[7] || null, actorUserId: r[8] || null, movedFrom: r[9] || null,
});
/** Every version of a custodial account's ranges, oldest first. */
export const versionsOf = (db: string, custodial: string): FeedRangeRow[] =>
  rowsOf(db, `SELECT ${ROW_COLS} FROM public.custodial_feed_range WHERE custodial_account_id = '${custodial}' ORDER BY created_at, starts_on, id`).map(toRow);
/** The current ranges (the view), by start. */
export const currentOf = (db: string, custodial: string): FeedRangeRow[] =>
  rowsOf(db, `SELECT ${ROW_COLS} FROM public.custodial_feed_current WHERE custodial_account_id = '${custodial}' ORDER BY starts_on`).map(toRow);
/** [start, end|null] pairs of the current ranges: the form most cases compare. */
export const spansOf = (db: string, custodial: string): [string, string | null][] => currentOf(db, custodial).map((r) => [r.startsOn, r.endsOn]);
/** A hash of every version of the entity's ranges: T7's "left unchanged" compares this and the row count. */
export const rangeHash = (db: string, e: string): { n: number; hash: string } => {
  const r = rowsOf(db, `SELECT count(*)::text, COALESCE(md5(string_agg(row_to_json(t)::text, '|' ORDER BY t.id)), '') FROM public.custodial_feed_range t WHERE entity_id = '${e}'`)[0]!;
  return { n: Number(r[0]), hash: r[1]! };
};
/** The database's own answer to F1 for one day (the one reader). */
export const coveredBy = (db: string, e: string, custodial: string, day: string): string | null =>
  rowsOf(db, `SELECT app.feed_start_at('${e}', '${custodial}', DATE '${day}')::text`)[0]![0] || null;
export const feedAudits = (db: string, e: string): { kind: string; payload: Record<string, unknown>; actor: string | null }[] =>
  rowsOf(db, `SELECT kind, payload::text, actor_user_id FROM public.audit_event WHERE entity_id = '${e}' AND kind LIKE 'custodial_feed.%' ORDER BY created_at, id`).map((r) => ({ kind: r[0]!, payload: JSON.parse(r[1]!), actor: r[2] || null }));
export const writeSeq = (db: string, e: string): string => one(db, `SELECT seq::text FROM app.entity_write_seq WHERE entity_id = '${e}'`);

// ------------------------------------------------------------------ plants: the only way to write a range outside a definer
export type Plant = {
  custodial: string; kind?: FeedRangeRow['kind']; start: string; end?: string | null;
  /** `feedId` and `supersedes` default to the row's own id and NULL (a first version). */
  supersedes?: string; feedId?: string; provider?: { connection: string; providerAccount: string }; reason?: string; actor?: string | null;
  /** Addendum 1: a moved version carries the start it replaced. Default: the superseded row's starts_on for kind moved, else NULL; pass null or a date to plant a wrong one. */
  movedFrom?: string | null;
};
/**
 * One superuser transaction that runs SET LOCAL ROLE poly_journal and inserts one version (the guard admits no other writer, SC2). Returns the new id.
 * Throws the database's error (message includes the SQLSTATE text) when the guard refuses; use `plantError` to read it.
 */
export function plantRange(db: string, w: World, p: Plant): string {
  const kind = p.kind ?? 'started';
  const actor = p.actor === undefined ? (kind === 'backfilled' ? null : w.owner.id) : p.actor;
  const q = (v: string | null | undefined) => (v == null ? 'NULL' : `'${v.replace(/'/g, "''")}'`);
  const moved = p.movedFrom !== undefined ? (p.movedFrom === null ? 'NULL' : `DATE '${p.movedFrom}'`) : kind === 'moved' && p.supersedes ? `(SELECT starts_on FROM public.custodial_feed_range WHERE id = '${p.supersedes}')` : 'NULL';
  return one(
    db,
    `WITH n AS (SELECT gen_random_uuid() AS id) INSERT INTO public.custodial_feed_range
       (id, entity_id, custodial_account_id, feed_id, supersedes_id, kind, starts_on, ends_on, connection_id, provider_account_id, reason, actor_user_id, moved_from)
     SELECT n.id, '${w.e}', '${p.custodial}', COALESCE(${q(p.feedId)}::uuid, n.id), ${q(p.supersedes)}::uuid, '${kind}', DATE '${p.start}', ${p.end ? `DATE '${p.end}'` : 'NULL'},
       ${q(p.provider?.connection)}::uuid, ${q(p.provider?.providerAccount)}::uuid, ${q(p.reason)}, ${q(actor)}::uuid, ${moved} FROM n RETURNING id`.replace(/^/, `SET LOCAL ROLE poly_journal; `),
  );
}
/** The (code, message) of the database's refusal of a plant, or null if it was admitted (and so is now a row). */
export function plantError(db: string, w: World, p: Plant): { code: string; message: string } | null {
  try {
    plantRange(db, w, p);
    return null;
  } catch (e: any) {
    const m = String(e?.message ?? e);
    return refusal(e);
  }
}
/** The sql worker's error is `psql failed: <SQLSTATE> <message>`; split it. */
export function refusal(e: unknown): { code: string; message: string } {
  const m = String((e as any)?.message ?? e).replace(/^psql failed: /, '');
  const [code = '', ...rest] = m.split(' ');
  return { code, message: rest.join(' ').split('\n--sql--')[0]! };
}
/** Run superuser SQL and return its refusal (code, message); fails the test if it was admitted. */
export function refused(db: string, sql: string): { code: string; message: string } {
  try {
    must(sql, db);
  } catch (e) {
    return refusal(e);
  }
  throw new Error('expected a refusal, but the statement was admitted');
}

// ------------------------------------------------------------------ account fixtures (ruling §8: a feed is opened through the map, never by a raw row)
export type Fed = { custodial: string; account: string; pa: string };
let seq = 0;
/** A fresh checking custodial account with its locked cash account and ONE UNMAPPED provider account on the world's (linked) connection. Opens nothing. */
export async function unfed(w: World, tag = `f${++seq}`): Promise<Fed> {
  const c = await custodialOf(w.db, w.e, w.owner.handle, 'checking', `Bank ${tag}`);
  return { custodial: c.custodial, account: c.account!, pa: providerAccountOf(w.db, w.e, w.connection, null, `pa-${tag}-${c.custodial.slice(0, 8)}`) };
}
/** An unfed account, then its feed opened at `start` through the product route as the world's manager (a fresh step-up). */
export async function fedFrom(w: World, start: string, tag?: string): Promise<Fed> {
  const f = await unfed(w, tag);
  await mapped(w, nextManager(w), f.pa, f.custodial, start);
  return f;
}
// The `map` route is limited to 10 a minute per account: a pool of managers per world spreads a file's calls (as manual-entry-routes.test.ts does for `entry`).
const pools = new Map<string, { users: User[]; turn: number }>();
export function nextManager(w: World): User {
  let p = pools.get(w.e);
  if (!p) {
    p = { users: Array.from({ length: 12 }, () => { const u = signedIn(w.db); must(`INSERT INTO public.membership (entity_id, user_id, role) VALUES ('${w.e}', '${u.id}', 'manager')`, w.db); return u; }), turn: 0 };
    pools.set(w.e, p);
  }
  return p.users[p.turn++ % p.users.length]!;
}
/** A second provider account mapped (by superuser) to the same custodial: the only way to a two-provider account, since the map refuses to join an open range. */
export function joinProvider(w: World, f: Fed, tag: string): string {
  const pa = providerAccountOf(w.db, w.e, w.connection, null, `pa-${tag}-${f.custodial.slice(0, 8)}`);
  must(`UPDATE public.provider_account SET custodial_account_id = '${f.custodial}', tracked = true WHERE id = '${pa}'`, w.db);
  return pa;
}
/** A provider account on a NEW connection of the given state (the state is set after the insert, as the product's own unlink does). */
export function connectionIn(w: World, state: 'linked' | 'unlinking' | 'unlinked'): string {
  const c = one(w.db, `INSERT INTO public.provider_connection (entity_id, provider, source_type, linked_by_user_id) VALUES ('${w.e}', 'fake', 'aggregator', '${w.owner.id}') RETURNING id`);
  seedGrant(w.db, w.e, c); // app.unlink_connection revokes the grant's jobs; without a grant row it raises 'job grant missing'
  if (state !== 'linked') must(`UPDATE public.provider_connection SET state = 'unlinking' WHERE id = '${c}'`, w.db);
  if (state === 'unlinked') must(`UPDATE public.provider_connection SET state = 'unlinked', unlinked_at = now() WHERE id = '${c}'`, w.db);
  return c;
}
export const paOn = (w: World, connection: string, custodial: string | null, tag: string): string => providerAccountOf(w.db, w.e, connection, custodial, `pa-${tag}-${Math.random().toString(36).slice(2, 6)}`);
export const trackedOf = (db: string, pa: string): boolean => one(db, `SELECT tracked FROM public.provider_account WHERE id = '${pa}'`) === 't';
export const mappedTo = (db: string, pa: string): string | null => one(db, `SELECT COALESCE(custodial_account_id::text, '') FROM public.provider_account WHERE id = '${pa}'`) || null;

/** A world whose checking account is fed from 2000-01-01 (a backfilled range, as 0055 gave every account with bank rows): the tests that post imports to it need a covered day. Hand-entry tests keep the plain `world`. */
export async function fedWorld(db: string): Promise<World> {
  const w = await world(db);
  plantRange(db, w, { custodial: w.custodial, kind: 'backfilled', start: '2000-01-01', actor: null });
  return w;
}

/** A world whose checking account is mapped through the product route (app.map_provider_account, start 2000-01-01), not by a planted range: the tests about imports or adjustments on a mapped account. The base world inserts the mapping directly, so it is cleared first. */
export async function mappedWorld(db: string): Promise<World> {
  const w = await world(db);
  must(`UPDATE public.provider_account SET custodial_account_id = NULL WHERE id = '${w.providerAccount}'`, db);
  await mapped(w, w.owner, w.providerAccount, w.custodial, '2000-01-01');
  return w;
}
