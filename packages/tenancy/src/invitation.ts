// Invitation claim and acceptance (POLY-87 ruling R1-R3; SECURITY C-01). The only file that names the invitation definers
// (layers.json reservedLiterals). Runs SQL through the caller's transaction; the database decides every refusal.
import { createHash, randomBytes } from 'node:crypto';
import { sql, type Tx } from '@poly/db';

export class InvitationRequired extends Error {
  constructor() {
    super('sign-up requires an invitation');
    this.name = 'InvitationRequired';
  }
}

/** The inviter's invitations have already created as many accounts as the instance allows (POLY-174 R1.1). */
export class NewAccountCap extends Error {
  constructor() {
    super('new_account_cap');
    this.name = 'NewAccountCap';
  }
}

/** A token is exactly 32 bytes in canonical base64url (43 characters, no padding); anything else is not a token. */
export function decodeInvitationToken(token: string): Buffer | null {
  if (typeof token !== 'string' || token.length !== 43 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const bytes = Buffer.from(token, 'base64url');
  return bytes.length === 32 && bytes.toString('base64url') === token ? bytes : null;
}

/** sha256 of the DECODED bytes: the value stored in invitation.token_hash. */
export function hashInvitationToken(token: string): Buffer {
  const bytes = decodeInvitationToken(token);
  if (!bytes) throw new InvitationRequired();
  return createHash('sha256').update(bytes).digest();
}

/** One refusal for every cause: no row, wrong state, or a database refusal (42501) or lock timeout (55P03). */
const sqlstate = (e: unknown): string | undefined =>
  (e as { code?: string; cause?: { code?: string } }).code ?? (e as { cause?: { code?: string } }).cause?.code;
const databaseMessage = (e: unknown): string | undefined => {
  const x = e as { code?: string; message?: string; cause?: { message?: string } };
  return x.code ? x.message : x.cause?.message;
};
function refused(e: unknown): boolean {
  const code = sqlstate(e);
  return code === '42501' || code === '55P03';
}

/**
 * Locks the one live invitation this sign-up may claim, inside the sign-up transaction (SECURITY C-01, ARCH §3.1c): the row
 * for this token hash and this email. There is no claim without a token (POLY-88 R1). Throws NewAccountCap at the inviter's cap, and
 * InvitationRequired for every other refusal.
 */
export async function claimInvitation(tx: Tx, args: { email: string; tokenHash: Buffer }): Promise<void> {
  try {
    await tx.execute(sql`SELECT app.claim_invitations(${args.tokenHash}::bytea, ${args.email}::text)`);
  } catch (e) {
    // SQLSTATE and message both (R2): 53400 is also what the database raises for its own configuration limits.
    if (sqlstate(e) === '53400' && databaseMessage(e) === 'new_account_cap') throw new NewAccountCap();
    if (refused(e)) throw new InvitationRequired();
    throw e;
  }
}

/**
 * Binds the claimed rows to the user this transaction inserted. It seats nobody (POLY-174: sign-up never consents); a row with no
 * entity is accepted at once. Returns the newest accepted entity, or null.
 */
export async function acceptInvitations(tx: Tx, args: { tokenHash: Buffer }): Promise<string | null> {
  try {
    const r = await tx.execute<{ accept_invitations: string | null }>(sql`SELECT app.accept_invitations(${args.tokenHash}::bytea)`);
    return r.rows[0]?.accept_invitations ?? null;
  } catch (e) {
    if (refused(e)) throw new InvitationRequired();
    throw e;
  }
}

/** Whether the hash names an unclaimed, unrevoked, unexpired invitation: a boolean and nothing else (POLY-88 R1, A2.1). */
export async function invitationLive(tx: Tx, tokenHash: Buffer): Promise<boolean> {
  const r = await tx.execute<{ invitation_live: boolean }>(sql`SELECT app.invitation_live(${tokenHash}::bytea)`);
  return r.rows[0]?.invitation_live === true;
}

/** The entity a signed-in user lands on: the newest membership on an entity other than their own Person, else the Person. */
export async function landingEntity(tx: Tx): Promise<string | null> {
  const r = await tx.execute<{ id: string | null }>(sql`
    SELECT coalesce(
      (SELECT m.entity_id FROM public.membership m
        WHERE m.user_id = app.current_user_id()
          AND m.entity_id NOT IN (SELECT e.id FROM public.entity e WHERE e.self_user_id = app.current_user_id())
        ORDER BY m.created_at DESC, m.entity_id DESC LIMIT 1),
      (SELECT e.id FROM public.entity e WHERE e.self_user_id = app.current_user_id())) AS id`);
  return r.rows[0]?.id ?? null;
}

/** A fresh token (32 random bytes, canonical base64url) and the hash the database stores. The token itself is never stored. */
export function newInvitationToken(): { token: string; hash: Buffer } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashInvitationToken(token) };
}

/** The sign-up link an invitation is delivered as: `<origin>/sign-up?invitation=<token>`. */
export function invitationLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/sign-up?invitation=${token}`;
}

/** The link the worker mails for an owner's invitation or role offer: `<origin>/invitation?token=<token>`. */
export function invitationPageLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/invitation?token=${token}`;
}

/**
 * Records a sign-up refused at the new-account cap on the owner's row and tells the owner once, in the sign-in service's own
 * transaction after the refused one. The database writes nothing unless the cap is reached.
 */
export async function noteNewAccountCap(tx: Tx, args: { email: string; tokenHash: Buffer }): Promise<void> {
  await tx.execute(sql`SELECT app.note_new_account_cap(${args.tokenHash}::bytea, ${args.email}::text)`);
}

/** The operator's address rule (POLY-142 O10); the issuing definer enforces the same. */
export function validOperatorEmail(s: string): boolean {
  return typeof s === 'string' && s.length <= 254 && !/[\x00-\x20\x7f]/.test(s) && /^[^@]+@[^@]+$/.test(s);
}
