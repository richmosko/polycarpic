// POLY-169 (ruling R1.2; seceng K1-K4, B3, B4, B6): what lets a passkey be the whole sign-in. There is no route of our own:
// /passkey/verify-authentication already makes a whole session for the passkey's owner, and the second-step hold does not cover it.
// This file holds the passkey plugin's two checks and the after-hooks on its answers. Nothing here hashes a password (H2).
//
// Measured on @better-auth/passkey 1.7.18 (dist/index.mjs):
//   registration:   verify (user verification required by K1) -> registration.afterVerification -> the passkey INSERT
//   authentication: challenge -> look-up by credential id -> verify -> authentication.afterVerification -> the counter UPDATE (where
//                   the database's hold trigger fires) -> the session. A refusal after verify reaches the client as
//                   AUTHENTICATION_FAILED, so "held" can only be told from inside, before the UPDATE.
import { currentClient, type AuthClient } from '@poly/db/auth';
import type { VerifiedRegistrationResponse } from '@simplewebauthn/server';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { createRoutingPool, requestQueryFault } from './routing-pool.ts';

const pool = createRoutingPool();

const refusal = (status: 'BAD_REQUEST' | 'FORBIDDEN', code: string) => new APIError(status, { code, message: code });
/** K2: a registration whose authenticator did not verify the user (thrown inside the endpoint, so its status stands). */
const notAccepted = (status: 'BAD_REQUEST') => refusal(status, 'passkey_not_accepted');

/**
 * An after-hook's answer in place of the library's. It must be a Response: measured on better-auth 1.7.18 (dist/api/dispatch.mjs),
 * an APIError thrown by an after-hook replaces the body only, and the answer keeps the status of the endpoint's own error.
 */
const answer = (status: number, code: string): Response => new Response(JSON.stringify({ code, message: code }), { status, headers: { 'content-type': 'application/json' } });

interface ClientData {
  id?: unknown;
  clientExtensionResults?: { credProps?: { rk?: unknown } };
}

/** K1, K3: the registration asks the browser whether the credential is discoverable; K2, K3: what is refused before the row is written. */
export const passkeyRegistration = {
  extensions: { credProps: true },
  // It throws or returns nothing: a userId or a name returned here would replace the session's.
  afterVerification: async ({ verification, clientData }: { verification: VerifiedRegistrationResponse; clientData: unknown }): Promise<void> => {
    // The library's own verify requires user verification first (K1); this holds if that ever changes.
    if (verification.registrationInfo?.userVerified !== true) throw notAccepted('BAD_REQUEST');
    // Only a stated "not discoverable" is refused: a response with no credProps passes (the options required a discoverable key).
    if ((clientData as ClientData).clientExtensionResults?.credProps?.rk === false) throw refusal('BAD_REQUEST', 'passkey_not_discoverable');
  },
};

/** The row id of the passkey whose assertion verified, per transaction: the answer's hook can no longer query after a failed write. */
const verifiedKey = new WeakMap<AuthClient, string>();

/**
 * B4: runs only for an assertion that has verified, so "held" is told only to whoever holds the private key. The answer carries no
 * time, method or user. The database's trigger on the counter stays the control: this only names its refusal.
 */
export const passkeyAuthentication = {
  afterVerification: async ({ ctx, clientData }: { ctx: unknown; clientData: unknown }): Promise<void> => {
    const adapter = (ctx as { context: { adapter: { findOne(q: unknown): Promise<unknown> } } }).context.adapter;
    const key = (await adapter.findOne({ model: 'passkey', where: [{ field: 'credentialID', value: (clientData as ClientData).id }] })) as { id: string } | null;
    if (!key) return;
    const cur = currentClient();
    if (cur) verifiedKey.set(cur.client, key.id);
    const res = (await pool.query('SELECT app.method_held($1, $2) AS held', ['passkey', key.id])) as unknown as { rows: { held?: boolean }[] };
    if (res.rows[0]?.held === true) throw refusal('FORBIDDEN', 'method_on_hold');
  },
};

