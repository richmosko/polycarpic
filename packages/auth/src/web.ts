// @poly/auth/web (POLY-153 R7): what apps/web may import. It imports neither better-auth nor @poly/db/auth, and no file outside
// packages/auth/src/web*: web holds no BetterAuth instance and no secret, and asks nobody who is signed in. It hands Postgres the
// __Host-poly_handle cookie (withSession); the database hashes and checks it in app.enter_session.
import { sql, withSession, type Tx } from '@poly/db';
import {
  acceptOffer,
  declineOffer,
  entityInvitations,
  issueInvitation,
  issueOffer,
  markNoticesRead,
  myNotices,
  myOfferByToken,
  myOffers,
  OfferRefused,
  unreadNoticeCount,
  withdrawInvitation,
  type AcceptResult,
  type MyOffer,
  type Notice,
  type NoticeKind,
  type OfferLookup,
  type OfferRefusal,
  type OfferStatus,
  type PendingInvitation,
  createEntity,
  CREATABLE_TYPES,
  EntityRefused,
  landingEntity,
  listMyEntities as entitiesOf,
  lowerMember,
  myEntityMembers as membersOf,
  removeMember,
  TAX_BY_TYPE,
  type ChartChoice,
  type CreatableType,
  type EntityMember,
  type EntityRefusal,
  type EntitySummary,
  type LowerRole,
  type Role,
  type TaxClassification,
} from '@poly/tenancy';
import { readSecondStep, type SecondStep } from './web/second-step.ts';
import { HttpError, listSessions, revokeSession, type SessionRow } from './web/sessions.ts';

export { HttpError, listSessions, revokeSession, type SessionRow, type SecondStep };
export { clientAddressKey, UNRESOLVED } from './web/client-ip.ts';
export type { AcceptResult, MyOffer, Notice, NoticeKind, OfferLookup, OfferStatus, PendingInvitation };
export { CREATABLE_TYPES, TAX_BY_TYPE, type CreatableType, type EntityMember, type EntitySummary, type LowerRole, type Role, type TaxClassification };

export type ShellSession = {
  user: { id: string; name: string; image: string | null };
  expiresAt: string;
};
/** Settings → Sessions for the request's handle. */
export const listMySessions = (handle: string): Promise<SessionRow[]> => withSession(handle, (tx) => listSessions(tx));
/** Revokes one of the caller's sessions; answers whether it was the current one (the caller then clears the handle cookie). */
export const revokeMySession = (handle: string, id: string): Promise<{ current: boolean }> =>
  withSession(handle, async (tx, row) => {
    await revokeSession(tx, id);
    return { current: id === row.sessionId };
  });

/** The entity the signed-in user lands on at "/": the newest one an invitation seated, else their own Person (POLY-87 R3). */
export const myLandingEntity = (handle: string): Promise<string | null> => withSession(handle, (tx) => landingEntity(tx));

/** Settings → Sign-in and second step for the request's handle (POLY-150 R2): the state read, never a secret. */
export const mySecondStep = (handle: string): Promise<{ secondStep: SecondStep; recentAuthOk: boolean }> => withSession(handle, (tx) => readSecondStep(tx));

const REFUSAL_STATUS: Record<EntityRefusal, number> = {
  invalid: 400,
  second_step_required: 403,
  not_found: 404,
  name_taken: 409,
  multi_owner: 409,
  founder: 409,
  last_owner: 409,
};
const OFFER_STATUS: Record<OfferRefusal, number> = {
  step_up_required: 403,
  second_step_required: 403,
  not_found: 404,
  already_member: 409,
  not_higher: 409,
  multi_owner: 409,
  send_limit: 409,
};
/** A command's named refusal as the HttpError a route answers with; anything else is thrown as it came. */
async function refusals<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof EntityRefused) throw new HttpError(REFUSAL_STATUS[e.code], e.code);
    if (e instanceof OfferRefused) throw new HttpError(OFFER_STATUS[e.code], e.code);
    throw e;
  }
}

/** The entities the signed-in user holds a role on, their own Person first (POLY-129 R2). */
export const listMyEntities = (handle: string): Promise<EntitySummary[]> => withSession(handle, (tx) => entitiesOf(tx));
/** Every member row the signed-in user may see, across their entities, or of one entity (a uuid) when given. */
export const myEntityMembers = (handle: string, entityId?: string): Promise<EntityMember[]> => withSession(handle, (tx) => membersOf(tx, entityId));
/** The switcher's list and the member rows behind the avatar cluster, in one session (POLY-133 R2). */
export const myShell = (handle: string): Promise<{ entities: EntitySummary[]; members: EntityMember[] }> =>
  withSession(handle, async (tx) => ({ entities: await entitiesOf(tx), members: await membersOf(tx) }));
export const createMyEntity = (handle: string, args: { name: string; type: CreatableType; tax: TaxClassification; chart?: ChartChoice }): Promise<{ id: string }> =>
  refusals(withSession(handle, (tx) => createEntity(tx, args)));
/**
 * POLY-209: the entity commands' refusals (name_taken and the rest) for a creation another package runs in the request's session, the chart
 * copy of @poly/ledger. The ledger's own refusals pass through as thrown.
 */
