// Step-up (ARCH §3.1c, §3.3): a session passes only within 5 minutes of its recent_auth_at, by the database's clock. The check is the
// database's own (app.step_up_fresh(), POLY-153 R6): it reads the marker's session, so it runs on the request's transaction or not at all.
import { APIError } from 'better-auth/api';
import { currentClient } from '@poly/db/auth';

/** Whether a boolean definer answers true on the request's transaction; false with no session transaction of ours (it fails closed). */
async function holds(statement: 'SELECT app.step_up_fresh()' | 'SELECT app.fresh_sign_in()'): Promise<boolean> {
  const cur = currentClient();
  if (!cur) return false;
  const res = await cur.client.query(statement);
  return Object.values((res.rows[0] ?? {}) as Record<string, unknown>)[0] === true;
}

const refusal = () => new APIError('FORBIDDEN', { code: 'step_up_required', message: 'step_up_required' });

/** A stamp in the future, none, or no session transaction of ours (it fails closed) is refused. */
export async function requireRecentAuth(_sessionId: string): Promise<void> {
  if (!(await holds('SELECT app.step_up_fresh()'))) throw refusal();
}

/**
 * For linking and unlinking a provider alone (POLY-88; seceng @ 4f304ad6): a recent step-up, or, for a user with no second step, a
 * sign-in under 5 minutes old, which the database checks. A provider-only user has no other proof to give.
 */
export async function requireRecentOrFreshSignIn(): Promise<void> {
  if (!(await holds('SELECT app.step_up_fresh()')) && !(await holds('SELECT app.fresh_sign_in()'))) throw refusal();
}

const ABSOLUTE_CAP_MS = 30 * 86_400_000;

/** C-02: 30 days absolute, whatever BetterAuth's sliding expiry says (S14). */
export const cappedOut = (createdAt: Date | string | number): boolean => new Date(createdAt).getTime() + ABSOLUTE_CAP_MS <= Date.now();
