// @poly/auth (L1): BetterAuth on the routing pool, the route allowlist, the session loader (ARCH §2.2, §3.1c; POLY-86).
import { authFields } from '@poly/db/auth';
import { betterAuth } from 'better-auth';
import { getAuthTables } from 'better-auth/db';
import { authOptions } from './options.ts';
import { widenTwoFactorMatcher } from './second-step.ts';
import { installProviderDeadline, providerDeadlineInstalled } from './provider-deadline.ts';

export { installProviderDeadline, providerDeadlineInstalled, PROVIDER_DEADLINE_MS } from './provider-deadline.ts';

export const name = '@poly/auth';

export { authOptions, type AuthInput } from './options.ts';
export { createHashLimiter, busyResponse, HASH_CAP, HASH_QUEUE, HASH_PER_ADDRESS, HASH_WAIT_MS, HASH_RETRY_AFTER_S, type HashLimiter, type HashLimiterOptions, type HashTicket } from './hash-limit.ts';
export { SET_PATHS, commonPasswordList, loadCommonPasswords, CommonPasswordListError } from './common-password.ts';
export { AUTH_ROUTES, USER_INSERTING, SIGN_IN_PATHS, matchAuthPath, refusedByHandle, type RouteClass, type TlsMode } from './route-policy.ts';
export { createRoutingPool } from './routing-pool.ts';
export { requireRecentAuth } from './recent-auth.ts';
export { handleAuthRequest, setDefaultAuth } from './handler.ts';
export { listSessions, revokeSession, listMySessions, revokeMySession, myLandingEntity, HttpError, type ShellSession } from './session.ts';
export { cookieLifetime } from './cookie-lifetime.ts';

type Options = ReturnType<typeof authOptions>;

/**
 * Every model BetterAuth reads or writes, plugins included, must resolve each of its fields to the column db/auth maps
 * (criterion 8). A missing or different entry refuses to start, instead of failing on the first query.
 */
function assertFieldsMapped(options: Options): void {
  const tables = getAuthTables(options as never) as Record<string, { modelName: string; fields: Record<string, { fieldName?: string }> }>;
  const maps = authFields as Record<string, { fields: Record<string, string> }>;
  for (const [model, table] of Object.entries(tables)) {
    const map = maps[model];
    if (!map) {
      if (model === 'rateLimit') continue;
      throw new Error(`auth fields: BetterAuth model ${model} has no map in db/auth`);
    }
    for (const [key, field] of Object.entries(table.fields)) {
      if (map.fields[key] === undefined || field.fieldName !== map.fields[key]) {
        throw new Error(`auth fields: ${model}.${key} resolves to ${String(field.fieldName)}, db/auth maps ${String(map.fields[key])}`);
      }
    }
  }
}

/** Builds BetterAuth from `authOptions(input)` and starts it. Throws if the fields map or the second-step hold does not fit. */
export async function createAuth(options: Options) {
  // S17: a one-time code by mail or SMS is not a factor we offer; BetterAuth's method=otp would flip the flag unverified.
  const tf = (options.plugins as unknown as { id: string; options?: { otpOptions?: unknown } }[]).find((p) => p.id === 'two-factor');
  if (tf?.options?.otpOptions !== undefined) throw new Error('second step: twoFactor otpOptions are refused (S17)');
  widenTwoFactorMatcher(options.plugins);
  assertFieldsMapped(options);
  // POLY-88 R8: once per `fetch`. A later instance in the same process finds the wrapper in place.
  if (!providerDeadlineInstalled()) installProviderDeadline();
  const auth = betterAuth(options as never);
  await auth.$context;
  return auth;
}

export type Auth = Awaited<ReturnType<typeof createAuth>>;
