// The connections page's one read (POLY-194 ruling §4). Three queries under the caller's session, none per connection: the connections,
// their accounts, and each one's last batch with its review count. It never selects a sealed column, created_xid, a grant or who made a
// request (POLY-204 G5: only a request's kind and time), and the linker is only ever answered as "me or not" (computed in SQL; the user id is not returned).
import { sql, type Tx } from '@poly/db';
import type { Recipient } from '@poly/secrets';
import type { ProviderAccountType } from './adapter.ts';
import { LINKABLE_PROVIDERS, linkableProviders, providerHistoryDays, providerSyncAllowance, type SyncAllowance } from './adapters.ts';
import { keyState, type KeyState } from './credential-key.ts';
import type { MappedAccount } from './link.ts';
import { canChangeImportSchedule, readImportSchedule, SYNC_RESERVE_PER_DAY, type ImportScheduleView } from './schedule.ts';

export interface ConnectionBatch {
  status: string;
  startedAt: string;
  finishedAt: string | null;
  inserted: number;
  duplicate: number;
  /** POLY-196 §3: why the batch failed; null unless it did. */
  failureCode: string | null;
  /** POLY-196 §3: the rows the writer refused, for a row refusal; else null. */
  failureRows: number | null;
}

export interface ConnectionView {
  id: string;
  provider: string;
  providerName: string;
  sourceType: string;
  linkHealth: string;
  /** POLY-253: the history depth the provider declares, in days; null when none. */
  historyDays: number | null;
  state: string;
  linkedAt: string;
  unlinkedAt: string | null;
  linkedByMe: boolean;
  canUnlink: boolean;
  /** POLY-204: a manager or owner, the connection linked and healthy. The definer decides regardless. */
  canSync: boolean;
  /** The time of a Sync now no batch has answered yet; null when none is pending or the connection is not linked. */
  syncRequestedAt: string | null;
  /** When the provider's allowance frees again (the definer's retry_at rule); null when a run is allowed now. Display only. */
  syncFreeAt: string | null;
  /** An unlink still unfinished ASK_AGAIN_AFTER_MS after its request, and the caller may unlink: the page offers to ask again. */
  canAskAgain: boolean;
  accounts: MappedAccount[];
  lastBatch: ConnectionBatch | null;
  /** POLY-221 C2: the newest finished_at of a `done` batch on the connection, ISO UTC; null when it has none. When its data was last good. */
  lastSyncedAt: string | null;
  forReview: number;
}

/** POLY-204: an unlink still not finished this long after its request may be asked again (`canAskAgain`); the page's re-read window. */
export const ASK_AGAIN_AFTER_MS = 120_000;

type Row = Record<string, unknown>;
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(v as string).toISOString());

/** What a provider id is called on the page: the registry's name, or the id for one no longer registered. */
const nameOf = (provider: string): string => LINKABLE_PROVIDERS.find((p) => p.id === provider)?.name ?? provider;

/**
 * When Sync now's share frees again (the definer's retry_at rule, SC5): the later of the last run plus the minimum gap and the
 * (perDay - SYNC_RESERVE_PER_DAY)-th latest run plus 24 hours; null when a run is allowed at `now`, or when the provider leaves Sync now no
 * share (no registered provider does; the pin test holds perDay above the reserve). `recent` is the connection's runs of the last 24 hours,
 * latest first (older runs never bound either term).
 */
export function syncFreeAt(recent: readonly Date[], allowance: SyncAllowance, now: number): string | null {
  const share = allowance.perDay - SYNC_RESERVE_PER_DAY;
  if (share < 1) return null;
  const last = recent[0];
  const nth = recent[share - 1];
  const terms = [last ? last.getTime() + allowance.minGapSeconds * 1000 : null, nth ? nth.getTime() + 86_400_000 : null].filter((t): t is number => t !== null);
  if (terms.length === 0) return null;
  const free = Math.max(...terms);
  return free > now ? new Date(free).toISOString() : null;
}

