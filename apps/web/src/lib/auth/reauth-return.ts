// POLY-174 (seceng C5): where a provider-only account comes back to after "Sign in again" from Confirm it's you. A provider sign-in returns with
// no `next`, so the tab holds the pending action: a key from a fixed list, the action, uuids, who it was made for and when. Nothing else, and
// never in a URL. It is read once and cleared on read, and it never acts: the page it names re-reads the target and reopens that action's own
// confirmation, and the server still asks for Confirm it's you on the press.
export const RETURN_ITEM = 'poly-reauth-return';
export const RETURN_LIFE_MS = 10 * 60_000;

export type PendingReturn =
  | { key: 'entities'; action: 'lower'; entity: string; member: string; role: 'viewer' | 'manager' }
  | { key: 'entities'; action: 'remove'; entity: string; member: string }
  /** The send actions (Invite, Offer a role, send again): the page only, so no address or role is ever kept (ruling A2). */
  | { key: 'entities'; action?: undefined }
  | { key: 'invitation'; action: 'accept'; invitation: string }
  /** Multi-factor set-up and the other Settings actions: the page only, no action to reopen. */
  | { key: 'second-step' }
  /** The export page of one entity: the page only, no action to reopen. The path is built from the validated entity id. */
  | { key: 'export'; entity: string }
  /** The Connections page of one entity, after the check that link or unlink asked for: the page only, no action to reopen (POLY-194). */
  | { key: 'connect' | 'unlink'; entity: string }
  /** Custodial Accounts, after the check that Move feed start asked for: the page only, no date or reason is kept (POLY-220). */
  | { key: 'custodial'; entity: string };
export type ReturnKey = PendingReturn['key'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** The one form of each pending action, built field by field: anything not on this list is not carried. Null for anything else. */
function pendingOf(v: Record<string, unknown>): PendingReturn | null {
  if (v.key === 'second-step') return v.action === undefined ? { key: 'second-step' } : null;
  if (v.key === 'invitation') return v.action === 'accept' && uuid(v.invitation) ? { key: 'invitation', action: 'accept', invitation: v.invitation } : null;
  if (v.key === 'connect' || v.key === 'unlink' || v.key === 'custodial') return v.action === undefined && uuid(v.entity) ? { key: v.key, entity: v.entity.toLowerCase() } : null;
  if (v.key === 'export') return v.action === undefined && uuid(v.entity) ? { key: 'export', entity: v.entity.toLowerCase() } : null;
  if (v.key !== 'entities') return null;
  if (v.action === undefined) return { key: 'entities' };
  if (!uuid(v.entity) || !uuid(v.member)) return null;
  if (v.action === 'remove') return { key: 'entities', action: 'remove', entity: v.entity, member: v.member };
  if (v.action === 'lower' && (v.role === 'viewer' || v.role === 'manager')) return { key: 'entities', action: 'lower', entity: v.entity, member: v.member, role: v.role };
  return null;
}

/** The page for a pending action. The path is written here, never read from the item. */
export function returnPath(p: PendingReturn): string {
  if (p.key === 'entities') return '/entities';
  if (p.key === 'invitation') return `/invitation/${p.invitation}`;
  if (p.key === 'custodial') return `/custodial-accounts?entity=${p.entity.toLowerCase()}`;
  if (p.key === 'connect' || p.key === 'unlink') return `/custodial-accounts/connections?entity=${p.entity.toLowerCase()}`;
  if (p.key === 'export') return `/settings/export?entity=${p.entity.toLowerCase()}`;
  return '/settings/second-step?setup=1';
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const tab = (): Store | null => {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
};

export function rememberReturn(pending: PendingReturn, userId: string, now = Date.now(), store: Pick<Store, 'setItem'> | null = tab()): void {
  const kept = pendingOf(pending);
  if (!kept) return;
  try {
    store?.setItem(RETURN_ITEM, JSON.stringify({ ...kept, user: userId, at: now }));
  } catch {
    /* refused: the person goes back to the page themselves */
  }
}

export function forgetReturn(store: Pick<Store, 'removeItem'> | null = tab()): void {
  try {
    store?.removeItem(RETURN_ITEM);
  } catch {
    /* nothing was kept */
  }
}

type Item = { pending: PendingReturn; user: string };
/** The stored item if every field of it is as written above and it is not too old; anything else is null. */
function read(raw: string | null | undefined, now: number): Item | null {
  let v: unknown;
  try {
    v = JSON.parse(raw ?? 'null');
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (typeof o.user !== 'string' || typeof o.at !== 'number') return null;
  const age = now - o.at;
  if (!(age >= 0 && age <= RETURN_LIFE_MS)) return null;
  const pending = pendingOf(o);
  // Exactly the pending action's own fields plus the two above.
  return pending && Object.keys(o).length === Object.keys(pending).length + 2 ? { pending, user: o.user } : null;
}

/** Whether Sign in has something to say it will go back to. It takes nothing: who is signing in is not known yet. */
export function returnWaiting(now = Date.now(), store: Pick<Store, 'getItem'> | null = tab()): boolean {
  try {
    return read(store?.getItem(RETURN_ITEM), now) !== null;
  } catch {
    return false;
  }
}

/** Reads the item once and clears it; null unless it is whole, fresh and made for this account. */
export function takeReturn(userId: string, now = Date.now(), store: Pick<Store, 'getItem' | 'removeItem'> | null = tab()): PendingReturn | null {
  let raw: string | null | undefined;
  try {
    raw = store?.getItem(RETURN_ITEM);
    store?.removeItem(RETURN_ITEM);
  } catch {
    return null;
  }
  const item = read(raw, now);
  return item && item.user === userId ? item.pending : null;
}

// Between the page a sign-in lands on and the page the action belongs to: memory alone, for one in-app navigation. Only a page's browser
// script calls these (a server would share the value between requests).
let held: PendingReturn | null = null;

export function holdReturn(pending: PendingReturn): void {
  held = pending;
}

/** The held action, once, and only for the page its key names. */
export function claimReturn<K extends ReturnKey>(key: K): Extract<PendingReturn, { key: K }> | null {
  if (held?.key !== key) return null;
  const taken = held as Extract<PendingReturn, { key: K }>;
  held = null;
  return taken;
}