/** K4: the account picker shows the address as the user name (the library's) and the user's name as the display name (ours). */
const namedOptions = createAuthMiddleware(async (ctx) => {
  const returned = ctx.context.returned as { user?: { name: string; displayName: string } } | undefined;
  if (!returned?.user || returned instanceof APIError) return;
  const name = (await getSessionFromCtx(ctx, { disableRefresh: true }))?.user.name;
  return ctx.json({ ...returned, user: { ...returned.user, displayName: name || returned.user.name } });
});

/**
 * K2 (ruling A4): the library's verify refuses an unverified user before any hook of ours, and writes no row. Every 400
 * FAILED_TO_VERIFY_REGISTRATION gets our one answer, without reading the attestation. The library uses the same code with a 500 when
 * the passkey's write fails (a database fault or refusal): that stays a 5xx, so it is not read as a refused key and can be alerted on.
 */
const registrationAnswer = createAuthMiddleware(async (ctx) => {
  const returned = ctx.context.returned as { body?: { code?: string }; statusCode?: number } | undefined;
  if (returned instanceof APIError && returned.statusCode === 400 && returned.body?.code === 'FAILED_TO_VERIFY_REGISTRATION') return answer(400, 'passkey_not_accepted');
});

/**
 * The database's refusals on the sign-in's writes that are answers, not faults (seceng's ruling): matched on SQLSTATE and exact text,
 * never on the class, because a missing grant is 42501 too and has to be seen. The texts are app.guard_method_hold()'s and
 * app.guard_passkey()'s (0021, 0019).
 *   held        the hold's trigger, when the hold appeared after our check read it             -> B4
 *   notTheirs   a signed-in user presses the button with another user's passkey               -> B3
 *   regressed   the counter would go down: the loser of two sign-ins at once, or a clone.     -> B3, and logged
 *               Neither caller is told which.
 */
const REFUSAL_CODE = '42501';
const REFUSALS = { held: 'method_on_hold', notTheirs: 'a passkey belongs to its own user', regressed: "a passkey's counter never goes down" } as const;
const LISTED: ReadonlySet<string> = new Set(Object.values(REFUSALS));

export type SignInLog = (event: string, fields: Record<string, unknown>) => void;

/**
 * B3, B6. Every refusal of an assertion is one answer, whatever its cause; the hold's, which only a verified assertion reaches, is
 * the one exception. A success carries no session at all: its token is what the HttpOnly cookie hides. A server fault is a 5xx: the
 * plugin reports a failed write as a refused assertion, so any other failed statement of the request makes the answer a 500 (the
 * handler then rolls back, and no session or handle cookie leaves). The writes run only after the assertion verified.
 */
const signInAnswer = (log: SignInLog) =>
  createAuthMiddleware(async (ctx) => {
    const returned = ctx.context.returned as { body?: { code?: string }; statusCode?: number; user?: unknown } | undefined;
    if (!(returned instanceof APIError)) return ctx.json({ user: returned?.user });
    if (returned.body?.code === 'method_on_hold' || returned.statusCode >= 500) return;
    const fault = requestQueryFault();
    if (fault) {
      if (fault.code !== REFUSAL_CODE || !LISTED.has(fault.message)) return answer(500, 'sign_in_failed');
      if (fault.message === REFUSALS.held) return answer(403, 'method_on_hold');
      if (fault.message === REFUSALS.regressed) {
        // The passkey's row id and the outcome, and nothing else: no credential id, counter or user.
        const cur = currentClient();
        log('passkey.counter_regressed', { passkey_id: cur ? verifiedKey.get(cur.client) : undefined, outcome: 'refused' });
      }
    }
    return answer(401, 'passkey_not_accepted');
  });

const on = <H>(path: string, handler: H) => ({ matcher: (c: { path?: string }) => c.path === path, handler });

/** Registered through the second-step anchor plugin (the plugin list is pinned, and cookieLifetime stays last). */
export const passkeyAnswerHooks = (log: SignInLog) => [
  on('/passkey/generate-register-options', namedOptions),
  on('/passkey/verify-registration', registrationAnswer),
  on('/passkey/verify-authentication', signInAnswer(log)),
];