export const entityRefusals = <T>(work: Promise<T>): Promise<T> => refusals(work);
/**
 * Step-up for a lower or a remove (SECURITY 4.2; seceng S13): the database says whether this session confirmed it's you in the last
 * 5 minutes. It is the first statement of the write's own transaction, so nothing of the target is read before it, and the window
 * cannot lapse between check and write.
 */
async function requireStepUp(tx: Tx): Promise<void> {
  const r = await tx.execute<{ ok: boolean }>(sql`SELECT app.recent_auth_ok() AS ok`);
  if (r.rows[0]?.ok !== true) throw new HttpError(403, 'step_up_required');
}

/** The member's open offered role on the entity, read before a lower or a remove withdraws it (POLY-174 R2), else null. */
async function openOffer(tx: Tx, args: { entity: string; user: string }): Promise<Role | null> {
  const found = (await entityInvitations(tx)).find(
    (i) =>
      i.entityId === args.entity.toLowerCase() &&
      i.offerUserId === args.user.toLowerCase() &&
      (i.status === 'sent' || i.status === 'waiting_mfa' || i.status === 'cap_reached'),
  );
  return found?.role ?? null;
}

/** Lowers another member's role and returns that member as the caller now sees them, with any offer the lower withdrew. */
export const lowerMyMember = (
  handle: string,
  args: { entity: string; user: string; role: LowerRole },
): Promise<EntityMember & { withdrawnOffer: Role | null }> =>
  refusals(
    withSession(handle, async (tx) => {
      await requireStepUp(tx);
      const withdrawnOffer = await openOffer(tx, args);
      await lowerMember(tx, args);
      const row = (await membersOf(tx)).find((m) => m.entityId === args.entity.toLowerCase() && m.userId === args.user.toLowerCase());
      if (!row) throw new Error('lowerMyMember: the lowered member is not visible to the owner');
      return { ...row, withdrawnOffer };
    }),
  );
export const removeMyMember = (handle: string, args: { entity: string; user: string }): Promise<{ withdrawnOffer: Role | null }> =>
  refusals(
    withSession(handle, async (tx) => {
      await requireStepUp(tx);
      const withdrawnOffer = await openOffer(tx, args);
      await removeMember(tx, args);
      return { withdrawnOffer };
    }),
  );

// Offers (POLY-174 R2, A1). The database checks the step-up, the role, the address and the caps inside each definer.
/** Invites an address to an entity the caller solely owns. The same answer with or without an account at that address. */
export const inviteToMyEntity = (handle: string, args: { entity: string; email: string; role: Role }): Promise<{ id: string }> =>
  refusals(withSession(handle, (tx) => issueInvitation(tx, args)));
/** Offers a seated member a higher role. */
export const offerMyMemberRole = (handle: string, args: { entity: string; user: string; role: Role }): Promise<{ id: string }> =>
  refusals(withSession(handle, (tx) => issueOffer(tx, args)));
export const withdrawMyInvitation = (handle: string, args: { id: string }): Promise<void> =>
  refusals(withSession(handle, (tx) => withdrawInvitation(tx, args)));
export const acceptMyOffer = (handle: string, args: { id: string }): Promise<{ result: AcceptResult; entityId: string }> =>
  refusals(withSession(handle, (tx) => acceptOffer(tx, args)));
export const declineMyOffer = (handle: string, args: { id: string }): Promise<void> =>
  refusals(withSession(handle, (tx) => declineOffer(tx, args)));
/** The offers to the signed-in account's own address. */
export const listMyOffers = (handle: string): Promise<MyOffer[]> => withSession(handle, (tx) => myOffers(tx));
/** What a link names for the signed-in account, by the token's hash; null for every other case. */
export const myOfferForToken = (handle: string, tokenHash: Buffer): Promise<OfferLookup | null> =>
  withSession(handle, (tx) => myOfferByToken(tx, tokenHash));
/**
 * The pending rows of the entities the caller owns. With an entity: its rows alone, and 404 to anyone who does not own it
 * (a manager or a viewer is not told there is a list).
 */
export const myEntityInvitations = (handle: string, entity?: string): Promise<PendingInvitation[]> =>
  withSession(handle, async (tx) => {
    if (entity === undefined) return entityInvitations(tx);
    const id = entity.toLowerCase();
    if (!(await entitiesOf(tx)).some((e) => e.id === id && e.role === 'owner')) throw new HttpError(404, 'not_found');
    return (await entityInvitations(tx)).filter((i) => i.entityId === id);
  });
/** The caller's notices about what they sent. */
export const listMyNotices = (handle: string): Promise<Notice[]> => withSession(handle, (tx) => myNotices(tx));
/** The number on the avatar: the caller's unread notices among the twenty the list shows (POLY-193). */
export const countMyUnreadNotices = (handle: string): Promise<number> => withSession(handle, (tx) => unreadNoticeCount(tx));
export const markMyNoticesRead = (handle: string, ids: readonly string[]): Promise<void> =>
  refusals(withSession(handle, (tx) => markNoticesRead(tx, ids)));
