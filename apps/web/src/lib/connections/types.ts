// POLY-194 ruling §4: what the Connections page reads from GET /api/v1/entities/{id}/connections. The page also runs in the browser, where zod is not
// in the bundle, so the reply is checked by hand: every key the page draws is checked by type, and nothing else is copied across.

import type { FeedTarget } from './feed-start';

export type MappedAccount = { id: string; name: string; numberMask: string | null; tracked: boolean; custodialAccountId: string | null; /** The date of the latest raw row, any status: where an ended feed would end (POLY-220 §4). */ lastRow?: string | null;
  /** POLY-253: the custodial type the provider sent (untrusted: kept only when it is an offered key), and the institution name it sent. */
  accountType?: string | null;
  institutionName?: string | null;
  /** POLY-253: the feed start while the first import of its feed has not finished; null once it has. */
  historyFrom?: string | null;
};
export type Batch = { status: 'running' | 'done' | 'failed'; startedAt: string; finishedAt: string | null; inserted: number; duplicate: number };
export type Connection = {
  id: string;
  provider: string;
  providerName: string;
  sourceType: string;
  linkHealth: string;
  state: 'linked' | 'unlinking' | 'unlinked';
  linkedAt: string;
  unlinkedAt: string | null;
  linkedByMe: boolean;
  canUnlink: boolean;
  accounts: MappedAccount[];
  running: boolean;
  lastBatch: Batch | null;
  forReview: number;
  /** POLY-253: how far back the provider goes, in days; null when it declares none. */
  historyDays: number | null;
};
export type Provider = { id: string; name: string; description?: string; group?: string; historyDays?: number | null };
export type ConnectionsView = { canLink: boolean; canMap: boolean; linkOn: boolean; providers: Provider[]; connections: Connection[] };

/** A custodial account the mapping selects offer: the page's own list, never a typed one. */
export type Target = { id: string; name: string; mask: string | null; feed?: FeedTarget };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): v is string => typeof v === 'string';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const bool = (v: unknown): v is boolean => typeof v === 'boolean';
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A declared depth: a whole number of days, else none. */
export const depthOf = (v: unknown): number | null => (num(v) && Number.isInteger(v) && v > 0 && v <= 36_600 ? v : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function account(v: unknown): MappedAccount | null {
  const o = obj(v);
  if (!o || !str(o.id) || !UUID.test(o.id) || !str(o.name) || !strOrNull(o.numberMask) || !bool(o.tracked) || !strOrNull(o.custodialAccountId)) return null;
  return {
    id: o.id,
    name: o.name,
    numberMask: o.numberMask,
    tracked: o.tracked,
    custodialAccountId: o.custodialAccountId,
    ...(str(o.lastRow) || o.lastRow === null ? { lastRow: o.lastRow } : {}),
    ...(strOrNull(o.accountType) ? { accountType: o.accountType } : {}),
    ...(strOrNull(o.institutionName) ? { institutionName: o.institutionName } : {}),
    ...(o.historyFrom === null || (str(o.historyFrom) && DAY.test(o.historyFrom)) ? { historyFrom: o.historyFrom } : {}),
  };
}
/** The link answer's accounts: every drawn key type-checked, or null when any account is not the shape (the dialog then shows its error). */
export function parseAccounts(data: unknown): MappedAccount[] | null {
  if (!Array.isArray(data)) return null;
  const accounts = data.map(account);
  return accounts.includes(null) ? null : (accounts as MappedAccount[]);
}
function batch(v: unknown): Batch | null | undefined {
  if (v === null) return null;
  const o = obj(v);
  if (!o || (o.status !== 'running' && o.status !== 'done' && o.status !== 'failed') || !str(o.startedAt) || !strOrNull(o.finishedAt) || !num(o.inserted) || !num(o.duplicate)) return undefined;
  return { status: o.status, startedAt: o.startedAt, finishedAt: o.finishedAt, inserted: o.inserted, duplicate: o.duplicate };
}
function connection(v: unknown): Connection | null {
  const o = obj(v);
  if (!o || !str(o.id) || !UUID.test(o.id) || !str(o.provider) || !str(o.providerName) || !str(o.sourceType) || !str(o.linkHealth)) return null;
  if (o.state !== 'linked' && o.state !== 'unlinking' && o.state !== 'unlinked') return null;
  if (!str(o.linkedAt) || !strOrNull(o.unlinkedAt) || !bool(o.linkedByMe) || !bool(o.canUnlink) || !bool(o.running) || !num(o.forReview) || !Array.isArray(o.accounts)) return null;
  const accounts = o.accounts.map(account);
  const last = batch(o.lastBatch);
  if (accounts.includes(null) || last === undefined) return null;
  return {
    id: o.id,
    provider: o.provider,
    providerName: o.providerName,
    sourceType: o.sourceType,
    linkHealth: o.linkHealth,
    state: o.state,
    linkedAt: o.linkedAt,
    unlinkedAt: o.unlinkedAt,
    linkedByMe: o.linkedByMe,
    canUnlink: o.canUnlink,
    accounts: accounts as MappedAccount[],
    running: o.running,
    lastBatch: last,
    forReview: o.forReview,
    historyDays: depthOf(o.historyDays),
  };
}
function provider(v: unknown): Provider | null {
  const o = obj(v);
  if (!o || !str(o.id) || !str(o.name)) return null;
  return { id: o.id, name: o.name, ...(str(o.description) ? { description: o.description } : {}), ...(str(o.group) ? { group: o.group } : {}), ...('historyDays' in o ? { historyDays: depthOf(o.historyDays) } : {}) };
}

/** The reply as the page draws it, or null when any part of it is not the shape above. */
export function parseConnections(data: unknown): ConnectionsView | null {
  const o = obj(data);
  if (!o || !bool(o.canLink) || !bool(o.canMap) || !bool(o.linkOn) || !Array.isArray(o.providers) || !Array.isArray(o.connections)) return null;
  const providers = o.providers.map(provider);
  const connections = o.connections.map(connection);
  if (providers.includes(null) || connections.includes(null)) return null;
  return { canLink: o.canLink, canMap: o.canMap, linkOn: o.linkOn, providers: providers as Provider[], connections: connections as Connection[] };
}
