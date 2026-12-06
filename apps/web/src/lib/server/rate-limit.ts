// The offer routes' rate limits (POLY-174 R3, C26): in memory, fixed one-minute windows, one web process (a restart resets them).
// Each action counts per account and per client address; the address is the reading the sign-in service shares (seceng O6). A
// request whose address does not resolve counts per account only: unresolved requests never share a bucket.
import { clientAddressKey, HttpError, UNRESOLVED } from '@poly/auth/web';

export type LimitedAction = 'send' | 'accept' | 'decline' | 'lookup' | 'link' | 'map';

export const WINDOW_MS = 60_000;
export const PER_ACCOUNT = 10;
export const PER_ADDRESS = 30;

export function createRateLimiter(now: () => number = Date.now) {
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
      return account <= PER_ACCOUNT && address <= PER_ADDRESS;
    },
  };
}

export const rateLimiter = createRateLimiter();

/** Refuses a request over either limit with 429 `too_many`, after its body is read and before anything of the target is. */
export function limit(action: LimitedAction, locals: { session?: { user: { id: string } } }, request: Request): void {
  if (!rateLimiter.take(action, locals.session?.user.id ?? '', request.headers.get('x-forwarded-for'))) throw new HttpError(429, 'too_many');
}
