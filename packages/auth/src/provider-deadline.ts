// One deadline per provider request (POLY-88 ruling R8, A2.2; SECURITY R-24). BetterAuth sets no timeout on the token call, and offers no
// seam for one, so `globalThis.fetch` is wrapped once. Inside runWithDeadline, every fetch has the scope's signal composed into its own;
// outside a scope a fetch is passed through untouched.
import { AsyncLocalStorage } from 'node:async_hooks';

/** Under the database's 15 s idle-in-transaction limit: the callback's transaction is open while the provider is called. */
export const PROVIDER_DEADLINE_MS = 10_000;

const store = new AsyncLocalStorage<AbortSignal>();
let wrapper: typeof fetch | undefined;

/** Whether the current `globalThis.fetch` is this module's wrapper. */
export const providerDeadlineInstalled = (): boolean => wrapper !== undefined && globalThis.fetch === wrapper;

/** Wraps the current `globalThis.fetch`. Throws if it already is the wrapper. */
export function installProviderDeadline(): void {
  if (providerDeadlineInstalled()) throw new Error('provider deadline: already installed');
  const inner = globalThis.fetch;
  wrapper = (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    const scope = store.getStore();
    if (!scope) return inner(input, init);
    // init.signal replaces a Request's own signal in fetch, so both are composed with the scope's.
    const own = [init?.signal, input instanceof Request ? input.signal : undefined].filter((s): s is AbortSignal => !!s);
    return inner(input, { ...init, signal: AbortSignal.any([scope, ...own]) });
  };
  globalThis.fetch = wrapper;
}

/** Runs `fn` under one deadline. The caller reads `signal.aborted` to know whether it fired. */
export function runWithDeadline<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const signal = AbortSignal.timeout(PROVIDER_DEADLINE_MS);
  return store.run(signal, () => fn(signal));
}