export async function listConnections(tx: Tx, entityId: string): Promise<ConnectionView[]> {
  const conns = (
    await tx.execute(sql`SELECT c.id, c.provider, c.source_type, c.link_health, c.state, c.created_at, c.unlinked_at,
        (c.linked_by_user_id = app.current_user_id()) AS linked_by_me,
        (c.state = 'linked' AND (app.has_role(c.entity_id, 'owner') OR (app.has_role(c.entity_id, 'manager') AND c.linked_by_user_id = app.current_user_id()))) AS can_unlink,
        (c.state = 'linked' AND c.link_health = 'ok' AND app.has_role(c.entity_id, 'manager')) AS can_sync,
        (c.state = 'unlinking' AND (app.has_role(c.entity_id, 'owner') OR (app.has_role(c.entity_id, 'manager') AND c.linked_by_user_id = app.current_user_id()))
          AND EXISTS (SELECT 1 FROM app.connection_request r WHERE r.connection_id = c.id AND r.entity_id = c.entity_id AND r.kind = 'revoke' AND r.done_at IS NULL
                      AND r.requested_at <= now() - make_interval(secs => ${ASK_AGAIN_AFTER_MS / 1000}))) AS can_ask_again,
        (SELECT r.requested_at FROM app.connection_request r WHERE r.connection_id = c.id AND r.entity_id = c.entity_id AND r.kind = 'sync' AND r.done_at IS NULL
           AND c.state = 'linked'
           AND NOT EXISTS (SELECT 1 FROM public.import_batch b WHERE b.connection_id = c.id AND b.entity_id = c.entity_id AND b.started_at >= r.requested_at)) AS sync_requested_at
      FROM public.provider_connection c WHERE c.entity_id = ${entityId} ORDER BY c.created_at DESC, c.id`)
  ).rows as Row[];
  if (conns.length === 0) return [];

  const accts = (
    await tx.execute(sql`SELECT a.connection_id, a.id, a.name, a.number_mask, a.tracked, a.custodial_account_id,
        a.account_type, a.institution_name, a.first_import_from::text AS first_import_from
      FROM public.provider_account a WHERE a.entity_id = ${entityId} ORDER BY a.provider_account_ref`)
  ).rows as Row[];

  // POLY-220: the latest raw row of each provider account, any status (the end text of #change-untrack and #unlink-confirm).
  const lastRows = (
    await tx.execute(sql`SELECT r.provider_account_id, max(r.posted_date)::text AS last_row FROM public.raw_transaction r
      WHERE r.entity_id = ${entityId} GROUP BY r.provider_account_id`)
  ).rows as Row[];
  const lastRowBy = new Map(lastRows.map((r) => [r.provider_account_id as string, r.last_row as string]));

  const batches = (
    await tx.execute(sql`SELECT DISTINCT ON (b.connection_id) b.connection_id, b.status, b.started_at, b.finished_at, b.inserted, b.duplicate, b.failure_code, b.failure_rows
      FROM public.import_batch b WHERE b.entity_id = ${entityId} ORDER BY b.connection_id, b.started_at DESC, b.id`)
  ).rows as Row[];
  // POLY-221 C2: each connection's last finished sync, the dashboard's lastFed rule.
  const done = (
    await tx.execute(sql`SELECT b.connection_id, max(b.finished_at) AS finished_at
      FROM public.import_batch b WHERE b.entity_id = ${entityId} AND b.status = 'done' AND b.connection_id IS NOT NULL GROUP BY b.connection_id`)
  ).rows as Row[];
  const doneBy = new Map(done.map((r) => [r.connection_id as string, r.finished_at]));
  // POLY-204 R3: each connection's latest runs, enough for its provider's allowance (the display copy of the definer's retry_at rule).
  const recent = (
    await tx.execute(sql`SELECT b.connection_id, b.started_at, row_number() OVER (PARTITION BY b.connection_id ORDER BY b.started_at DESC) AS n
      FROM public.import_batch b WHERE b.entity_id = ${entityId} AND b.started_at > now() - interval '24 hours'`)
  ).rows as Row[];
  const review = (
    await tx.execute(sql`SELECT r.connection_id, count(*)::int AS n FROM public.raw_transaction r
      WHERE r.entity_id = ${entityId} AND r.status = 'unposted' GROUP BY r.connection_id`)
  ).rows as Row[];

  const accountsBy = new Map<string, MappedAccount[]>();
  for (const a of accts) {
    const list = accountsBy.get(a.connection_id as string) ?? [];
    list.push({
      id: a.id as string,
      name: a.name as string,
      numberMask: (a.number_mask as string | null) ?? null,
      tracked: a.tracked as boolean,
      custodialAccountId: (a.custodial_account_id as string | null) ?? null,
      accountType: (a.account_type as ProviderAccountType | null) ?? null,
      institutionName: (a.institution_name as string | null) ?? null,
      historyFrom: (a.first_import_from as string | null) ?? null,
      lastRow: lastRowBy.get(a.id as string) ?? null,
    });
    accountsBy.set(a.connection_id as string, list);
  }
  const batchBy = new Map(batches.map((b) => [b.connection_id as string, b]));
  const recentBy = new Map<string, Date[]>();
  for (const r of recent) {
    const list = recentBy.get(r.connection_id as string) ?? [];
    list[Number(r.n) - 1] = r.started_at instanceof Date ? r.started_at : new Date(r.started_at as string);
    recentBy.set(r.connection_id as string, list);
  }
  const now = Date.now();
  const reviewBy = new Map(review.map((r) => [r.connection_id as string, r.n as number]));

  return conns.map((c): ConnectionView => {
    const id = c.id as string;
    const b = batchBy.get(id);
    return {
      id,
      provider: c.provider as string,
      providerName: nameOf(c.provider as string),
      sourceType: c.source_type as string,
      linkHealth: c.link_health as string,
      historyDays: providerHistoryDays(c.provider as string),
      state: c.state as string,
      linkedAt: iso(c.created_at),
      unlinkedAt: c.unlinked_at ? iso(c.unlinked_at) : null,
      linkedByMe: c.linked_by_me === true,
      canUnlink: c.can_unlink === true,
      canSync: c.can_sync === true,
      syncRequestedAt: c.sync_requested_at ? iso(c.sync_requested_at) : null,
      syncFreeAt: c.state === 'linked' ? syncFreeAt(recentBy.get(id) ?? [], providerSyncAllowance(c.provider as string), now) : null,
      canAskAgain: c.can_ask_again === true,
      accounts: accountsBy.get(id) ?? [],
      lastBatch: b
        ? { status: b.status as string, startedAt: iso(b.started_at), finishedAt: b.finished_at ? iso(b.finished_at) : null, inserted: Number(b.inserted), duplicate: Number(b.duplicate), failureCode: (b.failure_code as string | null) ?? null, failureRows: b.failure_rows === null || b.failure_rows === undefined ? null : Number(b.failure_rows) }
        : null,
      lastSyncedAt: doneBy.get(id) ? iso(doneBy.get(id)) : null,
      forReview: reviewBy.get(id) ?? 0,
    };
  });
}

