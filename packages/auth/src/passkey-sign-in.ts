// POLY-169 (ruling R1.2; seceng K1-K4, B3, B4, B6): what lets a passkey be the whole sign-in. There is no route of our own:
// /passkey/verify-authentication already makes a whole session for the passkey's owner, and the second-step hold does not cover it.
// This file holds the passkey plugin's two checks and the after-hooks on its answers. Nothing here hashes a password (H2).
//
// Measured on @better-auth/passkey 1.7.18 (dist/index.mjs):
//   registration:   verify (user verification required by K1) -> registration.afterVerification -> the passkey INSERT
//   authentication: challenge -> look-up by credential id -> verify -> authentication.afterVerification -> the counter UPDATE (where
//                   the database's hold trigger fires) -> the session. A refusal after verify reaches the client as
//                   AUTHENTICATION_FAILED, so "held" can only be told from inside, before the UPDATE.
import { decodeAttestationObject, isoBase64URL, parseAuthenticatorData } from '@simplewebauthn/server/helpers';
import type { VerifiedRegistrationResponse } from '@simplewebauthn/server';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { createRoutingPool } from './routing-pool.ts';

const pool = createRoutingPool();

const refusal = (status: 'BAD_REQUEST' | 'UNAUTHORIZED' | 'FORBIDDEN', code: string) => new APIError(status, { code, message: code });
/** K2: a registration whose authenticator did not verify the user; B3: every refused assertion but a held one's. */
const notAccepted = (status: 'BAD_REQUEST' | 'UNAUTHORIZED') => refusal(status, 'passkey_not_accepted');

interface ClientData {
  id?: unknown;
  clientExtensionResults?: { credProps?: { rk?: unknown } };
  response?: { attestationObject?: unknown };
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

/**
 * B4: runs only for an assertion that has verified, so "held" is told only to whoever holds the private key. The answer carries no
 * time, method or user. The database's trigger on the counter stays the control: this only names its refusal.
 */
export const passkeyAuthentication = {
  afterVerification: async ({ ctx, clientData }: { ctx: unknown; clientData: unknown }): Promise<void> => {
    const adapter = (ctx as { context: { adapter: { findOne(q: unknown): Promise<unknown> } } }).context.adapter;
    const key = (await adapter.findOne({ model: 'passkey', where: [{ field: 'credentialID', value: (clientData as ClientData).id }] })) as { id: string } | null;
    if (!key) return;
    const res = (await pool.query('SELECT app.method_held($1, $2) AS held', ['passkey', key.id])) as unknown as { rows: { held?: boolean }[] };
    if (res.rows[0]?.held === true) throw refusal('FORBIDDEN', 'method_on_hold');
  },
};

/** True only when the response's own authenticator data says the user was not verified. */
function userNotVerified(response: unknown): boolean {
  const attestation = (response as ClientData | undefined)?.response?.attestationObject;
  if (typeof attestation !== 'string') return false;
  try {
    return parseAuthenticatorData(decodeAttestationObject(isoBase64URL.toBuffer(attestation)).get('authData')).flags.uv === false;
  } catch {
    return false;
  }
}

/** K4: the account picker shows the address as the user name (the library's) and the user's name as the display name (ours). */
const namedOptions = createAuthMiddleware(async (ctx) => {
  const returned = ctx.context.returned as { user?: { name: string; displayName: string } } | undefined;
  if (!returned?.user || returned instanceof APIError) return;
  const name = (await getSessionFromCtx(ctx, { disableRefresh: true }))?.user.name;
  return ctx.json({ ...returned, user: { ...returned.user, displayName: name || returned.user.name } });
});

/** K2: the library refuses an unverified user before any hook of ours, with its own code; that one cause gets ours. */
const registrationAnswer = createAuthMiddleware(async (ctx) => {
  const returned = ctx.context.returned as { body?: { code?: string } } | undefined;
  if (!(returned instanceof APIError) || returned.body?.code !== 'FAILED_TO_VERIFY_REGISTRATION') return;
  if (userNotVerified((ctx.body as { response?: unknown } | undefined)?.response)) throw notAccepted('BAD_REQUEST');
});

/**
 * B3, B6. Every refusal of an assertion is one answer, whatever its cause; the hold's, which only a verified assertion reaches, is
 * the one exception. A server fault stays a 5xx. A success carries no session at all: its token is what the HttpOnly cookie hides.
 */
const signInAnswer = createAuthMiddleware(async (ctx) => {
  const returned = ctx.context.returned as { body?: { code?: string }; statusCode?: number; user?: unknown } | undefined;
  if (returned instanceof APIError) {
    if (returned.body?.code === 'method_on_hold' || returned.statusCode >= 500) return;
    throw notAccepted('UNAUTHORIZED');
  }
  return ctx.json({ user: returned?.user });
});

const on = <H>(path: string, handler: H) => ({ matcher: (c: { path?: string }) => c.path === path, handler });

/** Registered through the second-step anchor plugin (the plugin list is pinned, and cookieLifetime stays last). */
export const passkeyAnswerHooks = [
  on('/passkey/generate-register-options', namedOptions),
  on('/passkey/verify-registration', registrationAnswer),
  on('/passkey/verify-authentication', signInAnswer),
];
