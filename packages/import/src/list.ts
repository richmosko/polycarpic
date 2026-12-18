// The connections page's one read (POLY-194 ruling §4). Three queries under the caller's session, none per connection: the connections,
// their accounts, and each one's last batch with its review count. It never selects a sealed column, created_xid, a grant or a request row,
// and the linker is only ever answered as "me or not" (computed in SQL; the user id is not returned).
import { sql, type Tx } from '@poly/db';
import type { Recipient } from '@poly/secrets';
import type { ProviderAccountType } from './adapter.ts';
import { LINKABLE_PROVIDERS, linkableProviders, providerHistoryDays } from './adapters.ts';
import { keyState, type KeyState } from './credential-key.ts';
import type { MappedAccount } from './link.ts';

export interface ConnectionBatch {
  status: string;
  startedAt: string;
  finishedAt: string | null;
  inserted: number;
  duplicate: number;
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
  accounts: MappedAccount[];
  running: boolean;
  lastBatch: ConnectionBatch | null;
  forReview: number;
}

/** POLY-204: an unlink still not finished this long after its request may be asked again (`canAskAgain`); the page's re-read window. */
export const ASK_AGAIN_AFTER_MS = 120_000;

type Row = Record<string, unknown>;
const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(v as string).toISOString());

/** What a provider id is called on the page: the registry's name, or the id for one no longer registered. */
const nameOf = (provider: string): string => LINKABLE_PROVIDERS.find((p) => p.id === provider)?.name ?? provider;

export async function listConnections(tx: Tx, entityId: string): Promise<ConnectionView[]> {
  const conns = (
    await tx.execute(sql`SELECT c.id, c.provider, c.source_type, c.link_health, c.state, c.created_at, c.unlinked_at,
        (c.linked_by_user_id = app.current_user_id()) AS linked_by_me,
        (c.state = 'linked' AND (app.has_role(c.entity_id, 'owner') OR (app.has_role(c.entity_id, 'manager') AND c.linked_by_user_id = app.current_user_id()))) AS can_unlink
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
    await tx.execute(sql`SELECT DISTINCT ON (b.connection_id) b.connection_id, b.status, b.started_at, b.finished_at, b.inserted, b.duplicate
      FROM public.import_batch b WHERE b.entity_id = ${entityId} ORDER BY b.connection_id, b.started_at DESC, b.id`)
  ).rows as Row[];
  const running = (
    await tx.execute(sql`SELECT DISTINCT b.connection_id FROM public.import_batch b WHERE b.entity_id = ${entityId} AND b.status = 'running'`)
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
  const runningSet = new Set(running.map((r) => r.connection_id as string));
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
      accounts: accountsBy.get(id) ?? [],
      running: runningSet.has(id),
      lastBatch: b
        ? { status: b.status as string, startedAt: iso(b.started_at), finishedAt: b.finished_at ? iso(b.finished_at) : null, inserted: Number(b.inserted), duplicate: Number(b.duplicate) }
        : null,
      forReview: reviewBy.get(id) ?? 0,
    };
  });
}

export interface ConnectionsPage {
  canLink: boolean;
  canMap: boolean;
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
  return { canLink: canMap, canMap, linkOn: state === 'ok', providers, connections: await listConnections(tx, entityId) };
}
