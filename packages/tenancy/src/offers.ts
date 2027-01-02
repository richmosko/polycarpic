// Offers: invite, accept, role changes (POLY-174, ruling R2 and A1). The only file that names the offer definers (layers.json
// reservedLiterals). Runs SQL through the caller's transaction, as poly_app with the session marker: the database checks the
// step-up, the role, the address and the caps, and these commands name its refusals.
import { sql, type Tx } from '@poly/db';
import type { Role } from './entities.ts';

export type OfferRefusal = 'step_up_required' | 'second_step_required' | 'multi_owner' | 'not_found' | 'already_member' | 'not_higher' | 'send_limit';

export class OfferRefused extends Error {
  readonly code: OfferRefusal;
  constructor(code: OfferRefusal) {
    super(code);
    this.name = 'OfferRefused';
    this.code = code;
  }
}

/** The owner's status of an open or recently ended row (R1.3). */
export type OfferStatus = 'sent' | 'waiting_mfa' | 'cap_reached' | 'declined' | 'expired' | 'cancelled';

export interface PendingInvitation {
  id: string;
  entityId: string;
  email: string;
  role: Role;
  /** The seated member an offer is for; null for an invitation to an address. */
  offerUserId: string | null;
  sentAt: string;
  expiresAt: string;
  status: OfferStatus;
  statusAt: string;
}

/** One offer to the signed-in account's own address. */
export interface MyOffer {
  id: string;
  entityId: string;
  entityName: string;
  /** May be empty once control characters are stripped. */
  inviterName: string;
  role: Role;
  /** The caller's role on the entity now; null when they hold none. */
  currentRole: Role | null;
  expiresAt: string;
  /** Accepted, and waiting for multi-factor authentication to be set up. */
  waiting: boolean;
}

export type AcceptResult = 'joined' | 'raised' | 'no_change' | 'setup';

export type OfferLookup = { id: string } | { joinedEntity: string };

export type NoticeKind =
  | 'joined'
  | 'declined'
  | 'cap_reached'
  | 'cancelled'
  | 'offer_accepted'
  | 'offer_declined'
  | 'offer_cancelled'
  // POLY-303: a seat change, told to every seated member; `access_ended` goes to the removed member and has no subject.
  | 'member_joined'
  | 'member_role_changed'
  | 'member_removed'
  | 'access_ended'
  // POLY-305: the member's own role change; no subject, and `fromRole` holds the old role.
  | 'own_role_changed'
  // POLY-193: a link that stopped importing, or an import that failed, told to owners and managers. The subject is the provider; no role.
  | 'link_principal_invalid'
  | 'link_token_expired'
  | 'link_stale'
  | 'import_failed';

export interface Notice {
  id: string;
  kind: NoticeKind;
  entityId: string;
  entityName: string;
  /** The member's name for `joined`; the invited address for the others. */
  subject: string | null;
  /** Null on a link or import line. */
  role: Role | null;
  /** The old role, on a role change; null on every other line. */
  fromRole?: Role | null;
  /** A link or import line: when that connection's last import before the notice finished; null when none did. */
  since?: string | null;
  createdAt: string;
  read: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// An id that is not a uuid names nothing: not_found, never a 500 from the ::uuid cast.
function assertIds(...ids: string[]): void {
  if (!ids.every((id) => typeof id === 'string' && UUID.test(id))) throw new OfferRefused('not_found');
}

interface PgLike {
  code?: string;
  message?: string;
  cause?: unknown;
}
function pgError(e: unknown): PgLike | null {
  for (let cur: unknown = e, n = 0; cur && typeof cur === 'object' && n < 5; cur = (cur as PgLike).cause, n++) {
    if (typeof (cur as PgLike).code === 'string') return cur as PgLike;
  }
  return null;
}

// A refusal is named by SQLSTATE AND message (R2's table); anything else is thrown as it came.
type Rule = readonly [sqlstate: string, message: RegExp, refusal: OfferRefusal];
const RULES: readonly Rule[] = [
  ['42501', /^step_up_required$/, 'step_up_required'],
  ['42501', /^second_step_required$/, 'second_step_required'],
  ['42501', /change through the governance path/, 'multi_owner'],
  ['P0001', /^not_found$/, 'not_found'],
  ['P0001', /^already_member$/, 'already_member'],
  ['P0001', /^not_higher$/, 'not_higher'],
  ['P0001', /^send_limit$/, 'send_limit'],
];
async function named<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    const p = pgError(e);
    const hit = p && RULES.find(([code, message]) => p.code === code && message.test(p.message ?? ''));
    throw hit ? new OfferRefused(hit[2]) : e;
  }
}

const iso = (v: Date | string): string => new Date(v).toISOString();

export function issueInvitation(tx: Tx, args: { entity: string; email: string; role: Role }): Promise<{ id: string }> {
  return named(async () => {
    assertIds(args.entity);
    const r = await tx.execute<{ id: string }>(sql`SELECT app.issue_invitation(${args.entity}::uuid, ${args.email}::text, ${args.role}::text) AS id`);
    return { id: r.rows[0]!.id };
  });
}

