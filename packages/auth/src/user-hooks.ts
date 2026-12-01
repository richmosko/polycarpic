// databaseHooks (POLY-86 ruling R4, R7; seceng S11, S16b): the sign-up wrapper assertion with the invitation claim, the
// image rule, and the hook that keeps every provider token out of the account table.
import { AsyncLocalStorage } from 'node:async_hooks';
import { currentClient, currentTx, type ContextFreeTx } from '@poly/db/auth';
import { setTwoFactorEnabled } from './anchor.ts';
import { acceptInvitations, claimInvitation, decodeInvitationToken, hashInvitationToken, InvitationRequired, NewAccountCap, provisionOwnPerson } from '@poly/tenancy';
import { APIError, getOAuthState } from 'better-auth/api';

export class SignUpOutsideTransaction extends Error {
  constructor() {
    super('SignUpOutsideTransaction: a user row may only be created inside withContextFreeTx');
    this.name = 'SignUpOutsideTransaction';
  }
}

type Data = Record<string, unknown>;
type Hooked = { data: Data };

/** The image rule (criterion 15): until avatar upload exists the only accepted image is null. Pure. */
export function stripImage(data: Data): Data {
  return { ...data, image: null };
}

type HookCtx = { path?: string; body?: Record<string, unknown> } | null | undefined;

/** The one refusal body, shared with the route hook (S8): no SQLSTATE, message or hint ever reaches the client. */
export const invitationRequired = () => new APIError('FORBIDDEN', { code: 'invitation_required', message: 'invitation_required' });

const HASH_HEX = /^[0-9a-f]{64}$/;

/**
 * A request's sign-up refused at the inviter's new-account cap (POLY-174): what the handler records, in a transaction of its own,
 * once the refused one has rolled back. One scope per request.
 */
export const capScope = new AsyncLocalStorage<{ refusal?: { email: string; tokenHash: Buffer } }>();

/**
 * The claim of every account-creating path (O5): the password route's hook and user.create.before. At the inviter's cap the
 * database refuses it, and the answer is its own code (D8: it tells the token's holder the link is live).
 */
export async function claimForSignUp(tx: Parameters<typeof claimInvitation>[0], args: { email: string; tokenHash: Buffer }): Promise<void> {
  try {
    await claimInvitation(tx, args);
  } catch (e) {
    if (e instanceof InvitationRequired) throw invitationRequired();
    if (e instanceof NewAccountCap) {
      const scope = capScope.getStore();
      if (scope) scope.refusal = args;
      throw new APIError('FORBIDDEN', { code: 'new_account_cap', message: 'new_account_cap' });
    }
    throw e;
  }
}

/**
 * The proof a sign-up carries, chosen by the route template and never by whether a body field is present (POLY-88 R2): the hash of
 * the body's token on the password route; on a provider callback, the hash the service itself put in the OAuth state. Every other
 * route, /magic-link/verify included, has no proof and is refused. There is no token-less claim.
 */
async function proofFor(ctx: HookCtx): Promise<Buffer> {
  if (ctx?.path === '/sign-up/email') {
    const t = ctx.body?.invitationToken;
    if (typeof t !== 'string' || decodeInvitationToken(t) === null) throw invitationRequired();
    return hashInvitationToken(t);
  }
  if (ctx?.path === '/callback/:id') {
    const h = (await getOAuthState())?.serverContext?.invitation;
    if (typeof h !== 'string' || !HASH_HEX.test(h)) throw invitationRequired();
    return Buffer.from(h, 'hex');
  }
  throw invitationRequired();
}

function contextFree(): ContextFreeTx {
  if (currentClient()?.kind !== 'withContextFreeTx') throw new SignUpOutsideTransaction();
  const tx = currentTx() as ContextFreeTx | null;
  if (!tx) throw new SignUpOutsideTransaction();
  return tx;
}

async function refusing<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof InvitationRequired) throw invitationRequired();
    throw e;
  }
}

/**
 * Runs before every user insert, on every path, with no exception. The row is written inside the savepoint BetterAuth
 * opens, and a throw here writes nothing. It never opens a transaction (A-40): with no withContextFreeTx open it throws.
 */
export async function userCreateBefore(data: Data, ctx?: HookCtx): Promise<Hooked> {
  const tx = contextFree();
  const tokenHash = await proofFor(ctx);
  // On a callback the token and the provider's verified address are both required (seceng S2): never one in place of the other.
  if (ctx?.path === '/callback/:id' && data.emailVerified !== true) throw invitationRequired();
  await claimForSignUp(tx, { email: String(data.email ?? ''), tokenHash });
  return { data: stripImage(data) };
}

/**
 * After the user row exists (BetterAuth queues after-hooks until its own transaction ends, so this runs in our outer
 * transaction): the new-user step, the Person, then the invitation(s). Any throw rolls the whole sign-up back.
 */
export async function userCreateAfter(user: { id: string }, ctx?: HookCtx): Promise<void> {
  const tx = contextFree();
  const tokenHash = await proofFor(ctx);
  await tx.enterNewUser(user.id);
  await provisionOwnPerson(tx);
  await refusing(() => acceptInvitations(tx, { tokenHash }));
}

/** Until avatar upload exists the only accepted image is null; a provider's picture URL is never stored (criterion 15). */
export async function userUpdateBefore(data: Data): Promise<Hooked> {
  const out = 'image' in data ? stripImage(data) : data;
  if (data.twoFactorEnabled === undefined) return { data: out };
  // R3 #1: no login role holds UPDATE on the column. The definer flips it (and applies the grant and step-up rules); the key goes out of
  // BetterAuth's UPDATE as undefined, because the adapter merges hook data over the original, so omitting it would not remove it.
  await setTwoFactorEnabled(data.twoFactorEnabled === true);
  return { data: { ...out, twoFactorEnabled: undefined } };
}

/** R3 #3: no login role can INSERT recent_auth_at; BetterAuth copies it on a rotation. The database stamps the one enrolment session. */
export async function sessionCreateBefore(data: Data): Promise<Hooked> {
  return { data: { ...data, recentAuthAt: undefined } };
}

// No provider token is stored (POLY-88 R7, seceng O10): nothing calls a provider after the sign-in. BetterAuth merges a hook's data over
// the original (db/with-hooks.mjs), so omitting a key would keep the token: each is set to null, on create and on update.
export async function accountDropTokens(data: Data): Promise<Hooked> {
  return { data: { ...data, accessToken: null, refreshToken: null, idToken: null } };
}