export interface ConnectionsPage {
  canLink: boolean;
  canMap: boolean;
  /** POLY-204: a manager or owner may choose the entity's import schedule; every member reads it (D11). */
  canSchedule: boolean;
  importSchedule: ImportScheduleView | null;
  /** Whether linking is on for this box: the web key is set and is the worker's published, unretired key. One bit; never why. */
  linkOn: boolean;
  providers: ReturnType<typeof linkableProviders>;
  connections: ConnectionView[];
}

/** The page's whole answer, or null when the caller holds no standing on the entity (a non-member, a locked seat, an unknown id). */
export async function connectionsPage(
  tx: Tx,
  entityId: string,
  appEnv: string,
  recipient: Recipient | null,
  onKeyState?: (state: KeyState) => void,
): Promise<ConnectionsPage | null> {
  const standing = (await tx.execute(sql`SELECT app.has_role(${entityId}, 'viewer') AS viewer, app.has_role(${entityId}, 'manager') AS manager`)).rows[0] as Row | undefined;
  if (standing?.viewer !== true) return null;
  const providers = linkableProviders(appEnv);
  const canMap = standing.manager === true;
  const state = recipient === null ? null : await keyState(tx, recipient);
  if (state !== null) onKeyState?.(state);
  const importSchedule = await readImportSchedule(tx, entityId);
  const canSchedule = canMap && (await canChangeImportSchedule(tx, entityId));
  return { canLink: canMap, canMap, canSchedule, importSchedule, linkOn: state === 'ok', providers, connections: await listConnections(tx, entityId) };
}
