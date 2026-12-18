// The routes' rate limits (POLY-174 R3, C26; POLY-191 RR2): in memory, fixed one-minute windows, one web process (a restart resets them).
// Each action counts per account and per client address; the address is the reading the sign-in service shares (seceng O6). A
// request whose address does not resolve counts per account only: unresolved requests never share a bucket.
import { clientAddressKey, HttpError, UNRESOLVED } from '@poly/auth/web';

export type LimitedAction = 'send' | 'accept' | 'decline' | 'lookup' | 'link' | 'unlink' | 'map' | 'post' | 'post_selected' | 'save' | 'rule_remove' | 'export' | 'export_recheck' | 'account' | 'bank_category' | 'entry' | 'ledger_read' | 'search' | 'sync' | 'schedule';

export const WINDOW_MS = 60_000;
export const PER_ACCOUNT = 10;
export const PER_ADDRESS = 30;
/** POLY-191 (D42, D45, D52): the posting actions are daily work, so each has its own account limit; its address limit keeps the same ratio. POLY-206 G10: the four General Ledger GETs share `ledger_read`, 120 and 360. POLY-225 §4: header search, `search`, 120 and 360. POLY-253: `map`, 60 and 180, so one Save can map every account a login shares. POLY-204: `sync` and `schedule` take the default 10 and 30. */
const POSTING_PER_ACCOUNT: Partial<Record<LimitedAction, number>> = { post: 60, post_selected: 6, save: 120, rule_remove: 30, export: 2, account: 60, bank_category: 60, entry: 60, ledger_read: 120, search: 120, map: 60 };

export function createRateLimiter(now: () => number = () => Date.now()) {
  let window = -1;
  const counts = new Map<string, number>();
  const count = (key: string): number => {
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    return n;
  };
  return {
    /** Counts one request against both buckets and says whether it may go on. */
    take(action: LimitedAction, userId: string, forwardedFor: string | null): boolean {
      const current = Math.floor(now() / WINDOW_MS);
      if (current !== window) {
        window = current;
        counts.clear();
      }
      const account = count(`${action} account ${userId}`);
      const key = clientAddressKey(forwardedFor);
      const address = key === UNRESOLVED ? 0 : count(`${action} address ${key}`);
      const perAccount = POSTING_PER_ACCOUNT[action] ?? PER_ACCOUNT;
      return account <= perAccount && address <= perAccount * (PER_ADDRESS / PER_ACCOUNT);
    },
  };
}

export const rateLimiter = createRateLimiter();

/** Refuses a request over either limit with 429 `too_many`, after its body is read and before anything of the target is. */
export function limit(action: LimitedAction, locals: { session?: { user: { id: string } } }, request: Request): void {
  if (!rateLimiter.take(action, locals.session?.user.id ?? '', request.headers.get('x-forwarded-for'))) throw new HttpError(429, 'too_many');
}