/** Offers a seated member a higher role; the database reads the member's address itself. */
export function issueOffer(tx: Tx, args: { entity: string; user: string; role: Role }): Promise<{ id: string }> {
  return named(async () => {
    assertIds(args.entity, args.user);
    const r = await tx.execute<{ id: string }>(sql`SELECT app.issue_offer(${args.entity}::uuid, ${args.user}::uuid, ${args.role}::text) AS id`);
    return { id: r.rows[0]!.id };
  });
}

export function withdrawInvitation(tx: Tx, args: { id: string }): Promise<void> {
  return named(async () => {
    assertIds(args.id);
    await tx.execute(sql`SELECT app.withdraw_invitation(${args.id}::uuid)`);
  });
}

/** The offers to the signed-in account's own address, newest first, at most ten. */
export async function myOffers(tx: Tx): Promise<MyOffer[]> {
  const r = await tx.execute<{
    id: string;
    entity_id: string;
    entity_name: string;
    inviter_name: string;
    role: Role;
    current_role: Role | null;
    expires_at: Date | string;
    waiting: boolean;
  }>(sql`SELECT * FROM app.my_offers()`);
  return r.rows.map((x) => ({
    id: x.id,
    entityId: x.entity_id,
    entityName: x.entity_name,
    inviterName: x.inviter_name,
    role: x.role,
    currentRole: x.current_role,
    expiresAt: iso(x.expires_at),
    waiting: x.waiting,
  }));
}

/**
 * Accepts an offer sent to the caller's address. `setup`: consent is recorded and the first multi-factor set-up seats. The entity
 * is the one myOffers() names for the id; an id it does not hold is not_found, as the database would answer.
 */
export function acceptOffer(tx: Tx, args: { id: string }): Promise<{ result: AcceptResult; entityId: string }> {
  return named(async () => {
    assertIds(args.id);
    const offer = (await myOffers(tx)).find((o) => o.id === args.id.toLowerCase());
    if (!offer) throw new OfferRefused('not_found');
    const r = await tx.execute<{ result: AcceptResult }>(sql`SELECT app.accept_offer(${args.id}::uuid) AS result`);
    return { result: r.rows[0]!.result, entityId: offer.entityId };
  });
}

export function declineOffer(tx: Tx, args: { id: string }): Promise<void> {
  return named(async () => {
    assertIds(args.id);
    await tx.execute(sql`SELECT app.decline_offer(${args.id}::uuid)`);
  });
}

/** What a link's token hash names for the signed-in account, or null: one answer for every other case. */
export async function myOfferByToken(tx: Tx, hash: Buffer): Promise<OfferLookup | null> {
  const r = await tx.execute<{ id: string | null; joined_entity: string | null }>(sql`SELECT * FROM app.my_offer_by_token(${hash}::bytea)`);
  const row = r.rows[0];
  if (row?.id) return { id: row.id };
  return row?.joined_entity ? { joinedEntity: row.joined_entity } : null;
}

/** The open and recently ended rows of every entity the caller owns; anyone else gets none. */
export async function entityInvitations(tx: Tx): Promise<PendingInvitation[]> {
  const r = await tx.execute<{
    id: string;
    entity_id: string;
    email: string;
    role: Role;
    offer_user_id: string | null;
    sent_at: Date | string;
    expires_at: Date | string;
    status: OfferStatus;
    status_at: Date | string;
  }>(sql`SELECT * FROM app.entity_invitations()`);
  return r.rows.map((x) => ({
    id: x.id,
    entityId: x.entity_id,
    email: x.email,
    role: x.role,
    offerUserId: x.offer_user_id,
    sentAt: iso(x.sent_at),
    expiresAt: iso(x.expires_at),
    status: x.status,
    statusAt: iso(x.status_at),
  }));
}

/** The caller's notices, the twenty newest: an owner's about what they sent (A1), and every member's about a seat change (POLY-303). */
export async function myNotices(tx: Tx): Promise<Notice[]> {
  const r = await tx.execute<{
    id: string;
    kind: NoticeKind;
    entity_id: string;
    entity_name: string;
    subject: string | null;
    role: Role | null;
    created_at: Date | string;
    read_at: Date | string | null;
    from_role: Role | null;
    since: Date | string | null;
  }>(sql`SELECT * FROM app.my_notices()`);
  return r.rows.map((x) => ({
    id: x.id,
    kind: x.kind,
    entityId: x.entity_id,
    entityName: x.entity_name,
    subject: x.subject,
    role: x.role,
    fromRole: x.from_role ?? null,
    since: x.since === null || x.since === undefined ? null : iso(x.since),
    createdAt: iso(x.created_at),
    read: x.read_at !== null,
  }));
}

/** How many of those twenty the caller has not read: the number on the avatar (POLY-193). */
export async function unreadNoticeCount(tx: Tx): Promise<number> {
  const r = await tx.execute<{ n: number }>(sql`SELECT pg_catalog.count(*)::int AS n FROM app.my_notices() WHERE read_at IS NULL`);
  return Number(r.rows[0]?.n ?? 0);
}

/** Marks the caller's own notices read; the policy writes no other recipient's row. */
export async function markNoticesRead(tx: Tx, ids: readonly string[]): Promise<void> {
  assertIds(...ids);
  if (ids.length === 0) return;
  await tx.execute(sql`
    UPDATE public.notification SET read_at = pg_catalog.now()
    WHERE id IN (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)}) AND read_at IS NULL`);
}
