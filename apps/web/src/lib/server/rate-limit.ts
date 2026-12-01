// The offer routes' rate limits (POLY-174 R3, C26): in memory, fixed one-minute windows, one web process (a restart resets them).
// Each action counts per account and per client address; the address is the sign-in service's own reading (seceng O6).
import { clientAddressKey, HttpError } from '@poly/auth/web';

export type LimitedAction = 'send' | 'accept' | 'decline' | 'lookup';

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
      const address = count(`${action} address ${clientAddressKey(forwardedFor)}`);
      return account <= PER_ACCOUNT && address <= PER_ADDRESS;
    },
  };
}

export const rateLimiter = createRateLimiter();

/** Refuses a request over either limit with 429 `too_many`, after its body is read and before anything of the target is. */
export function limit(action: LimitedAction, locals: { session?: { user: { id: string } } }, request: Request): void {
  if (!rateLimiter.take(action, locals.session?.user.id ?? '', request.headers.get('x-forwarded-for'))) throw new HttpError(429, 'too_many');
}
